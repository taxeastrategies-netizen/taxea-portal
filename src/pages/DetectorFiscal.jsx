import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router-dom';
import { AlertCircle, ChevronDown, ExternalLink, FileText, Landmark, LoaderCircle, MapPin, Search, Sparkles } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import MensajeChat from '@/components/asistente/MensajeChat';
import NoCompanyState from '@/components/ui/NoCompanyState';
import PageHeader from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { hasPlatformAdminRole } from '@/lib/taxModuleAccess.mjs';

const PAGE_SIZE = 24;
const ANNUAL_REFRESH_MS = 10 * 60_000;
const SCOPES = [
  { value: 'all', label: 'Todas' },
  { value: 'estatal', label: 'Estatal' },
  { value: 'autonomica', label: 'Autonómico' },
  { value: 'foral', label: 'Foral' },
];
const TAX_LABELS = { IRPF: 'IRPF', IS: 'Impuesto sobre Sociedades' };
const TERRITORY_LABELS = {
  confirmed: 'Territorio confirmado',
  inferred: 'Según el domicilio fiscal disponible',
  declared: 'Según el territorio declarado en el perfil',
  missing: 'Territorio por confirmar',
  conflict: 'Territorio por revisar',
};
const COVERAGE_LABELS = {
  verified: 'Catálogo contrastado',
  pending: 'Pendiente de documentación del ejercicio',
  unavailable: 'Comprobación de la AEAT pendiente',
  reference: 'Fuentes de referencia',
};
const OFFICIAL_DOMAINS = [
  'boe.es', 'agenciatributaria.gob.es', 'agenciatributaria.es', 'hacienda.gob.es',
  'gobiernodecanarias.org', 'navarra.es', 'euskadi.eus', 'araba.eus', 'bizkaia.eus', 'gipuzkoa.eus',
  'europa.eu',
];

function officialUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return OFFICIAL_DOMAINS.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain)) ? url.href : null;
  } catch {
    return null;
  }
}

function lawReference(item) {
  for (const value of [item.legalUrl, item.url]) {
    const safe = officialUrl(value);
    if (!safe) continue;
    const url = new URL(safe);
    if (!['boe.es', 'www.boe.es'].includes(url.hostname)) continue;
    const id = url.searchParams.get('id');
    if (!/^BOE-A-\d{4}-\d{1,8}$/.test(id || '')) continue;
    const article = url.hash.match(/^#a(\d{1,3})$/)?.[1];
    const provision = url.hash.match(/^#((?:da|dt|df)-\d{1,3})$/)?.[1];
    const section = article ? ', artículo ' + article : provision ? ', bloque oficial ' + provision : '';
    return ' Comprueba la referencia oficial ' + id + section + ' y la redacción aplicable a ese ejercicio.';
  }
  return '';
}

function OfficialLink({ url, children }) {
  const href = officialUrl(url);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 break-words text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
      {children} <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
    </a>
  );
}

function ProfileTile({ icon: Icon, label, value, note = null }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0">
        <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
        <dd className="mt-1 break-words text-sm font-semibold text-foreground">{value}</dd>
        {note && <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>}
      </div>
    </div>
  );
}

function FiscalProfile({ profile, year }) {
  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-3">
        <ProfileTile icon={Landmark} label="Impuesto" value={TAX_LABELS[profile.tax] || 'Pendiente de identificar'}
          note={profile.classification === 'declared' ? 'Según los datos declarados' : null} />
        <ProfileTile icon={MapPin} label="Territorio fiscal" value={profile.regionName || 'Pendiente de identificar'}
          note={TERRITORY_LABELS[profile.territoryStatus]} />
        <ProfileTile icon={FileText} label="Ejercicio consultado" value={year} />
      </dl>
      {profile.warnings?.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <ul className="space-y-1">
            {profile.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
          </ul>
        </div>
      )}
    </>
  );
}

function Coverage({ coverage }) {
  const manuals = Array.isArray(coverage.manuals) ? coverage.manuals.filter(manual => manual?.name && officialUrl(manual.url)) : [];
  return (
    <aside className="rounded-xl border border-border bg-muted/40 px-4 py-3" aria-label="Cobertura del catálogo">
      <p className="text-sm font-semibold text-foreground">
        {coverage.publication === 'published' ? 'Manual oficial disponible' : COVERAGE_LABELS[coverage.status] || 'Cobertura del catálogo'}
      </p>
      {coverage.description && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{coverage.description}</p>}
      {manuals.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {manuals.map(manual => <li key={manual.url}><OfficialLink url={manual.url}>{manual.name}</OfficialLink></li>)}
        </ul>
      )}
    </aside>
  );
}

function OpportunityGuidance({ item, companyId, profile, year }) {
  const [answer, setAnswer] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const working = useRef(false);

  const explainRequirements = async () => {
    if (working.current || !TAX_LABELS[profile.tax] || answer) return;
    working.current = true;
    setLoading(true);
    setError('');
    try {
      const location = item.scope !== 'estatal' && profile.regionName ? ' en ' + profile.regionName.slice(0, 100) : '';
      const pregunta = `En ${TAX_LABELS[profile.tax]}${location}, ejercicio ${year}, ¿qué requisitos y justificantes se revisan para la medida «${item.title.slice(0, 280)}»? Es una consulta general.${lawReference(item)} Cita la fuente oficial y distingue los datos que conviene comprobar en un caso particular.`;
      const response = await base44.functions.invoke('asistenteFiscal', {
        pregunta,
        context: 'detector_fiscal',
        source_url: officialUrl(item.url),
        company_id: companyId,
        historial: [],
        sesion_id: crypto.randomUUID(),
      });
      const data = response?.data ?? response;
      if (typeof data?.respuesta !== 'string' || !data.respuesta.trim()) throw new Error('CONSULTA_SIN_RESPUESTA');
      setAnswer({
        id: 'detector-fiscal',
        rol: 'assistant',
        contenido: data.respuesta,
        estado_evidencia: data.estado_evidencia,
        fecha_consulta: data.fecha_consulta,
        fuentes_usadas: data.fuentes_usadas,
        derivar_asesor: data.derivar_asesor === true,
        nivel_riesgo: data.nivel_riesgo,
      });
    } catch (requestError) {
      const status = Number(requestError?.response?.status || requestError?.status);
      setError(status === 429
        ? 'Has alcanzado el límite de consultas. Vuelve a intentarlo más tarde.'
        : 'No se pudo consultar la orientación. Puedes abrir la fuente oficial de la medida.');
    } finally {
      working.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="mt-3 space-y-3">
      {!answer && (
        <Button type="button" variant="outline" size="sm" onClick={explainRequirements} disabled={loading} className="min-h-10 gap-2 whitespace-normal text-left">
          {loading ? <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" /> : <Sparkles aria-hidden="true" className="size-4 shrink-0" />}
          {loading ? 'Consultando requisitos…' : 'Consultar requisitos con IA'}
        </Button>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {answer && <div role="log" aria-label="Orientación fiscal"><MensajeChat mensaje={answer} companyId={companyId} onSolicitarRevision={null} /></div>}
    </div>
  );
}

function Opportunity({ item, companyId, profile, year }) {
  const scope = SCOPES.find(option => option.value === item.scope);
  const potential = item.status === 'potential';
  return (
    <li className="min-w-0">
      <details className="group rounded-xl border border-border bg-card shadow-card">
        <summary className="flex min-h-[4.25rem] cursor-pointer list-none items-start justify-between gap-4 rounded-xl p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>{item.scope === 'autonomica' && profile.tax === 'IS' ? 'Régimen territorial' : scope?.label}</span>
              {item.category && <span className="border-l border-border pl-2">{item.category}</span>}
              <span className={potential
                ? 'rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary'
                : 'rounded-full bg-secondary px-2 py-0.5 font-medium text-secondary-foreground'}>
                {potential ? 'Posible encaje' : 'Por revisar'}
              </span>
            </p>
            <p className="mt-1 break-words text-sm font-semibold leading-relaxed text-foreground">{item.title}</p>
          </div>
          <ChevronDown aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
        </summary>
        <div className="border-t border-border px-4 pb-4 pt-3">
          {item.summary && <p className="break-words text-sm leading-relaxed text-muted-foreground">{item.summary}</p>}
          {item.conditions?.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {item.conditions.map((condition, index) => <li key={index}>{condition}</li>)}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-3">
            <OfficialLink url={item.url}>Ver requisitos en la fuente oficial</OfficialLink>
            {item.legalUrl && item.legalUrl !== item.url && <OfficialLink url={item.legalUrl}>Normativa</OfficialLink>}
          </div>
          {TAX_LABELS[profile.tax] && officialUrl(item.url) &&
            <OpportunityGuidance item={item} companyId={companyId} profile={profile} year={year} />}
        </div>
      </details>
    </li>
  );
}

function searchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function Opportunities({ companyId, data, territorialReference = false }) {
  const [scope, setScope] = useState('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const terms = searchKey(search).split(/\s+/).filter(Boolean);
  const items = data.items.filter(item => officialUrl(item.url));
  const inScope = scope === 'all' ? items : items.filter(item => item.scope === scope);
  const matched = terms.length ? inScope.filter(item => {
    const text = searchKey([item.title, item.category, item.summary, ...(item.conditions || [])].join(' '));
    return terms.every(term => text.includes(term));
  }) : inScope;

  return (
    <section aria-label={territorialReference ? 'Medidas territoriales de referencia' : 'Deducciones y bonificaciones'} className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        {!territorialReference && <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs font-medium text-muted-foreground">Ámbito de la medida</legend>
          <div className="flex flex-wrap gap-1.5">
            {SCOPES.map(({ value, label }) => (
              <Button key={value} type="button" variant={scope === value ? 'default' : 'outline'} size="sm"
                aria-pressed={scope === value} onClick={() => { setScope(value); setLimit(PAGE_SIZE); }}
                className="min-h-10">
                {label}
              </Button>
            ))}
          </div>
        </fieldset>}
        <div className="relative w-full sm:max-w-xs">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Buscar medidas fiscales" type="search" value={search} placeholder="Buscar deducciones o bonificaciones"
            onChange={(event) => { setSearch(event.target.value); setLimit(PAGE_SIZE); }} className="h-10 pl-9 text-base sm:text-sm" />
        </div>
      </div>
      <p role="status" className="text-xs text-muted-foreground">{matched.length} {matched.length === 1 ? 'medida para revisar' : 'medidas para revisar'}</p>
      {matched.length ? (
        <ul className="grid items-start gap-3 lg:grid-cols-2">
          {matched.slice(0, limit).map((item) => <Opportunity key={item.id} item={item} companyId={companyId} profile={data.profile} year={data.year} />)}
        </ul>
      ) : (
        <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          {items.length ? 'Prueba con otros términos o cambia el ámbito.' : 'Consulta la cobertura de este ejercicio y los datos del perfil fiscal.'}
        </p>
      )}
      {limit < matched.length && (
        <Button type="button" variant="outline" onClick={() => setLimit(prev => prev + PAGE_SIZE)}>Ver más medidas</Button>
      )}
    </section>
  );
}

function TerritorialReference({ companyId, profile, coverage }) {
  const reference = coverage.territorialReference;
  if (!Number.isInteger(reference?.year) || !Array.isArray(reference.items) || !reference.items.length) return null;
  return (
    <details className="rounded-xl border border-border bg-muted/40 p-4">
      <summary className="cursor-pointer rounded-sm text-sm font-semibold text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        {profile.tax === 'IS' ? 'Incentivos territoriales' : 'Deducciones autonómicas'} de {profile.regionName} · Guía {reference.year}
      </summary>
      <p className="my-3 text-sm text-muted-foreground">
        Referencia del último manual disponible para tu territorio. Comprueba los requisitos y la vigencia para el ejercicio que estás consultando.
      </p>
      <Opportunities companyId={companyId} data={{ ...reference, profile }} territorialReference />
    </details>
  );
}

function CompanyDetector({ companyId, userId }) {
  const [selection, setSelection] = useState({ year: null, years: [] });
  const { year } = selection;
  const yearId = useId();
  const catalog = useQuery({
    queryKey: ['detector-fiscal', userId, companyId, year],
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
    refetchInterval: query => query.state.data?.watchAnnual ? ANNUAL_REFRESH_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: previous => previous,
    queryFn: async () => {
      const response = await base44.functions.invoke('fiscalOperations', {
        action: 'detector_fiscal',
        companyId,
        ...(year ? { year } : {}),
      });
      const data = response?.data ?? response;
      if (data?.ok !== true || data.companyId !== companyId || !Number.isInteger(data.year) ||
          (year && data.year !== year) || !Array.isArray(data.years) || !Array.isArray(data.items) ||
          !data.profile || !data.coverage) throw new Error('CATALOGO_NO_CONFIRMADO');
      return data;
    },
  });
  const meta = catalog.data?.companyId === companyId ? catalog.data : null;
  const confirmed = catalog.isSuccess && !catalog.isPlaceholderData && meta && (!year || meta.year === year);
  const years = [...new Set([...(meta?.years || selection.years), meta?.year, year])].filter(Number.isInteger).sort((a, b) => b - a);

  return (
    <>
      {years.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 sm:justify-end">
          <label htmlFor={yearId} className="text-sm font-medium text-foreground">Ejercicio</label>
          <select id={yearId} value={year || meta?.year || ''} onChange={(event) => setSelection({ year: Number(event.target.value), years })}
            className="min-h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {years.map(option => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
      )}
      {catalog.isPending || catalog.isPlaceholderData ? (
        <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Cargando catálogo fiscal…
        </p>
      ) : confirmed ? (
        <div className="space-y-4 sm:space-y-5">
          <div><FiscalProfile profile={meta.profile} year={meta.year} /></div>
          <Coverage coverage={meta.coverage} />
          <TerritorialReference key={meta.year} companyId={companyId} profile={meta.profile} coverage={meta.coverage} />
          <Opportunities key={meta.year} companyId={companyId} data={meta} />
          <p className="text-xs leading-relaxed text-muted-foreground">Las medidas son orientativas. Confirma los requisitos con Taxea antes de aplicarlas.</p>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card p-4">
          <p role="alert" className="mb-3 text-sm text-destructive">No se pudo cargar el catálogo de este ejercicio.</p>
          <Button type="button" variant="outline" onClick={() => void catalog.refetch()} disabled={catalog.isFetching}>Reintentar</Button>
        </div>
      )}
    </>
  );
}

export default function DetectorFiscal() {
  const { company, user, loadingCompany } = useOutletContext() || {};
  const companyId = company?.id;
  const userId = user?.id;

  if (!loadingCompany && !companyId && hasPlatformAdminRole(user?.role)) {
    return (
      <div className="mx-auto w-full max-w-6xl">
        <PageHeader title="Detector Fiscal" subtitle="Explora deducciones y bonificaciones según tu impuesto, territorio y ejercicio." />
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="mb-4 text-sm text-muted-foreground">Entra en la empresa desde la Bandeja del asesor para consultar su catálogo fiscal.</p>
          <Button asChild><Link to="/tax-accounting/asesoria">Seleccionar empresa</Link></Button>
        </div>
      </div>
    );
  }
  if (!loadingCompany && !companyId) return <NoCompanyState pageName="Detector Fiscal" />;
  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader title="Detector Fiscal" subtitle="Explora deducciones y bonificaciones según tu impuesto, territorio y ejercicio." />
      {loadingCompany ? (
        <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Cargando empresa…
        </p>
      ) : userId && companyId ? (
        <CompanyDetector key={`${userId}:${companyId}`} userId={userId} companyId={companyId} />
      ) : <p role="alert" className="text-sm text-muted-foreground">Vuelve a iniciar sesión para consultar el catálogo de tu empresa.</p>}
    </div>
  );
}
