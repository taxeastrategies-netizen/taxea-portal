import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FileCheck2, LoaderCircle } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { recoverPortalContract, savePortalContract } from '@/lib/portalContractDownload.mjs';

const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' });
function displayDate(row) {
  const value = row.signatureDate || row.startDate || row.createdDate;
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

async function callHistory(companyId, action, extra = {}) {
  const response = await base44.functions.invoke('portalContractHistory', { companyId, action, ...extra });
  const data = response?.data ?? response;
  if (data?.companyId !== companyId) throw new Error('No se pudo comprobar el historial de esta empresa.');
  return data;
}

export default function ContractHistoryPortal({ companyId, userId }) {
  const [candidate, setCandidate] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  const history = useInfiniteQuery({
    queryKey: ['portal-contract-history', userId, companyId],
    queryFn: ({ pageParam }) => callHistory(companyId, 'list', { cursor: pageParam }),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor || undefined,
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const first = history.isError ? null : history.data?.pages[0];
  const rows = first ? history.data.pages.flatMap(page => page.contracts) : [];

  async function download(row, format) {
    if (busy) return;
    const handler = new AbortController();
    request.current = handler;
    setBusy(`${row.id}:${format}`);
    setMessage('');
    try {
      const grant = await callHistory(companyId, 'download', { contractId: row.id, format });
      handler.signal.throwIfAborted();
      const file = await recoverPortalContract(grant, format, handler.signal);
      handler.signal.throwIfAborted();
      savePortalContract(file);
    } catch {
      if (!handler.signal.aborted) setMessage('No se pudo descargar el original. Vuelve a intentarlo.');
    } finally {
      if (request.current === handler) request.current = null;
      if (!handler.signal.aborted) setBusy('');
    }
  }

  async function link(action) {
    if (busy) return;
    setBusy(action);
    setMessage('');
    try {
      const data = await callHistory(companyId, action, action === 'link_confirm' ? { clientId: candidate.clientId } : {});
      setCandidate(data.state === 'candidate' ? data : null);
      if (data.state === 'matched') {
        await history.refetch();
      } else if (data.state !== 'candidate') {
        setMessage('No se encontró una coincidencia fiscal única para la vinculación.');
      }
    } catch {
      setCandidate(null);
      setMessage('No se pudo vincular la ficha. Comprueba los datos fiscales y vuelve a intentarlo.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section aria-labelledby="portal-contracts-heading" className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">
      <h2 id="portal-contracts-heading" className="mb-4 flex items-center gap-3 font-jakarta text-base font-semibold text-foreground">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileCheck2 className="size-4" aria-hidden="true" />
        </span>
        Contratos de servicios
      </h2>
      {history.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Cargando contratos…</p>
      ) : history.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <p>No se pudo consultar el historial de contratos.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => history.refetch()}>Reintentar</Button>
        </div>
      ) : rows.length ? (
        <ul className="divide-y divide-border">
          {rows.map(row => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div>
                <p className="text-sm font-medium">Contrato de prestación de servicios</p>
                {displayDate(row) && <p className="text-xs text-muted-foreground">{displayDate(row)}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {row.formats.map(format => (
                  <Button key={format} type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void download(row, format)}>
                    {busy === `${row.id}:${format}` ? 'Descargando…' : format === 'pdf' ? 'Descargar PDF' : 'Descargar Word'}
                  </Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {first?.state === 'unlinked' || first?.state === 'review'
            ? 'La identidad fiscal de esta ficha está pendiente de validación por Taxea.'
            : 'Todavía no hay contratos disponibles en esta ficha.'}
        </p>
      )}
      {history.hasNextPage && (
        <Button type="button" variant="outline" size="sm" className="mt-4" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
          {history.isFetchingNextPage ? 'Cargando…' : 'Ver más contratos'}
        </Button>
      )}
      {first?.canLink && !candidate && (
        <Button type="button" variant="outline" size="sm" className="mt-4" disabled={Boolean(busy)} onClick={() => void link('link_candidate')}>
          Buscar ficha en Taxea Director Hub
        </Button>
      )}
      {first?.canLink && candidate && (
        <div className="mt-4 rounded-lg border border-border p-3 text-sm">
          <p>Taxea Director Hub tiene una ficha para <strong>{candidate.name}</strong> con el mismo NIF. Confirma la identidad fiscal antes de vincular.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={Boolean(busy)} onClick={() => void link('link_confirm')}>Confirmar vínculo</Button>
            <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => setCandidate(null)}>Cancelar</Button>
          </div>
        </div>
      )}
      {message && <p role="alert" className="mt-3 text-sm text-destructive">{message}</p>}
    </section>
  );
}
