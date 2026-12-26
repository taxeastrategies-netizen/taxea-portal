import { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { AlertCircle, CloudUpload, Loader2, Upload } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import PageHeader from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/button';
import ColaProcesamiento from '@/components/modelos/ColaProcesamiento';
import PanelRevision from '@/components/modelos/PanelRevision';
import {
  deliveryErrorMessage, MAX_BATCH_FILES, modelReviewMessage, normalizeModelExtraction, readTaxModel, taxModelDelivery,
  uploadTaxModel,
} from '@/lib/subidaModelos.mjs';
import { cn } from '@/lib/utils';

const parallelFiles = 3;
const finished = new Set(['confirmado', 'duplicado', 'ignorado']);
const noticeLabels = {
  sent: 'Correo enviado',
  already_sent: 'Correo ya enviado',
  no_contact: 'Sin correo de contacto',
  pending: 'Correo pendiente',
  uncertain: 'Envío pendiente de verificación',
};

function BatchResult({ summary }) {
  if (!summary) return null;
  return (
    <section aria-label="Resultado de la publicación" className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <p className="font-semibold text-foreground" role="status">
        {summary.archived} archivados · {summary.duplicates} duplicados · {summary.errors} pendientes
      </p>
      {summary.summaries.length > 0 && (
        <ul className="mt-2 space-y-1 text-muted-foreground">
          {summary.summaries.map(({ companyId, companyName, status, message }) => (
            <li key={companyId}>
              {companyName} · {noticeLabels[status] || 'Aviso pendiente de confirmar'}
              {message ? ` · ${message}` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function SubidaMasivaModelos() {
  const { isAdmin } = useOutletContext() || {};
  const [items, setItems] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retryBatch, setRetryBatch] = useState(null);
  const [pendingDeliveries, setPendingDeliveries] = useState([]);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState(null);
  const fileInput = useRef(null);
  const queue = useRef([]);
  const slots = useRef(0);
  const coolingUntil = useRef(0);
  const stagedAssets = useRef(new Map());
  const active = useRef(true);
  const publishGuard = useRef(false);
  const rowCount = useRef(0);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; queue.current = []; };
  }, []);

  function patchRow(id, patch) {
    if (active.current) setItems((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function inspect(assetId, extraction) {
    return taxModelDelivery(base44, { action: 'inspect', assetId, extraction });
  }

  async function readWithRateLimit(reference) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const delay = coolingUntil.current - Date.now();
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (!active.current) return null;
      try {
        return await readTaxModel(base44, reference);
      } catch (ocrError) {
        const code = ocrError?.response?.data?.code;
        if (code !== 'AI_LIMIT_MINUTE' || attempt === 3) throw ocrError;
        coolingUntil.current = Math.max(coolingUntil.current, Date.now() + 61_000);
      }
    }
    return null;
  }

  async function processFile(item) {
    patchRow(item.id, { estado: 'procesando', error: '', ready: false });
    try {
      const staged = item.staged || await uploadTaxModel(base44, item.file);
      if (!active.current) return;
      const previousId = stagedAssets.current.get(staged.assetId);
      if (previousId && previousId !== item.id) {
        patchRow(item.id, { estado: 'duplicado', duplicateOf: previousId });
        return;
      }
      stagedAssets.current.set(staged.assetId, item.id);
      patchRow(item.id, { staged });
      const result = await readWithRateLimit(staged.reference);
      if (!result || !active.current) return;
      const { extraction, confidence } = result;
      patchRow(item.id, { extraction, confidence });
      const match = await inspect(staged.assetId, extraction);
      const ready = match.eligible === true && Boolean(match.company?.id) && confidence === 'alta';
      patchRow(item.id, {
        estado: ready ? 'identificado' : 'revision',
        company: match.company,
        error: modelReviewMessage(match.reason, !ready ? 'Contrasta los datos con el PDF y valida este justificante.' : ''),
        ready,
      });
    } catch (uploadError) {
      patchRow(item.id, { estado: 'error', ready: false, error: deliveryErrorMessage(uploadError, 'No se pudo analizar este PDF.') });
    }
  }

  function processQueue() {
    while (active.current && slots.current < parallelFiles && queue.current.length) {
      const item = queue.current.shift();
      slots.current++;
      void processFile(item).finally(() => {
        slots.current--;
        processQueue();
      });
    }
  }

  function addFiles(files) {
    if (publishGuard.current || retryBatch) return;
    const incoming = Array.from(files || []);
    if (!incoming.length) return;
    const remaining = Math.max(0, MAX_BATCH_FILES - rowCount.current);
    const rows = incoming.slice(0, remaining).map((file) => ({ id: crypto.randomUUID(), file, estado: 'pendiente' }));
    setError(rows.length < incoming.length ? `La cola admite ${MAX_BATCH_FILES} archivos por tanda.` : '');
    if (!rows.length) return;
    rowCount.current += rows.length;
    setItems((previous) => [...previous, ...rows]);
    setSelectedId((previous) => previous || rows[0].id);
    queue.current.push(...rows);
    processQueue();
  }

  function updateReview(item) {
    if (!item.ready) return;
    patchRow(item.id, { ready: false, estado: 'revision', company: null });
  }

  async function validateReview(item, values) {
    if (publishGuard.current || retryBatch || !item.staged?.assetId) return;
    const extraction = normalizeModelExtraction(values);
    patchRow(item.id, { estado: 'validando', extraction, ready: false, error: '' });
    try {
      const match = await inspect(item.staged.assetId, extraction);
      const ready = match.eligible === true && Boolean(match.company?.id);
      patchRow(item.id, {
        estado: ready ? 'identificado' : 'revision',
        company: match.company,
        error: modelReviewMessage(match.reason, !ready ? 'Comprueba los datos del justificante antes de archivar.' : ''),
        ready,
      });
    } catch (reviewError) {
      patchRow(item.id, { estado: 'revision', company: null, error: deliveryErrorMessage(reviewError, 'No se pudo validar la asignación.') });
    }
  }

  function retryItem(item) {
    if (publishGuard.current || retryBatch) return;
    patchRow(item.id, { estado: 'pendiente', error: '', ready: false });
    queue.current.push(item);
    processQueue();
  }

  function startNextBatch() {
    if (publishGuard.current || retryBatch || items.some((item) => !finished.has(item.estado))) return;
    rowCount.current = 0;
    stagedAssets.current.clear();
    setItems([]);
    setSelectedId(null);
    setError('');
  }

  async function publishBatch(previousDelivery) {
    if (publishGuard.current) return;
    const ready = items.filter((item) => item.ready && item.staged?.assetId);
    const request = previousDelivery?.request || retryBatch || {
      action: 'publish',
      batchId: crypto.randomUUID(),
      items: ready.map(({ staged, extraction }) => ({ assetId: staged.assetId, extraction })),
    };
    if (!request.items.length) return;
    const included = new Set(request.items.map(({ assetId }) => assetId));
    publishGuard.current = true;
    setBusy(true);
    setError('');
    setItems((previous) => previous.map((item) =>
      included.has(item.staged?.assetId) && !finished.has(item.estado) ? { ...item, estado: 'archivando' } : item));
    try {
      const result = await taxModelDelivery(base44, request);
      const results = new Map((result.items || []).map((item) => [item.assetId, item]));
      if ([...included].some((assetId) => !results.has(assetId))) throw new Error('La respuesta del lote está incompleta. Reintenta el mismo envío.');
      const batchCompanies = previousDelivery?.companies ||
        new Map(items.filter((item) => item.company).map((item) => [item.company.id, item.company.name]));
      setItems((previous) => previous.map((item) => {
        const row = results.get(item.staged?.assetId);
        if (!row || finished.has(item.estado)) return item;
        if (row.status === 'archived') return { ...item, estado: 'confirmado', ready: false, error: '' };
        if (row.status === 'duplicate') return { ...item, estado: 'duplicado', ready: false, error: '' };
        return { ...item, estado: 'revision', ready: false,
          error: modelReviewMessage(row.message, 'El servidor no pudo completar el archivo de este PDF.') };
      }));
      const summaries = (result.summaries || []).map((row) => ({
        ...row, companyName: batchCompanies.get(row.companyId) || 'Empresa del lote',
      }));
      setSummary({
        archived: result.items.filter((item) => item.status === 'archived').length,
        duplicates: result.items.filter((item) => item.status === 'duplicate').length,
        errors: result.items.filter((item) => item.status === 'error').length,
        summaries,
      });
      setRetryBatch(null);
      const pending = summaries.filter((row) => ['pending', 'no_contact'].includes(row.status));
      setPendingDeliveries((prior) => [
        ...prior.filter((delivery) => delivery.request.batchId !== request.batchId),
        ...(pending.length ? [{ request, companies: batchCompanies, pending }] : []),
      ]);
    } catch (publishError) {
      if (!previousDelivery) setRetryBatch(request);
      setError(deliveryErrorMessage(publishError, 'No se pudo confirmar la entrega. Reintenta el mismo lote.'));
      setItems((previous) => previous.map((item) =>
        item.estado === 'archivando' ? { ...item, estado: 'revision' } : item));
    } finally {
      publishGuard.current = false;
      setBusy(false);
    }
  }

  if (!isAdmin) return <p className="p-8 text-center text-sm text-muted-foreground">Acceso reservado a administración.</p>;

  const selected = items.find((item) => item.id === selectedId);
  const readyCount = items.filter((item) => item.ready).length;
  const reading = items.some((item) => ['pendiente', 'procesando', 'validando'].includes(item.estado));
  const frozen = busy || Boolean(retryBatch);
  const done = items.length > 0 && items.every((item) => finished.has(item.estado));

  return (
    <div className="space-y-4">
      <PageHeader title="Subida masiva de modelos" subtitle="Identifica al contribuyente y entrega los justificantes en su perfil.">
        {(readyCount > 0 || retryBatch) && (
          <Button type="button" onClick={() => publishBatch()} disabled={reading || busy} className="gap-2">
            {busy && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {retryBatch ? 'Reintentar el mismo lote' : `Archivar y avisar (${readyCount})`}
          </Button>
        )}
      </PageHeader>

      <input ref={fileInput} type="file" multiple accept=".pdf,application/pdf" className="hidden"
        onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
      {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 p-3 text-sm text-destructive">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}
      </p>}
      <BatchResult summary={summary} />
      {pendingDeliveries.map((delivery) => (
        <section key={delivery.request.batchId} aria-label="Avisos pendientes" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <div className="space-y-0.5">
            {delivery.pending.map(({ companyId, companyName, status }) => (
              <p key={companyId}>{companyName} · {noticeLabels[status]}</p>
            ))}
          </div>
          <Button type="button" size="sm" variant="outline" disabled={frozen || reading}
            onClick={() => publishBatch(delivery)}>Reintentar avisos del lote</Button>
        </section>
      ))}

      {items.length === 0 ? (
        <div onDragOver={(event) => { event.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)}
          onDrop={(event) => { event.preventDefault(); setDragOver(false); addFiles(event.dataTransfer.files); }}
          className={cn('flex flex-col items-center rounded-2xl border-2 border-dashed px-6 py-14 text-center',
            dragOver ? 'border-teal bg-teal/5' : 'border-border')}>
          <span className="mb-4 grid h-14 w-14 place-items-center rounded-xl bg-teal-light text-teal">
            <CloudUpload className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="text-lg font-semibold">Arrastra los justificantes en PDF</p>
          <p className="mb-4 mt-1 text-sm text-muted-foreground">Hasta 100 archivos. Máximo 25 MB por PDF.</p>
          <Button type="button" variant="outline" className="gap-2" onClick={() => fileInput.current?.click()}>
            <Upload className="h-4 w-4" aria-hidden="true" /> Seleccionar archivos
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
              <p className="text-sm font-semibold">Cola de procesamiento</p>
              <Button type="button" variant="ghost" size="sm" disabled={frozen}
                onClick={done ? startNextBatch : () => fileInput.current?.click()}>
                {done ? 'Nueva tanda' : 'Añadir más'}
              </Button>
            </div>
            <ColaProcesamiento items={items} selectedId={selectedId} onSelect={setSelectedId} />
          </aside>
          <section aria-label="Panel de revisión" className="min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <PanelRevision key={selectedId} item={selected} disabled={frozen} onEdit={updateReview}
              onValidate={validateReview} onRetry={retryItem}
              onIgnore={(item) => patchRow(item.id, { estado: 'ignorado', ready: false, error: '' })}
              onOpenDuplicate={setSelectedId} />
          </section>
        </div>
      )}
    </div>
  );
}
