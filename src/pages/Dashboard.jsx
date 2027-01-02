import { useEffect, useMemo } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import {
  Activity, AlertTriangle, ArrowRight, BarChart3, Bell,
  Calendar, Calculator, CheckCircle, ChevronRight, Database,
  Euro, FileText, Heart, Landmark, MapPinned, RefreshCw, TrendingDown, TrendingUp,
  Upload, Users, Wallet,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import EstadoFiscal from '@/components/EstadoFiscal';
import StatusBadge from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { computeBusinessHealth, fiscalCoverage } from '@/lib/businessHealthScore';
import { classifyObligations } from '@/lib/reportingPeriods.mjs';
import { canAccessTaxModule } from '@/lib/taxModuleAccess.mjs';

import { exerciseYears } from '@/lib/exerciseYears.mjs';
import { acceptsDashboardRetry, dashboardReading, dashboardRetryWait } from '@/lib/dashboardReading.mjs';
const CLOSED_FISCAL = new Set(['presentado', 'pagado', 'completado', 'cerrado', 'no_aplica']);
const LIVE_BUSINESS_ENTITIES = [
  'Invoice', 'InvoicePayment', 'Expense', 'JournalEntry', 'JournalEntryLine',
  'BankAccount', 'BankTransaction', 'Document', 'Employee', 'HRAbsence', 'HRDocument',
  'LaborOcrDocument', 'PayrollExtraction', 'SocialSecurityExtraction', 'FiscalError', 'Notification',
];
const LIVE_FISCAL_ENTITIES = ['TaxModel', 'TaxObligation', 'TaxPeriod', 'TaxFiling', 'Document'];
const SOURCE_TIMING = {
  staleTime: 45_000,
  refetchInterval: query => query.state.status === 'error' ? false : 120_000,
  refetchIntervalInBackground: false,
  retry: acceptsDashboardRetry,
  retryDelay: (_failures, error) => dashboardRetryWait(error),
};

const TAX_TOOLS = [
  { label: 'Contabilidad', to: '/tax-accounting/contabilidad', icon: Calculator, taxModule: 'contabilidad' },
  { label: 'Obligaciones', to: '/tax-accounting/obligaciones', icon: Calendar },
  { label: 'Facturas', to: '/tax-accounting/facturas', icon: FileText },
  { label: 'Ingresos y gastos', to: '/tax-accounting/ingresos-gastos', icon: BarChart3 },
];
const FIN_TOOLS = [
  { label: 'Tesorería', to: '/finance/treasury', icon: Landmark },
  { label: 'Cobros', to: '/finance/ar', icon: TrendingUp },
  { label: 'Pagos', to: '/finance/ap', icon: TrendingDown },
  { label: 'Centro de tesorería', to: '/finance/cashflow', icon: Activity },
];
const HR_TOOLS = [
  { label: 'Empleados', to: '/people/employees', icon: Users },
  { label: 'Ausencias', to: '/people/absences', icon: Calendar },
  { label: 'Documentos', to: '/people/documents', icon: FileText },
  { label: 'OCR laboral', to: '/tax-accounting/labor-ocr', icon: Euro, taxModule: 'labor-ocr' },
];

const currency = (value) => value == null || !Number.isFinite(Number(value)) ? 'N/D' : Number(value).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const shortDate = (value) => value ? new Date(value).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) : 'Sin fecha';
const timeOnly = (value) => value ? new Date(value).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '—';
const fiscalOpen = (item) => !CLOSED_FISCAL.has(String(item?.state || '').toLowerCase());

function KpiBlock({ label, value, sub, alert, warn }) {
  return (
    <div className="bg-card px-5 py-4 min-w-0">
      <p className={cn('text-xl font-bold leading-tight truncate', alert ? 'text-red-600' : warn ? 'text-amber-600' : 'text-foreground')} title={String(value)}>{value}</p>
      <p className="text-xs text-muted-foreground mt-1.5 leading-snug">{label}</p>
      {sub && <p className="text-[10px] text-muted-foreground/70 mt-0.5 truncate" title={sub}>{sub}</p>}
    </div>
  );
}

function DeptCard({ color, bgLight, border, icon: DeptIcon, title, to, kpis, tools }) {
  return (
    <section className={cn('bg-card rounded-xl border overflow-hidden flex flex-col', border)}>
      <div className={cn('flex items-center justify-between px-5 py-3.5 border-b', bgLight, border)}>
        <div className="flex items-center gap-2.5"><DeptIcon className={cn('w-4 h-4', color)} /><h2 className={cn('font-jakarta font-bold text-sm', color)}>{title}</h2></div>
        <Link to={to} className={cn('flex items-center gap-0.5 text-xs font-medium hover:underline', color)}>Ver todo <ChevronRight className="w-3.5 h-3.5" /></Link>
      </div>
      <div className="grid grid-cols-2 gap-px bg-border flex-1">{kpis.map((kpi) => <KpiBlock key={kpi.label} {...kpi} />)}</div>
      <div className="px-5 py-3 border-t border-border bg-secondary/30 flex flex-wrap gap-x-4 gap-y-1.5">
        {tools.map(({ label, to: toolTo, icon: ToolIcon }) => <Link key={label} to={toolTo} className="text-xs text-primary hover:underline font-medium flex items-center gap-1"><ToolIcon className="w-3 h-3" />{label}</Link>)}
      </div>
    </section>
  );
}

function ScoreRing({ score }) {
  const hasScore = Number.isFinite(score);
  const safeScore = hasScore ? score : 0;
  const color = !hasScore ? '#94a3b8' : safeScore >= 80 ? '#16a34a' : safeScore >= 55 ? '#d97706' : '#dc2626';
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg width="100" height="100" viewBox="0 0 100 100" className="flex-shrink-0" aria-label={hasScore ? `Health Score ${score} sobre 100` : 'Health Score sin datos'}>
      <circle cx="50" cy="50" r={radius} fill="none" stroke="#e5e7eb" strokeWidth="8" />
      <circle cx="50" cy="50" r={radius} fill="none" stroke={color} strokeWidth="8" strokeDasharray={`${(safeScore / 100) * circumference} ${circumference}`} strokeDashoffset={circumference / 4} strokeLinecap="round" className="transition-all duration-500" />
      <text x="50" y="47" textAnchor="middle" fontSize="18" fontWeight="700" fill={color}>{hasScore ? score : '—'}</text>
      <text x="50" y="61" textAnchor="middle" fontSize="10" fill="#9ca3af">{hasScore ? '/ 100' : 'sin datos'}</text>
    </svg>
  );
}

function HealthDimensions({ health }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mt-3">
      {health.dimensions.map((dimension) => (
        <div key={dimension.key} className="rounded-lg border border-border bg-background/60 px-2.5 py-2" title={dimension.reasons.join(' ')}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-muted-foreground truncate">{dimension.label}</span>
            <span className={cn('text-xs font-bold', dimension.score === null ? 'text-muted-foreground' : dimension.score >= 80 ? 'text-emerald-600' : dimension.score >= 55 ? 'text-amber-600' : 'text-red-600')}>{dimension.score ?? 'N/D'}</span>
          </div>
          <div className="mt-1.5 h-1 rounded-full bg-secondary overflow-hidden"><div className={cn('h-full rounded-full', dimension.score === null ? 'bg-slate-300' : dimension.score >= 80 ? 'bg-emerald-500' : dimension.score >= 55 ? 'bg-amber-500' : 'bg-red-500')} style={{ width: `${dimension.score ?? 8}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function SourcePulse({ label, value, ok = true }) {
  return <div className="flex items-center justify-between gap-3 py-2"><span className="text-xs text-muted-foreground">{label}</span><span className={cn('text-[11px] font-medium text-right', ok ? 'text-foreground' : 'text-amber-600')}>{value || 'Sin datos'}</span></div>;
}

export default function Dashboard() {
  const { user, company, isAdmin, loadingCompany } = useOutletContext() || {};
  const [search, setSearch] = useSearchParams();
  const zone = company?.timezone === 'Atlantic/Canary' ? 'Atlantic/Canary' : 'Europe/Madrid';
  const currentYear = Number(new Intl.DateTimeFormat('es-ES', { year: 'numeric', timeZone: zone }).format(new Date()));
  const years = useMemo(() => exerciseYears(currentYear), [currentYear]);
  const requestedYear = search.get('ejercicio');
  const selectedYear = years.includes(Number(requestedYear)) ? Number(requestedYear) : currentYear;
  const companyId = company?.id;
  const queryClient = useQueryClient();
  const scope = useMemo(() => [user?.id, companyId, selectedYear], [user?.id, companyId, selectedYear]);
  const businessKey = useMemo(() => ['portal-dashboard-business', ...scope], [scope]);
  const fiscalKey = useMemo(() => ['portal-dashboard-fiscal', ...scope], [scope]);
  const businessQuery = useQuery({
    ...SOURCE_TIMING, queryKey: businessKey, enabled: Boolean(companyId),
    queryFn: async () => dashboardReading(await base44.functions.invoke('businessDashboardOperations', {
      action: 'summary', companyId, year: selectedYear,
    }), companyId, selectedYear, 'year'),
  });
  const fiscalQuery = useQuery({
    ...SOURCE_TIMING, queryKey: fiscalKey, enabled: Boolean(companyId),
    queryFn: async () => dashboardReading(await base44.functions.invoke('fiscalCalendarOperations', {
      action: 'bundle', companyId, fiscalYear: selectedYear,
    }), companyId, selectedYear, 'fiscalYear'),
  });
  const summary = businessQuery.data;
  const fiscal = fiscalQuery.data;
  const refreshing = businessQuery.isFetching || fiscalQuery.isFetching;
  const failedSources = [businessQuery.isError && 'indicadores del negocio', fiscalQuery.isError && 'calendario fiscal'].filter(Boolean);
  const selectYear = (year) => setSearch(previous => {
    const next = new URLSearchParams(previous);
    next.set('ejercicio', year);
    return next;
  }, { replace: true });
  const refresh = () => Promise.allSettled([
    businessQuery.refetch({ cancelRefetch: false }), fiscalQuery.refetch({ cancelRefetch: false }),
  ]);

  useEffect(() => {
    if (!companyId) return undefined;
    const sources = {
      business: { key: businessKey, timer: null, refreshedAt: Date.now() },
      fiscal: { key: fiscalKey, timer: null, refreshedAt: Date.now() },
    };
    function queueRefresh(source) {
      if (source.timer !== null) return;
      source.timer = window.setTimeout(() => {
        source.timer = null;
        source.refreshedAt = Date.now();
        const refetchType = document.visibilityState === 'visible' ? 'active' : 'none';
        void queryClient.invalidateQueries({ queryKey: source.key, exact: true, refetchType }, { cancelRefetch: false });
      }, Math.max(1000, source.refreshedAt + 30_000 - Date.now()));
    }
    const names = new Set([...LIVE_BUSINESS_ENTITIES, ...LIVE_FISCAL_ENTITIES]);
    const unsubscribers = [];
    for (const name of names) {
      try {
        const unsubscribe = base44.entities[name]?.subscribe?.(event => {
          const row = event?.data;
          const changedCompany = row?.company_id ?? row?.companyId;
          if (changedCompany && changedCompany !== companyId) return;
          if (LIVE_BUSINESS_ENTITIES.includes(name)) queueRefresh(sources.business);
          if (LIVE_FISCAL_ENTITIES.includes(name)) queueRefresh(sources.fiscal);
        });
        if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
      } catch {
        // Interval and focus refetches remain available when live events are unavailable.
      }
    }
    return () => {
      Object.values(sources).forEach(source => window.clearTimeout(source.timer));
      unsubscribers.forEach(unsubscribe => { try { unsubscribe(); } catch { /* noop */ } });
    };
  }, [businessKey, companyId, fiscalKey, queryClient]);

  const derived = useMemo(() => {
    const items = fiscal?.items || [];
    const dates = classifyObligations(items, { horizon: 15 });
    const openObligations = items.filter(fiscalOpen);
    const overdueObligations = dates.overdue;
    const urgentObligations = dates.upcoming;
    const health = computeBusinessHealth(summary, fiscal, { stale: businessQuery.isError || fiscalQuery.isError });
    const readiness = fiscal ? fiscalCoverage(fiscal) : { active: false, reason: 'Calendario fiscal sin datos disponibles' };
    const fiscalStatus = overdueObligations.length || summary?.operations?.criticalErrors ? 'rojo' : urgentObligations.length || !readiness.active || fiscal?.unlinkedDocuments?.length ? 'amarillo' : items.length ? 'verde' : 'gris';
    return { openObligations, overdueObligations, urgentObligations, upcomingObligations: classifyObligations(items, { horizon: 30 }).upcoming, health, fiscalStatus, readiness };
  }, [summary, fiscal, businessQuery.isError, fiscalQuery.isError]);

  if (loadingCompany && !company) return <DashboardSkeleton />;
  if (!company) return (
    <div className="animate-fade-in max-w-xl mx-auto mt-16 text-center">
      <div className="w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto mb-4"><Upload className="w-7 h-7 text-primary" /></div>
      <h2 className="text-lg font-jakarta font-bold mb-2">Configura tu empresa</h2>
      <p className="text-sm text-muted-foreground mb-6">Necesitas configurar los datos de tu empresa para activar el portal y sus indicadores.</p>
      <Button asChild><Link to="/ajustes">Configurar empresa</Link></Button>
    </div>
  );

  const noReading = !summary && !fiscal;
  const sourceKnown = (...names) => Boolean(summary) && names.every(name => !summary.sourceErrors?.[name]);
  const accounting = summary?.accounting || {};
  const pnl = accounting.pnl || {};
  const quality = accounting.quality || {};
  const finance = summary?.finance || {};
  const receivables = finance.receivables || {};
  const payables = finance.payables || {};
  const treasury = summary?.treasury || {};
  const people = summary?.people || {};
  const operations = summary?.operations || {};
  const documents = summary?.documents || {};
  const notifications = (operations.unreadNotifications || []).filter(notification => notification.tipo !== 'modelo_presentado');

  return (
    <main className="taxea-command-center animate-fade-in space-y-5">
      {summary?.coverage?.complete === false && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Lectura parcial: faltan fuentes. Los apartados sin información no se consideran correctos por defecto.</p>}
      <header className="taxea-command-hero">
        <div className="relative z-10 min-w-0">
          <p className="taxea-command-kicker"><span />Taxea Business OS · datos reales</p>
          <h1>{isAdmin ? company?.razon_social || 'Dashboard' : `Hola, ${user?.full_name?.split(' ')[0] || 'Cliente'}`}</h1>
          <p className="mt-2 text-sm">{company?.razon_social} · ejercicio {selectedYear}</p>
        </div>
        <div className="taxea-hero-controls relative z-10 flex items-center gap-2">
          <div className="hidden md:flex items-center gap-1.5 text-[11px] text-muted-foreground bg-background/80 border border-border rounded-lg px-2.5 h-9"><Database className="w-3.5 h-3.5 text-emerald-500" />Actualizado {timeOnly(summary?.generatedAt || fiscal?.generatedAt)}</div>
          <Button type="button" variant="outline" size="sm" className="h-9" onClick={refresh} disabled={refreshing} aria-label="Actualizar dashboard"><RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} /><span className="hidden sm:inline ml-1.5">Actualizar</span></Button>
          <Select value={String(selectedYear)} onValueChange={selectYear}><SelectTrigger aria-label="Ejercicio" className="w-24 h-9 text-xs"><SelectValue /></SelectTrigger><SelectContent>{years.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}</SelectContent></Select>
        </div>
      </header>

      {failedSources.length > 0 && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold">Actualización parcial de {selectedYear}</p>
            <p className="text-xs mt-0.5">No se han podido consultar {failedSources.join(' y ')}. Puedes cambiar de ejercicio o reintentar.</p>
          </div>
          <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>Reintentar</Button>
        </div>
      )}

      {noReading ? refreshing ? <DashboardSkeleton /> : (
        <section className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="font-semibold">Acceso a tu documentación</h2>
          <div className="flex flex-wrap gap-4 text-sm text-primary">
            <Link to="/tax-accounting/facturas">Facturas</Link>
            <Link to="/tax-accounting/ingresos-gastos">Ingresos y gastos</Link>
            <Link to="/tax-accounting/libros">Libros e informes</Link>
            <Link to="/tax-accounting/obligaciones">Calendario y obligaciones</Link>
          </div>
        </section>
      ) : <>
      {(operations.criticalErrors > 0 || derived.overdueObligations.length > 0 || derived.urgentObligations.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {operations.criticalErrors > 0 && <Link to="/errores" className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold px-3 py-1.5 rounded-lg"><AlertTriangle className="w-3.5 h-3.5" />{operations.criticalErrors} incidencia(s) crítica(s)</Link>}
          {derived.overdueObligations.length > 0 && <Link to="/tax-accounting/obligaciones" className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold px-3 py-1.5 rounded-lg"><Calendar className="w-3.5 h-3.5" />{derived.overdueObligations.length} obligación(es) vencida(s)</Link>}
          {derived.urgentObligations.length > 0 && <Link to="/tax-accounting/obligaciones" className="inline-flex items-center gap-1.5 bg-orange-50 border border-orange-200 text-orange-700 text-xs font-semibold px-3 py-1.5 rounded-lg"><Calendar className="w-3.5 h-3.5" />{derived.urgentObligations.length} vencimiento(s) en 15 días</Link>}
        </div>
      )}

      {notifications.length > 0 && <div className="grid grid-cols-1 md:grid-cols-2 gap-2">{notifications.slice(0, 2).map((notification) => <div key={notification.id} className="flex items-start gap-3 bg-primary/5 border border-primary/20 rounded-xl p-3"><Bell className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" /><div><p className="text-sm font-semibold">{notification.titulo}</p><p className="text-xs text-muted-foreground">{notification.mensaje}</p></div></div>)}</div>}

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl px-5 py-4 col-span-2 lg:col-span-1">
          <div className="flex items-center gap-4"><ScoreRing score={derived.health.score} /><div className="min-w-0"><p className="text-sm font-jakarta font-bold">Estado operativo</p><p className="text-xs text-muted-foreground mt-0.5">Cobertura {derived.health.coverage}% del índice con datos</p>{derived.health.reasons[0] && <p className="text-[11px] text-amber-600 mt-1 font-medium leading-snug">{derived.health.reasons[0]}</p>}</div></div>
          <HealthDimensions health={derived.health} />
        </div>
        <div className="bg-card border border-border rounded-xl px-5 py-4"><p className="text-2xl font-bold text-emerald-600">{currency(pnl.income)}</p><p className="text-xs text-muted-foreground mt-1 flex items-center gap-1"><TrendingUp className="w-3 h-3" />Ingresos contables confirmados</p><p className="text-[10px] text-muted-foreground/70 mt-0.5">Solo asientos cuadrados · {selectedYear}</p></div>
        <div className="bg-card border border-border rounded-xl px-5 py-4"><p className={cn('text-2xl font-bold', pnl.result >= 0 ? 'text-primary' : 'text-red-600')}>{currency(pnl.result)}</p><p className="text-xs text-muted-foreground mt-1 flex items-center gap-1"><Euro className="w-3 h-3" />Resultado contable confirmado</p><p className={cn('text-[10px] font-medium mt-0.5', pnl.margin == null ? 'text-muted-foreground' : pnl.margin >= 0 ? 'text-emerald-600' : 'text-red-600')}>Margen {pnl.margin == null ? 'N/D' : `${pnl.margin}%`}</p></div>
        <div className="bg-card border border-border rounded-xl px-5 py-4"><p className={cn('text-2xl font-bold', derived.overdueObligations.length ? 'text-red-600' : 'text-foreground')}>{fiscal ? derived.openObligations.length : 'N/D'}</p><p className="text-xs text-muted-foreground mt-1 flex items-center gap-1"><Calendar className="w-3 h-3" />Obligaciones pendientes {selectedYear}</p><p className="text-[10px] text-muted-foreground/70 mt-0.5">{fiscal ? `${derived.overdueObligations.length} vencidas · ${derived.urgentObligations.length} próximas` : 'Sin lectura fiscal disponible'}</p></div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-card border border-border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-border"><div><h2 className="text-sm font-jakarta font-semibold">Ingresos y gastos contables · {selectedYear}</h2><p className="text-[10px] text-muted-foreground mt-0.5">Asientos confirmados, cuadrados y clasificados por cuentas 7/6</p></div>{canAccessTaxModule('contabilidad', user?.role) && <Link to="/tax-accounting/contabilidad" className="text-xs text-primary hover:underline flex items-center gap-1">Ver contabilidad <ArrowRight className="w-3 h-3" /></Link>}</div>
          <div className="px-4 py-4">
            {(accounting.monthly || []).some((row) => row.ingresos || row.gastos) ? <ResponsiveContainer width="100%" height={205}><BarChart data={accounting.monthly} barSize={10} barGap={2}><CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => value >= 1000 ? `${Math.round(value / 1000)}k` : value} /><Tooltip formatter={(value) => currency(value)} contentStyle={{ fontSize: 12, borderRadius: 8 }} /><Bar dataKey="ingresos" fill="#16a34a" radius={[3, 3, 0, 0]} name="Ingresos" /><Bar dataKey="gastos" fill="#dc2626" radius={[3, 3, 0, 0]} name="Gastos" opacity={0.72} /></BarChart></ResponsiveContainer> : <div className="h-[205px] flex items-center justify-center text-center"><div><BarChart3 className="w-7 h-7 text-muted-foreground/40 mx-auto mb-2" /><p className="text-xs text-muted-foreground">{summary ? `No hay asientos confirmados con cuentas 6/7 en ${selectedYear}` : 'Contabilidad sin datos disponibles'}</p></div></div>}
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <EstadoFiscal estado={derived.fiscalStatus} />
          <div className="bg-card border border-border rounded-xl px-5 py-4 space-y-3">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Indicadores clave reales</h2>
            {[
              { label: 'Tesorería actual EUR', value: treasury.balanceKnown ? currency(treasury.cashEur) : '—', warn: !treasury.connectedAccounts },
              { label: 'Pendiente de cobro', value: currency(receivables.outstanding), warn: receivables.overdue > 0 },
              { label: 'Pendiente de pago', value: currency(payables.outstanding), warn: payables.overdue > 0 },
              { label: 'Conciliación bancaria', value: treasury.reconciliationRate === null || treasury.reconciliationRate === undefined ? 'N/D' : `${treasury.reconciliationRate}%`, warn: treasury.unreconciled > 0 },
              { label: 'Facturas sin asiento válido', value: quality.pendingInvoicePostings ?? 'N/D', warn: quality.pendingInvoicePostings > 0 },
              { label: 'Revisión laboral pendiente', value: sourceKnown('LaborOcrDocument') ? people.laborDocumentsReview || 0 : 'N/D', warn: people.laborDocumentsReview > 0 },
            ].map((indicator) => <div key={indicator.label} className="flex items-center justify-between gap-3 border-b border-border/60 last:border-0 pb-2 last:pb-0"><span className="text-xs text-foreground">{indicator.label}</span><span className={cn('text-xs font-bold text-right', indicator.warn ? 'text-amber-600' : 'text-emerald-600')}>{indicator.value}</span></div>)}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <DeptCard icon={Calculator} color="text-taxea-red" bgLight="bg-red-50/60" border="border-red-100" title="Fiscalidad y Contabilidad" to="/tax-accounting/dashboard" kpis={[
          { label: 'Asientos confirmados', value: quality.confirmedEntries ?? 'N/D', sub: summary ? `${accounting.report?.excludedEntries || 0} excluidos del informe` : '' },
          { label: 'Facturas sin asiento válido', value: quality.pendingInvoicePostings ?? 'N/D', alert: quality.pendingInvoicePostings > 0 },
          { label: 'Obligaciones abiertas', value: fiscal ? derived.openObligations.length : 'N/D', warn: derived.urgentObligations.length > 0 },
          { label: 'Incidencias contables/fiscales', value: sourceKnown('FiscalError') ? operations.openErrors || 0 : 'N/D', alert: operations.criticalErrors > 0 },
        ]} tools={TAX_TOOLS.filter(tool => canAccessTaxModule(tool.taxModule, user?.role))} />
        <DeptCard icon={Wallet} color="text-emerald-700" bgLight="bg-emerald-50/60" border="border-emerald-100" title="Finanzas y tesorería" to="/finance/dashboard" kpis={[
          { label: 'Saldo actual EUR', value: treasury.balanceKnown ? currency(treasury.cashEur) : '—', sub: `${treasury.connectedAccounts || 0} cuenta(s) conectada(s)` },
          { label: 'Sin conciliar', value: treasury.unreconciled ?? 'N/D', warn: treasury.unreconciled > 0, sub: treasury.reconciliationRate != null ? `${treasury.reconciliationRate}% conciliado` : '' },
          { label: 'Cobros vencidos', value: currency(receivables.overdueAmount), alert: receivables.overdue > 0, sub: `${receivables.overdue || 0} factura(s)` },
          { label: 'Pagos vencidos', value: currency(payables.overdueAmount), alert: payables.overdue > 0, sub: `${payables.overdue || 0} factura(s)` },
        ]} tools={FIN_TOOLS} />
        <div className="rounded-xl border border-cyan-200 bg-gradient-to-br from-slate-950 to-slate-800 p-5 text-white"><div className="flex items-center gap-2"><MapPinned className="h-5 w-5 text-cyan-300" /><h3 className="font-jakarta text-sm font-bold">Subvenciones y Ayudas</h3></div><p className="mt-3 text-xs leading-relaxed text-slate-300">Mapa de España, ayudas para autónomos y búsqueda por provincia y actividad con fuente oficial.</p><Link to="/subvenciones" className="mt-5 inline-flex rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-50">Explorar ayudas</Link></div>
        <div className="rounded-xl border border-cyan-200 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 p-5 text-white"><div className="flex items-center gap-2"><Landmark className="h-5 w-5 text-cyan-300" /><h3 className="font-jakarta text-sm font-bold">Licitaciones y contratos públicos</h3></div><p className="mt-3 text-xs leading-relaxed text-slate-300">Busca expedientes abiertos, anuncios previos y consultas preliminares en las fuentes oficiales de contratación.</p><Link to="/licitaciones" className="mt-5 inline-flex rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-50">Explorar licitaciones</Link></div>
        <DeptCard icon={Heart} color="text-rose-700" bgLight="bg-rose-50/60" border="border-rose-100" title="Recursos humanos y personas" to="/people/dashboard" kpis={[
          { label: 'Empleados activos', value: sourceKnown('Employee') ? people.activeEmployees || 0 : 'N/D', sub: `${people.employees || 0} total plantilla` },
          { label: 'Ausencias actuales', value: sourceKnown('HRAbsence') ? people.currentAbsences || 0 : 'N/D', sub: `${people.pendingAbsences || 0} pendientes` },
          { label: 'Docs pendientes de firma', value: sourceKnown('HRDocument') ? people.pendingSignature || 0 : 'N/D', warn: people.pendingSignature > 0, sub: `${people.expiredDocuments || 0} expirados` },
          { label: 'Extracciones a revisar', value: people.laborDocumentsReview ?? 'N/D', warn: people.laborDocumentsReview > 0, sub: `${people.payrollWarnings || 0} advertencias` },
        ]} tools={HR_TOOLS.filter(tool => canAccessTaxModule(tool.taxModule, user?.role))} />
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-border"><h2 className="text-sm font-jakarta font-semibold flex items-center gap-2"><Calendar className="w-3.5 h-3.5 text-muted-foreground" />Próximas obligaciones</h2><Link to="/tax-accounting/obligaciones" className="text-xs text-primary hover:underline">Ver calendario</Link></div>
          <div className="divide-y divide-border/60">
            {derived.upcomingObligations.length === 0 ? <EmptyState icon={CheckCircle} text={derived.readiness.active ? 'Sin vencimientos abiertos en los próximos 30 días' : derived.readiness.reason} /> : derived.upcomingObligations.slice(0, 5).map((item) => <div key={item.calendarKey || item.key} className="px-5 py-2.5 flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-xs font-medium truncate">Modelo {item.code} · {item.name}</p><p className="text-[11px] text-muted-foreground">{item.period} · Presentación {shortDate(item.filingDeadline)}{item.domicileDeadline ? ` · Domiciliación ${shortDate(item.domicileDeadline)}` : ''}</p></div><StatusBadge status={item.state || 'pendiente_documentacion'} /></div>)}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-border"><h2 className="text-sm font-jakarta font-semibold flex items-center gap-2"><Users className="w-3.5 h-3.5 text-muted-foreground" />Equipo en tiempo real</h2><Link to="/people/employees" className="text-xs text-primary hover:underline">Ver todos</Link></div>
          <div className="divide-y divide-border/60">{!people.team?.length ? <EmptyState icon={Users} text={sourceKnown('Employee') ? 'Sin empleados activos registrados' : 'Equipo sin datos disponibles'} /> : people.team.slice(0, 5).map((employee) => <div key={employee.id} className="px-5 py-2.5 flex items-center gap-3"><div className="w-7 h-7 rounded-full bg-rose-100 flex items-center justify-center flex-shrink-0"><span className="text-[11px] font-bold text-rose-700">{employee.name.charAt(0).toUpperCase()}</span></div><div className="flex-1 min-w-0"><p className="text-xs font-medium truncate">{employee.name}</p><p className="text-[11px] text-muted-foreground truncate">{employee.department || 'Sin departamento informado'}</p></div><span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full font-medium">Activo</span></div>)}</div>
        </div>

        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-border"><h2 className="text-sm font-jakarta font-semibold flex items-center gap-2"><Activity className="w-3.5 h-3.5 text-muted-foreground" />Actividad reciente</h2><span className="text-[10px] text-muted-foreground">Multidepartamento</span></div>
          <div className="divide-y divide-border/60">{!summary?.activity?.length ? <EmptyState icon={Activity} text={summary ? 'Sin actividad reciente' : 'Actividad sin datos disponibles'} /> : summary.activity.slice(0, 6).map((event) => <Link key={event.id} to={event.route || '/'} className="px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-secondary/40"><div className="flex items-center gap-2.5 min-w-0"><span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', event.type === 'bank' ? 'bg-blue-500' : event.type === 'entry' ? 'bg-violet-500' : event.type === 'labor' ? 'bg-rose-500' : event.type === 'expense' ? 'bg-red-400' : 'bg-emerald-500')} /><div className="min-w-0"><p className="text-xs font-medium truncate">{event.title}</p><p className="text-[11px] text-muted-foreground truncate">{event.detail || shortDate(event.date)}</p></div></div><div className="text-right flex-shrink-0">{Number.isFinite(event.amount) && event.amount !== 0 && <p className={cn('text-xs font-semibold', event.amount < 0 ? 'text-red-600' : 'text-foreground')}>{currency(event.amount)}</p>}<p className="text-[10px] text-muted-foreground">{shortDate(event.date)}</p></div></Link>)}</div>
        </div>
      </section>

      <section className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-border"><div><h2 className="text-sm font-jakarta font-semibold flex items-center gap-2"><Database className="w-3.5 h-3.5 text-muted-foreground" />Fuentes y frescura del dashboard</h2><p className="text-[10px] text-muted-foreground mt-0.5">Ninguna cifra se estima desde tarjetas estáticas</p></div><span className="text-[10px] text-muted-foreground">Generado {summary?.generatedAt ? new Date(summary.generatedAt).toLocaleString('es-ES') : '—'}</span></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-x-6 px-5 divide-y sm:divide-y-0">
          <SourcePulse label="Contabilidad" value={accounting.freshness || shortDate(summary?.freshness?.accounting)} ok={quality.unbalancedEntries === 0} />
          <SourcePulse label="Facturación" value={shortDate(summary?.freshness?.invoices)} ok={quality.pendingInvoicePostings === 0} />
          <SourcePulse label="Banca" value={treasury.lastSync ? new Date(treasury.lastSync).toLocaleString('es-ES') : 'Sin sincronización'} ok={treasury.balanceKnown === true} />
          <SourcePulse label="Fiscalidad" value={derived.readiness.active ? `${fiscal?.models?.length || 0} modelos activos` : derived.readiness.reason} ok={derived.readiness.active} />
          <SourcePulse label="Laboral y documentos" value={shortDate(summary?.freshness?.labor || summary?.freshness?.documents)} ok={sourceKnown('LaborOcrDocument') && sourceKnown('Document') && (people.laborDocumentsReview || 0) + (documents.rejected || 0) === 0} />
        </div>
      </section>
      </>}
    </main>
  );
}

function EmptyState({ icon: Icon, text }) {
  return <div className="px-5 py-8 text-center"><Icon className="w-6 h-6 text-muted-foreground/40 mx-auto mb-2" /><p className="text-xs text-muted-foreground">{text}</p></div>;
}

function DashboardSkeleton() {
  return <div className="space-y-5 animate-pulse"><div className="h-28 bg-muted rounded-2xl" /><div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{[0, 1, 2, 3].map((item) => <div key={item} className="h-28 bg-muted rounded-xl" />)}</div><div className="grid grid-cols-1 lg:grid-cols-3 gap-4"><div className="lg:col-span-2 h-72 bg-muted rounded-xl" /><div className="h-72 bg-muted rounded-xl" /></div><div className="grid grid-cols-1 lg:grid-cols-3 gap-4">{[0, 1, 2].map((item) => <div key={item} className="h-52 bg-muted rounded-xl" />)}</div></div>;
}
