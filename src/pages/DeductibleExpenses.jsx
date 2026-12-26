import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router-dom';
import { Building2, ChevronDown, Download, ExternalLink, FileText, Landmark, LoaderCircle, Search, Upload, WandSparkles } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import ProtectedDocumentLink from '@/components/documentos/ProtectedDocumentLink';
import NoCompanyState from '@/components/ui/NoCompanyState';
import PageHeader from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadExpenseGuidePdf } from '@/lib/deductibleExpensesPdf';
import { privateDocumentId, uploadCompanyDocument } from '@/lib/privateDocuments';
import { hasPlatformAdminRole } from '@/lib/taxModuleAccess.mjs';

const TITLE = 'Gastos deducibles';
const SUBTITLE = 'Consulta los gastos habituales de tu actividad, sus condiciones y los justificantes que conviene conservar.';
const MAX_PDF_SIZE = 25 * 1024 * 1024;
const DATE_FORMAT = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' });
const SOURCE_DOMAINS = [
  'boe.es', 'agenciatributaria.gob.es', 'agenciatributaria.es', 'hacienda.gob.es', 'gobiernodecanarias.org',
  'navarra.es', 'euskadi.eus', 'araba.eus', 'bizkaia.eus', 'gipuzkoa.eus', 'europa.eu',
];
const STATUS_LABELS = {
  corriente: 'Gasto corriente', current: 'Gasto corriente', ordinary: 'Gasto habitual',
  amortizar: 'Vía amortización', depreciation: 'Vía amortización',
  conditional: 'Con condiciones', condicionado: 'Con condiciones', possible: 'Con condiciones',
  review: 'Revisión individual', requires_review: 'Revisión individual', revisar: 'Revisión individual',
  restricted: 'Deducción limitada', limitado: 'Deducción limitada', excluded: 'Exclusión habitual',
  not_deductible: 'Exclusión habitual', no_deducible: 'Exclusión habitual',
};
const PROFILE_TAX_LABELS = {
  irpf: 'IRPF', is: 'Impuesto sobre Sociedades', sociedades: 'Impuesto sobre Sociedades',
  iva: 'IVA', igic: 'IGIC', ipsi: 'IPSI', none: 'Sin identificar', unknown: 'Sin identificar', no_aplica: 'No aplica',
  pequeno_empresario_igic: 'REPEP', comerciante_minorista_igic: 'Comerciante minorista', exenta_limitada: 'Exención sin derecho a deducción',
  directa: 'Estimación directa', directa_normal: 'Estimación directa normal', directa_simplificada: 'Estimación directa simplificada',
  objetiva: 'Estimación objetiva', objetiva_modulos: 'Estimación objetiva (módulos)',
  estimacion_directa: 'Estimación directa', estimacion_directa_normal: 'Estimación directa normal',
  estimacion_directa_simplificada: 'Estimación directa simplificada', estimacion_objetiva: 'Estimación objetiva',
};

const list = value => Array.isArray(value) ? value : [];
const strings = value => (typeof value === 'string' ? [value] : list(value)).filter(item => typeof item === 'string' && item.trim());
const searchKey = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function displayDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : DATE_FORMAT.format(date);
}

function fiscalLabel(value) {
  const given = typeof value === 'string' ? value.trim() : '';
  return PROFILE_TAX_LABELS[searchKey(given).replace(/[ -]+/g, '_')] || given.replace(/_/g, ' ');
}

function approvedSourceUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return SOURCE_DOMAINS.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain)) ? url.href : '';
  } catch {
    return '';
  }
}

function operationError(error, fallback) {
  const status = Number(error?.response?.status || error?.status);
  if (status === 401) return 'Vuelve a iniciar sesión para continuar.';
  if (status === 403 || status === 404) return 'La empresa o el documento seleccionado no está disponible para tu usuario.';
  if (status === 409) return 'Hay un cambio en curso. Espera un momento y vuelve a intentarlo.';
  if (status === 413) return 'El PDF supera el tamaño máximo de 25 MB.';
  if (status === 415) return 'Selecciona un documento PDF válido.';
  if (status === 429) return 'Hay demasiadas solicitudes en curso. Espera un momento y vuelve a intentarlo.';
  return error?.safeMessage || fallback;
}

async function callExpenses(action, companyId, fields = {}) {
  const response = await base44.functions.invoke('deductibleExpenses', { action, companyId, ...fields });
  const data = response?.data ?? response;
  if (data?.ok !== true) throw new Error('EXPENSES_REQUEST_UNCONFIRMED');
  return data;
}

function checkOverview(data, companyId) {
  if (data?.company?.id !== companyId || !data.profile) throw new Error('EXPENSES_COMPANY_UNCONFIRMED');
  return data;
}

function SourceLinks({ sources }) {
  const allowed = list(sources).map(source => ({ ...source, href: approvedSourceUrl(source?.url) })).filter(source => source.href);
  if (!allowed.length) return null;
  return (
    <ul className="space-y-1.5">
      {allowed.map(source => (
        <li key={source.id || source.href}>
          <a href={source.href} target="_blank" rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1.5 break-words text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            {source.label || 'Consultar fuente oficial'}
            <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
          </a>
        </li>
      ))}
    </ul>
  );
}

function DetailList({ label, items }) {
  const values = strings(items);
  if (!values.length) return null;
  return (
    <div>
      <p className="text-sm font-semibold text-foreground">{label}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {values.map((value, index) => <li key={index} className="break-words">{value}</li>)}
      </ul>
    </div>
  );
}

function ExpenseEntry({ entry, sources }) {
  const status = STATUS_LABELS[entry.status];
  const entrySources = list(entry.sourceIds).map(id => sources.get(id)).filter(Boolean);
  return (
    <li className="min-w-0">
      <details className="group rounded-xl border border-border bg-card shadow-card">
        <summary className="flex min-h-[4.25rem] cursor-pointer list-none items-start justify-between gap-3 rounded-xl p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{entry.category || 'General'}</span>
              {status && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">{status}</span>}
            </p>
            <p className="mt-1 break-words text-sm font-semibold leading-relaxed text-foreground">{entry.title}</p>
          </div>
          <ChevronDown aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
        </summary>
        <div className="space-y-3 border-t border-border px-4 py-3.5">
          {entry.summary && <p className="break-words text-sm leading-relaxed text-muted-foreground">{entry.summary}</p>}
          <DetailList label="Gasto en IRPF o Sociedades" items={entry.directTax} />
          <DetailList label="Cuota de IVA o IGIC" items={entry.indirectTax} />
          <DetailList label="Condiciones" items={entry.requirements} />
          <DetailList label="Qué conservar" items={entry.evidence} />
          <SourceLinks sources={entrySources} />
        </div>
      </details>
    </li>
  );
}

function GuideCatalog({ guide }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const categoryId = useId();
  const entries = list(guide.entries).filter(entry => entry?.title);
  const categories = [...new Set(entries.map(entry => entry.category || 'General'))].sort((a, b) => a.localeCompare(b, 'es'));
  const conditions = searchKey(query).split(/\s+/).filter(Boolean);
  const filtered = entries.filter(entry => {
    if (category && (entry.category || 'General') !== category) return false;
    const text = searchKey([entry.title, entry.category, entry.summary, ...strings(entry.requirements), ...strings(entry.evidence)].join(' '));
    return conditions.every(condition => text.includes(condition));
  });
  const sources = new Map(list(guide.sources).filter(source => source?.id).map(source => [source.id, source]));
  const notes = strings(guide.notes);
  return (
    <div className="space-y-4">
      {guide.reason && (
        <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm leading-relaxed text-foreground">{guide.reason}</p>
      )}
      {notes.length > 0 && (
        <div className="rounded-xl border border-border bg-muted/40 p-4">
          <DetailList label="Consideraciones para tu actividad" items={notes} />
        </div>
      )}
      {!entries.length ? !guide.reason && (
        <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          Genera la guía para consultar las categorías y sus condiciones.
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,auto)] sm:items-end">
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Buscar gastos" type="search" value={query} placeholder="Buscar gastos o justificantes"
                onChange={event => setQuery(event.target.value)} className="h-11 pl-9 text-base sm:text-sm" />
            </div>
            <div className="min-w-0">
              <label htmlFor={categoryId} className="mb-1 block text-xs font-medium text-muted-foreground">Categoría</label>
              <select id={categoryId} value={category} onChange={event => setCategory(event.target.value)}
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                <option value="">Todas las categorías</option>
                {categories.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>
          </div>
          <p role="status" className="text-xs text-muted-foreground">{filtered.length} {filtered.length === 1 ? 'gasto encontrado' : 'gastos encontrados'}</p>
          {filtered.length ? (
            <ul className="grid items-start gap-3 lg:grid-cols-2">
              {filtered.map((entry, index) => <ExpenseEntry key={entry.id || index} entry={entry} sources={sources} />)}
            </ul>
          ) : (
            <div className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
              <p>No hay gastos que coincidan con los filtros.</p>
              <Button type="button" size="sm" variant="outline" onClick={() => { setQuery(''); setCategory(''); }}>Limpiar filtros</Button>
            </div>
          )}
        </>
      )}
      {sources.size > 0 && (
        <details className="rounded-xl border border-border bg-card p-4">
          <summary className="cursor-pointer rounded-sm text-sm font-semibold text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">Fuentes oficiales de la guía</summary>
          <div className="mt-3"><SourceLinks sources={[...sources.values()]} /></div>
        </details>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">Guía orientativa. Confirma con tu asesor cómo se aplica a cada operación.</p>
    </div>
  );
}

function activityName(activity) {
  if (typeof activity === 'string') return activity;
  const code = activity?.code ?? activity?.codigo ?? activity?.iae ?? activity?.epigrafe;
  const label = activity?.label ?? activity?.name ?? activity?.description ?? activity?.descripcion ?? activity?.title;
  return [code, label].filter(Boolean).join(' · ');
}

function ProfileSummary({ company, profile, guide }) {
  const activities = list(profile.activities).map(activityName).filter(Boolean);
  const date = displayDate(guide?.generatedAt);
  const directTax = [fiscalLabel(profile.taxType), fiscalLabel(profile.calculationMethod)].filter(Boolean).join(' · ');
  const indirectTax = typeof profile.indirectTax === 'object'
    ? [fiscalLabel(profile.indirectTax?.kind), fiscalLabel(profile.indirectTax?.regime)].filter(Boolean).join(' · ')
    : fiscalLabel(profile.indirectTax);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Building2 aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Empresa</p>
          <p className="mt-1 break-words text-sm font-semibold text-foreground">{company.name || 'Empresa seleccionada'}</p>
          {date && <p className="mt-1 text-xs text-muted-foreground">Guía generada el {date}</p>}
        </div>
      </div>
      <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Landmark aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Actividad de referencia</p>
          <p className="mt-1 break-words text-sm font-semibold text-foreground">
            {guide?.sector || profile.sector || activities[0] || 'Actividad por concretar'}
          </p>
          {activities.length > 0 && (activities.length > 1 || guide?.sector || profile.sector) && (
            <ul className="mt-1 break-words text-xs text-muted-foreground">
              {activities.map((activity, index) => <li key={index}>{activity}</li>)}
            </ul>
          )}
          {directTax && <p className="mt-1 break-words text-xs text-muted-foreground">{directTax}</p>}
          {indirectTax && <p className="mt-1 break-words text-xs text-muted-foreground">Impuesto indirecto · {indirectTax}</p>}
        </div>
      </div>
    </div>
  );
}

function ManualPdf({ manual, companyId, canManage, busy, onSelect }) {
  const inputRef = useRef(null);
  const validAsset = typeof manual?.assetId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(manual.assetId);
  const date = displayDate(manual?.uploadedAt);
  const path = validAsset ? '/private-document/' + encodeURIComponent(manual.assetId) : '';
  const name = manual?.name || 'Guía de gastos deducibles.pdf';

  return (
    <section aria-label="PDF del asesor" className="rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-start gap-3 sm:gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileText aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-jakarta font-semibold text-foreground">PDF del asesor</h2>
          <p className="mt-1 text-sm text-muted-foreground">Consulta el documento que tu asesor ha compartido para esta actividad.</p>
        </div>
      </div>
      {path ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 p-3">
          <div className="w-full min-w-0 flex-1 sm:w-auto">
            <p className="break-words text-sm font-semibold text-foreground">{name}</p>
            {date && <p className="mt-0.5 text-xs text-muted-foreground">Compartido el {date}</p>}
          </div>
          <Button size="sm" variant="outline" asChild className="min-h-10">
            <Link to={path}>Ver PDF</Link>
          </Button>
          <Button size="sm" variant="outline" asChild className="min-h-10">
            <ProtectedDocumentLink href={'https://taxeaportal.com' + path} companyId={companyId} download={name}>
              <Download aria-hidden="true" className="size-4" /> Descargar PDF
            </ProtectedDocumentLink>
          </Button>
        </div>
      ) : (
        <p className="mt-4 rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
          Todavía no hay un PDF compartido en esta empresa.
        </p>
      )}
      {canManage && (
        <div className="mt-4 space-y-2">
          <input ref={inputRef} type="file" accept=".pdf,application/pdf" className="hidden"
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void onSelect(file);
            }} />
          <Button type="button" variant="outline" disabled={Boolean(busy)} className="min-h-11" onClick={() => inputRef.current?.click()}>
            {busy === 'upload' ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : <Upload aria-hidden="true" className="size-4" />}
            {busy === 'upload' ? 'Subiendo PDF…' : path ? 'Sustituir PDF compartido' : 'Compartir PDF'}
          </Button>
          <p className="text-xs text-muted-foreground">Archivo PDF de hasta 25 MB.</p>
        </div>
      )}
    </section>
  );
}

function CompanyExpenses({ companyId, userId }) {
  const queryClient = useQueryClient();
  const [activityId, setActivityId] = useState('');
  const activitySelectId = useId();
  const activityScope = activityId ? { activityId } : {};
  const queryKey = ['deductible-expenses', userId, companyId, activityId];
  const overview = useQuery({
    queryKey,
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
    queryFn: async () => checkOverview(await callExpenses('overview', companyId, activityScope), companyId),
  });
  const alive = useRef(true);
  const pending = useRef(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const run = async (operation, work, errorMessage) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(operation);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (requestError) {
      if (alive.current) setError(operationError(requestError, errorMessage));
    } finally {
      pending.current = false;
      if (alive.current) setBusy('');
    }
  };

  if (overview.isPending) {
    return <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Cargando la guía de gastos…</p>;
  }
  if (!overview.data) {
    return (
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <p role="alert" className="text-sm text-destructive">{operationError(overview.error, 'No se pudo cargar la guía de gastos de esta empresa.')}</p>
        <Button type="button" variant="outline" disabled={overview.isFetching} onClick={() => void overview.refetch()}>Reintentar</Button>
      </div>
    );
  }
  const { company, profile, storedGuide, generatedGuide, manualPdf, canManage } = overview.data;
  const candidates = [storedGuide, generatedGuide];
  const guide = candidates.find(candidate => list(candidate?.entries).some(entry => entry?.title)) || candidates.find(Boolean);
  const entriesAvailable = list(guide?.entries).some(entry => entry?.title);
  const activities = list(profile.activities).filter(activity => activity?.id);

  const updateOverview = async (action, fields) => {
    await queryClient.cancelQueries({ queryKey, exact: true });
    if (!alive.current) return null;
    const response = await callExpenses(action, companyId, { ...activityScope, ...fields });
    const result = response.company ? checkOverview(response, companyId) : checkOverview(await callExpenses('overview', companyId, activityScope), companyId);
    if (alive.current) queryClient.setQueryData(queryKey, result);
    return result;
  };

  const generate = () => run('generate', async () => {
    const result = await updateOverview('generate');
    if (result && alive.current) setNotice(result.generatedGuide?.status === 'review'
      ? 'Perfil revisado. Consulta la indicación del catálogo para continuar.'
      : 'Guía de gastos actualizada.');
  }, 'No se pudo generar la guía. Revisa los datos de la actividad y vuelve a intentarlo.');

  const download = () => run('download', async () => {
    await downloadExpenseGuidePdf({ company, profile, guide });
    if (alive.current) setNotice('Descarga del PDF iniciada.');
  }, 'No se pudo preparar el PDF. Vuelve a intentarlo.');

  const attach = file => run('upload', async () => {
    if (canManage !== true) return;
    if (!/\.pdf$/i.test(file.name) || await file.slice(0, 5).text() !== '%PDF-') {
      throw Object.assign(new Error('INVALID_PDF'), { status: 415 });
    }
    if (file.size > MAX_PDF_SIZE) throw Object.assign(new Error('PDF_TOO_LARGE'), { status: 413 });
    if (!alive.current) return;
    const capabilityResponse = await base44.functions.invoke('documentStorage', { action: 'capabilities', companyId });
    const capabilities = capabilityResponse?.data ?? capabilityResponse;
    if (!capabilities?.privateStorageEnabled) {
      throw Object.assign(new Error('PRIVATE_DOCUMENT_STORAGE_UNAVAILABLE'), { safeMessage: 'El almacenamiento privado de esta empresa no está disponible en este momento.' });
    }
    if (!alive.current) return;
    const saved = await uploadCompanyDocument({ file, companyId, privateAttachment: true });
    if (!saved?.assetId || privateDocumentId(saved.file_url) !== saved.assetId) throw new Error('PRIVATE_FILE_UNCONFIRMED');
    if (!alive.current) return;
    const result = await updateOverview('set_manual_pdf', { assetId: saved.assetId });
    if (result && alive.current) setNotice('PDF compartido en esta empresa.');
  }, 'No se pudo compartir el PDF. Revisa el archivo y vuelve a intentarlo.');

  return (
    <div className="space-y-4">
      <ProfileSummary company={company} profile={profile} guide={guide} />
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-foreground">{notice}</p>}
      <Tabs defaultValue="guide" className="space-y-4">
        <TabsList aria-label="Tipos de guía" className="grid h-auto w-full max-w-md grid-cols-2 p-1">
          <TabsTrigger value="guide" className="min-h-10 whitespace-normal text-center">Guía de gastos</TabsTrigger>
          <TabsTrigger value="manual" className="min-h-10 whitespace-normal text-center">PDF del asesor</TabsTrigger>
        </TabsList>
        <TabsContent value="guide" className="space-y-4">
          {activities.length > 1 && (
            <div className="max-w-md">
              <label htmlFor={activitySelectId} className="mb-1 block text-xs font-medium text-muted-foreground">Actividad de la guía</label>
              <select id={activitySelectId} value={profile.selectedActivityId || activityId || activities[0].id} disabled={Boolean(busy)}
                onChange={event => {
                  setActivityId(event.target.value);
                  setError('');
                  setNotice('');
                }}
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                {activities.map(activity => <option key={activity.id} value={activity.id}>{activityName(activity) || 'Actividad económica'}</option>)}
              </select>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={Boolean(busy)} className="min-h-11" onClick={() => void generate()}>
              {busy === 'generate' ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : <WandSparkles aria-hidden="true" className="size-4" />}
              {busy === 'generate' ? 'Generando guía…' : entriesAvailable ? 'Actualizar guía' : 'Generar guía'}
            </Button>
            <Button type="button" variant="outline" disabled={!entriesAvailable || Boolean(busy)} className="min-h-11" onClick={() => void download()}>
              {busy === 'download' ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : <Download aria-hidden="true" className="size-4" />}
              {busy === 'download' ? 'Preparando PDF…' : 'Descargar guía PDF'}
            </Button>
          </div>
          {guide ? <GuideCatalog key={profile.selectedActivityId || activityId || 'general'} guide={guide} /> : (
            <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">Genera la guía para ver los gastos habituales y sus justificantes.</p>
          )}
        </TabsContent>
        <TabsContent value="manual">
          <ManualPdf manual={manualPdf} companyId={companyId} canManage={canManage === true} busy={busy} onSelect={attach} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function DeductibleExpenses() {
  const { company, user, isAdmin, loadingCompany } = useOutletContext() || {};
  const canSelectCompany = Boolean(isAdmin) || hasPlatformAdminRole(user?.role);
  if (!loadingCompany && !company?.id && !canSelectCompany) return <NoCompanyState pageName="Gastos deducibles" />;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader title={TITLE} subtitle={SUBTITLE} />
      {loadingCompany ? (
        <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Cargando empresa…</p>
      ) : !company?.id && canSelectCompany ? (
        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">Selecciona la empresa cuyo documento o guía quieres gestionar.</p>
          <Button asChild><Link to={hasPlatformAdminRole(user?.role) ? '/tax-accounting/asesoria' : '/admin/clients'}>Seleccionar empresa</Link></Button>
        </div>
      ) : company?.id && user?.id ? (
        <CompanyExpenses key={`${user.id}:${company.id}`} companyId={company.id} userId={user.id} />
      ) : <p role="alert" className="text-sm text-destructive">Vuelve a iniciar sesión para consultar la guía de gastos.</p>}
    </div>
  );
}
