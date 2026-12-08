import { useEffect, useMemo, useRef, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import CfoManagement from './CfoManagement';
import { budgetComparison, cashForecast, debtCapacity, discountedValue, financialPlan, loanSchedule, money, numberOrNull, planningBaseline, projectReturn, relativeValue } from '../../lib/cfoPlanning.mjs';

const subviews = [['manage', 'Diagnóstico'], ['cash', 'Tesorería'], ['budget', 'Presupuesto'], ['plan', 'Escenarios'], ['debt', 'Financiación'], ['value', 'Inversión y valoración'], ['export', 'Informes']];
const plans = [['cautious', 'Prudente'], ['base', 'Base'], ['upside', 'Expansión']];
const audiences = [['management', 'Dirección'], ['bank', 'Banco'], ['investor', 'Inversores'], ['tender', 'Licitación']];
const fmt = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const euro = n => Number.isFinite(n) ? euros.format(n) : '—';
const date = value => value ? value.split('-').reverse().join('/') : '—';
const input = 'mt-1 h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground';
const formGrid = 'grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4';
const statusNames = { pending: 'Pendiente', 'in-progress': 'En curso', done: 'Cerrada' };

const planFields = {
  revenue: 'Ventas del año 1 (€)', variablePct: 'Coste variable sobre ventas (%)', fixedCosts: 'Costes fijos del año 1 (€)',
  salesGrowth: 'Crecimiento anual de ventas (%)', costGrowth: 'Crecimiento anual de costes fijos (%)', depreciation: 'Amortización contable anual (€)',
  capex: 'Inversión anual (€)', taxPct: 'Tipo efectivo estimado (%)', collectionDays: 'Días de cobro', paymentDays: 'Días de pago de compras',
  openingWorkingCapital: 'Circulante operativo inicial (€)', openingCash: 'Caja inicial (€)', openingDebt: 'Deuda financiera inicial (€)',
  interest: 'Intereses anuales (€)', principal: 'Principal anual a devolver (€)', newDebt: 'Nueva deuda anual (€)',
  capitalContribution: 'Aportaciones anuales (€)', distribution: 'Dividendos o retiradas anuales (€)', years: 'Años de proyección',
};
const balanceFields = { openingFixedAssets: 'Inmovilizado neto inicial (€)', openingReceivables: 'Clientes iniciales (€)', openingPayables: 'Proveedores iniciales (€)', otherAssets: 'Otros activos iniciales (€)', otherLiabilities: 'Otros pasivos iniciales (€)', openingEquity: 'Patrimonio neto inicial (€)' };
const planDefaults = { revenue: '', variablePct: '', fixedCosts: '', taxPct: '', openingWorkingCapital: '', openingCash: '', openingDebt: '', salesGrowth: '0', costGrowth: '0', collectionDays: '30', paymentDays: '30', depreciation: '0', capex: '0', interest: '0', principal: '0', newDebt: '0', capitalContribution: '0', distribution: '0', years: '3', openingFixedAssets: '', openingReceivables: '', openingPayables: '', otherAssets: '', otherLiabilities: '', openingEquity: '' };
const loanDefaults = { principal: '', rate: '', months: '', fees: '0' };
const loanFields = { principal: 'Capital (€)', rate: 'Interés nominal anual (%)', months: 'Plazo (meses)', fees: 'Comisiones iniciales (€)' };
const capacityDefaults = { cashAvailable: '', existingService: '', target: '1.25', rate: '', months: '' };
const capacityFields = { cashAvailable: 'Caja anual antes de deuda (€)', existingService: 'Cuotas anuales existentes (€)', target: 'Cobertura mínima (veces)', rate: 'Interés nominal anual (%)', months: 'Plazo (meses)' };
const valuationDefaults = { rate: '', growth: '', netDebt: '', ebitda: '', low: '', high: '', equity: '', adjustment: '', stake: '' };
const projectDefaults = { investment: '', rate: '', year1: '', year2: '', year3: '', year4: '', year5: '' };
const newDraft = () => ({ opening: '', minimum: '0', overrides: {}, events: [], budgets: {}, plan: { ...planDefaults }, a: { ...loanDefaults }, b: { ...loanDefaults }, capacity: { ...capacityDefaults }, valuation: { ...valuationDefaults }, project: { ...projectDefaults }, actions: [], notes: '' });

function Card({ title, children }) {
  return <article className="mr-card"><header className="mr-card-head"><h3>{title}</h3></header>{children}</article>;
}

function Field({ label, value, onChange, type = 'number', step = 'any' }) {
  return <label className="min-w-0 text-xs text-muted-foreground">{label}
    <input className={input} type={type} step={type === 'number' ? step : undefined} maxLength={type === 'text' ? 100 : undefined} value={value ?? ''} onChange={event => onChange(event.target.value)} />
  </label>;
}

function Fields({ fields, values, onChange }) {
  return <div className={formGrid}>{Object.entries(fields).map(([key, label]) => <Field key={key} label={label} value={values[key]} onChange={value => onChange(key, value)} />)}</div>;
}

function Metrics({ values }) {
  return <div className="mr-kpis">{values.map(([label, value, note]) => <div className="mr-metric" key={label}>
    <span className="mr-metric-label">{label}</span><strong className="!whitespace-normal break-words">{value}</strong>{note && <div className="mr-metric-bottom">{note}</div>}
  </div>)}</div>;
}

function Table({ headers, rows }) {
  return <div className="mr-table-wrap"><table className="mr-table"><thead><tr>{headers.map(header => <th scope="col" key={header}>{header}</th>)}</tr></thead>
    <tbody>{rows.length ? rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell ?? '—'}</td>)}</tr>) : <tr><td className="mr-empty" colSpan={headers.length}>Introduce los datos para ver el cálculo.</td></tr>}</tbody></table></div>;
}

const cashHeaders = ['Semana', 'Hasta', 'Cobros facturas', 'Pagos facturas', 'Otros cobros', 'Otros pagos', 'Caja final'];
const planHeaders = ['Año', 'Ventas', 'Variables', 'Fijos', 'EBITDA', 'EBIT', 'Impuestos', 'Resultado', 'Circulante', 'Inversión', 'Flujo libre', 'Servicio deuda', 'Dividendos', 'Caja final', 'Deuda final'];
const loanHeaders = ['Mes', 'Cuota', 'Intereses', 'Principal', 'Saldo'];
const balanceHeaders = ['Año', 'Activo', 'Pasivo', 'Patrimonio neto', 'Inmovilizado neto', 'Diferencia'];
const budgetHeaders = ['Mes', 'Ventas reales', 'Ventas presupuesto', 'Desviación ventas', 'Coste operativo real', 'Coste presupuesto', 'Ahorro / exceso', 'EBITDA real', 'EBITDA presupuesto'];
const cashRows = cash => (cash?.rows || []).map(x => [x.week, x.end, x.invoiceIn, x.invoiceOut, x.plannedIn, x.plannedOut, x.balance]);
const planRows = plan => (plan.rows || []).map(x => [x.year, x.revenue, x.variable, x.fixed, x.ebitda, x.ebit, x.tax, x.result, x.workingCapital, x.capex, x.fcff, money(x.interest + x.principal), x.distribution, x.cash, x.debt]);
const loanRows = loan => (loan?.rows || []).map(x => [x.month, x.installment, x.interest, x.principal, x.balance]);
const balanceRows = plan => plan.rows.filter(x => x.balance).map(x => [x.year, x.balance.assets, x.balance.liabilities, x.balance.equity, x.balance.fixedAssets, x.balance.difference]);
const budgetRows = rows => rows.map(x => [x.month, x.revenue, x.revenueBudget, x.revenueDiff, x.costs, x.costBudget, x.costDiff, x.ebitda, x.budgetEbitda]);
const currencyRows = (rows, first = 1) => rows.map(row => row.map((cell, idx) => idx >= first ? euro(cell) : cell));

function CashView({ report, cash, draft, change, addCashAction }) {
  const [visible, setVisible] = useState(20);
  const [allInvoices, showAllInvoices] = useState(false);
  const [form, setForm] = useState({ date: '', direction: 'payable', amount: '', label: '' });
  if (!cash) return <p className="mr-empty">Actualiza la lectura de tesorería para obtener la fecha de previsión.</p>;
  const unscheduled = new Set(cash.unscheduled.map(x => x.key));
  const review = (report.workingCapital?.rows || []).filter(x => allInvoices || unscheduled.has(`${x.direction}:${x.id}`) || draft.overrides[`${x.direction}:${x.id}`]);
  const assign = (id, value) => {
    const overrides = { ...draft.overrides };
    if (value) overrides[id] = value;
    else delete overrides[id];
    change('overrides', overrides);
  };
  function add(event) {
    event.preventDefault();
    if (!(numberOrNull(form.amount) > 0) || form.date <= cash.asOf || draft.events.length >= 100) return;
    change('events', [...draft.events, { ...form, id: crypto.randomUUID() }]);
    setForm({ date: '', direction: 'payable', amount: '', label: '' });
  }
  return <>
    <Metrics values={[["Saldo inicial", euro(cash.opening), draft.opening !== '' ? 'Supuesto informado' : `Banco observado · ${date(cash.asOf)}`], ['Saldo mínimo previsto', euro(cash.lowest)], ['Primer día bajo el mínimo', date(cash.firstShortfall)], ['Necesidad de caja', euro(cash.financingGap)]]} />
    <Card title="Previsión de tesorería a 13 semanas">
      <div className={formGrid}><Field label="Saldo inicial alternativo (€)" value={draft.opening} onChange={v => change('opening', v)} /><Field label="Reserva mínima de caja (€)" value={draft.minimum} onChange={v => change('minimum', v)} /></div>
      <p className="mr-small-note">El saldo inicial corresponde al cierre del {date(cash.asOf)}. La previsión usa los vencimientos posteriores y los movimientos que añadas aquí. Registra nóminas, impuestos, cuotas, inversiones y aportaciones que falten sin repetir facturas.</p>
      {cash.opening === null && <p className="mr-warning">Falta saldo bancario verificado. Puedes introducir un saldo inicial para simular la caja.</p>}
      {cash.financingGap > 0 && <div className="my-3 flex flex-wrap items-center gap-2"><p className="text-sm">Revisa las partidas previstas antes del {date(cash.firstShortfall)}. Faltan {euro(cash.financingGap)} para mantener la reserva mínima.</p><Button size="sm" variant="outline" onClick={addCashAction}>Añadir al plan de acciones</Button></div>}
      {cash.opening !== null && <div className="my-4 h-56 min-w-0" aria-label="Evolución prevista del saldo de caja">
        <ResponsiveContainer width="100%" height="100%"><LineChart data={cash.rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="week" tickFormatter={week => `S${week}`} /><YAxis width={72} tickFormatter={n => fmt.format(n)} /><Tooltip labelFormatter={week => `Semana ${week}`} formatter={n => euro(n)} /><ReferenceLine y={numberOrNull(draft.minimum) ?? 0} stroke="#64748b" strokeDasharray="4 4" /><Line dataKey="balance" name="Caja prevista" stroke="#b71f35" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer>
      </div>}
      <Table headers={cashHeaders} rows={cashRows(cash).map(row => [row[0], date(row[1]), ...row.slice(2).map(euro)])} />
      <p className="mr-small-note">Fuera de las 13 semanas · {cash.beyondHorizon} vencimientos o movimientos. Partidas añadidas con fecha o importe incompletos · {cash.invalidEvents}.</p>
    </Card>
    <div className="mr-grid">
      <Card title="Calendario de cobros y pagos">
        <p className="mr-small-note">Pendiente de planificar · {euro(cash.unplannedReceivable)} por cobrar y {euro(cash.unplannedPayable)} por pagar. Informa una fecha futura para incluir cada partida.</p>
        <label className="my-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={allInvoices} onChange={e => { showAllInvoices(e.target.checked); setVisible(20); }} />Ver también vencimientos planificados</label>
        <Table headers={['Documento', 'Importe', 'Vencimiento', 'Fecha prevista']} rows={review.slice(0, visible).map(x => {
          const key = `${x.direction}:${x.id}`;
          return [`${x.direction === 'receivable' ? 'Cobro' : 'Pago'} · ${x.number || x.party || 'Factura'}`, euro(x.pending), date(x.due), <Field label={`Fecha prevista ${x.number || x.party || x.id}`} type="date" value={draft.overrides[key]} onChange={v => assign(key, v)} />];
        })} />
        {review.length > visible && <Button variant="outline" size="sm" onClick={() => setVisible(visible + 20)}>Ver más partidas</Button>}
      </Card>
      <Card title="Otros cobros y pagos previstos">
        <form className="grid grid-cols-2 gap-3" onSubmit={add}>
          <Field label="Concepto" type="text" value={form.label} onChange={label => setForm({ ...form, label })} />
          <Field label="Fecha" type="date" value={form.date} onChange={value => setForm({ ...form, date: value })} />
          <Field label="Importe (€)" value={form.amount} onChange={amount => setForm({ ...form, amount })} />
          <label className="text-xs text-muted-foreground">Tipo<select className={input} value={form.direction} onChange={e => setForm({ ...form, direction: e.target.value })}><option value="payable">Pago</option><option value="receivable">Cobro</option></select></label>
          <Button size="sm" type="submit" disabled={!(numberOrNull(form.amount) > 0) || form.date <= cash.asOf || draft.events.length >= 100}>Añadir movimiento</Button>
        </form>
        {draft.events.length > 0 && <Table headers={['Fecha', 'Concepto', 'Importe', 'Acción']} rows={draft.events.map(x => [date(x.date), x.label || (x.direction === 'receivable' ? 'Cobro' : 'Pago'), euro(Number(x.amount) * (x.direction === 'payable' ? -1 : 1)), <Button size="sm" variant="ghost" onClick={() => change('events', draft.events.filter(y => y.id !== x.id))} aria-label={`Quitar ${x.label || 'movimiento'}`}>Quitar</Button>])} />}
      </Card>
    </div>
  </>;
}

function BudgetView({ report, draft, change, budget, baseline }) {
  const set = (month, key, value) => change('budgets', { ...draft.budgets, [month]: { ...draft.budgets[month], [key]: value } });
  const editable = (row, key, label) => <Field label={`${label} · ${row.month}`} value={draft.budgets[row.month]?.[key]} onChange={v => set(row.month, key, v)} />;
  const costRows = (report.pnl?.available ? report.pnl.groups : []).filter(group => ['purchases', 'stockChange', 'external', 'taxes', 'personnel', 'otherExpense', 'otherOperatingExpense'].includes(group.key));
  return <>
    <Card title="Presupuesto mensual y desviaciones">
      <p className="mr-small-note">Ámbito · {report.segment === 'all' ? 'toda la empresa' : 'línea seleccionada'}. Edita ventas y coste operativo neto previsto. Se compara con meses ya transcurridos que tienen asientos válidos. El coste neto se aproxima como ventas menos EBITDA.</p>
      <Table headers={budgetHeaders} rows={budget.map(x => [x.month, euro(x.revenue), editable(x, 'revenue', 'Ventas previstas'), euro(x.revenueDiff), euro(x.costs), editable(x, 'costs', 'Coste previsto'), euro(x.costDiff), euro(x.ebitda), euro(x.budgetEbitda)])} />
      <p className="mr-small-note">Desviación de ventas positiva significa ingresos sobre presupuesto. Ahorro positivo significa un coste por debajo del previsto.</p>
    </Card>
    <div className="mr-grid">
      <Card title="Costes del período"><Table headers={['Partida', 'Actual', 'Mismo período anterior', 'Variación de coste']} rows={costRows.map(group => {
        const previous = report.pnl.previous?.available ? report.pnl.previous.groups.find(g => g.key === group.key)?.amount : null;
        return [group.label, euro(group.amount), euro(previous), euro(previous == null ? null : group.amount - previous)];
      })} /></Card>
      <Card title="Punto de partida para planificar"><p>{baseline.count ? `${baseline.count} mes(es) transcurridos con asientos · ${baseline.firstMonth} a ${baseline.lastMonth}.` : 'Sin meses transcurridos con asientos en la selección.'}</p><p className="mr-small-note">Ventas medias mensuales · {euro(baseline.revenue)}. Coste operativo neto medio · {euro(baseline.costs)}.</p></Card>
    </div>
  </>;
}

function PlanView({ report, draft, set, change, projections, baseline, scenario, setScenario }) {
  const selected = projections[scenario], yearOne = selected.rows[0];
  return <>
    <Card title="Plan financiero de uno a cinco años">
      <p className="mr-small-note">Introduce supuestos para toda la empresa. Se repiten los importes anuales de inversión y financiación que indiques. El circulante aproxima saldos de clientes y proveedores con ventas, compras variables y plazos.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={baseline.revenue === null || baseline.revenue < 0} onClick={() => set('plan', 'revenue', String(money(baseline.revenue * 12)))}>Usar media de ventas × 12</Button>
        <Button size="sm" variant="outline" disabled={!report.bank?.known} onClick={() => set('plan', 'openingCash', String(report.bank.cash))}>Usar saldo bancario</Button>
        <Button size="sm" variant="outline" disabled={!report.balance?.available || !report.balance.hasOpening} onClick={() => set('plan', 'openingDebt', String(report.workingCapital.financialDebt))}>Usar deuda del balance seleccionado</Button>
      </div>
      <Fields fields={planFields} values={draft.plan} onChange={(key, value) => set('plan', key, value)} />
      <p className="mr-small-note">Los ceros iniciales son supuestos que puedes ajustar. La fecha del saldo del balance puede diferir del saldo bancario observado.</p>
      {yearOne && <Button variant="outline" size="sm" onClick={() => change('capacity', { ...draft.capacity, cashAvailable: String(yearOne.cashBeforeDebtService) })}>Llevar caja antes de deuda a financiación</Button>}
      {(selected.missing.length > 0 || selected.invalid) && <p className="mr-warning">{selected.invalid ? 'Revisa los importes, porcentajes y plazos del escenario.' : `Completa los supuestos pendientes: ${selected.missing.map(key => planFields[key]).join(', ')}.`}</p>}
    </Card>
    <Card title="Comparación de escenarios">
      <Table headers={['Escenario', 'Ventas año 1', 'Margen EBITDA', 'Punto de equilibrio', 'Caja último año', 'Flujo libre año 1']} rows={plans.filter(([key]) => projections[key].rows.length).map(([key, label]) => {
        const annual = projections[key].rows;
        return [label, euro(annual[0].revenue), annual[0].marginPct == null ? '—' : `${fmt.format(annual[0].marginPct)} %`, euro(annual[0].breakEven), euro(annual.at(-1).cash), euro(annual[0].fcff)];
      })} />
      <p className="mr-small-note">Prudente · ventas −10 %, coste variable +3 puntos y cobro +15 días. Expansión · ventas +10 %, coste variable −3 puntos y cobro −5 días.</p>
      <label className="mt-3 block max-w-xs text-xs text-muted-foreground">Detalle del escenario<select className={input} value={scenario} onChange={e => setScenario(e.target.value)}>{plans.map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      <Table headers={planHeaders} rows={currencyRows(planRows(selected))} />
    </Card>
    <Card title="Balance proyectado del escenario">
      <p className="mr-small-note">Introduce los saldos iniciales en una misma fecha. El saldo de clientes menos proveedores debe coincidir con el circulante operativo inicial. Otros activos y pasivos se mantienen constantes. Una caja negativa se muestra como necesidad de financiación.</p>
      <Fields fields={balanceFields} values={draft.plan} onChange={(key, value) => set('plan', key, value)} />
      {!selected.balanceReady && <p className="mr-small-note">{selected.openingDifference == null ? 'Completa el balance de partida para proyectarlo.' : `Verifica la ecuación de apertura y el circulante. Diferencia de apertura: ${euro(selected.openingDifference)}.`}</p>}
      {selected.rows.some(x => x.balance?.fixedAssets < 0) && <p className="mr-warning">La amortización supera el inmovilizado previsto. Revisa inversión y amortización.</p>}
      {selected.balanceReady && <Table headers={balanceHeaders} rows={currencyRows(balanceRows(selected))} />}
    </Card>
  </>;
}

function FinanceView({ draft, set, loans, capacity }) {
  const [schedule, showSchedule] = useState('a');
  const [page, setPage] = useState(0);
  const rows = loanRows(loans[schedule]);
  const safePage = Math.min(page, Math.max(0, Math.ceil(rows.length / 12) - 1));
  const cash = numberOrNull(draft.capacity.cashAvailable), service = numberOrNull(draft.capacity.existingService);
  return <>
    <div className="mr-grid">{['a', 'b'].map(key => <Card title={`Oferta ${key.toUpperCase()}`} key={key}><Fields fields={loanFields} values={draft[key]} onChange={(field, value) => set(key, field, value)} /></Card>)}</div>
    <Card title="Coste y calendario de financiación">
      <Table headers={['Oferta', 'Cuota inicial', 'Intereses', 'Comisiones', 'Coste total', 'Neto recibido', 'Cobertura año 1']} rows={['a', 'b'].filter(key => loans[key]).map(key => {
        const x = loans[key];
        const coverage = cash !== null && service !== null && service >= 0 && service + x.annualService > 0 ? `${fmt.format(cash / (service + x.annualService))} ×` : '—';
        return [key.toUpperCase(), euro(x.installment), euro(x.interest), euro(x.fees), euro(x.totalCost), euro(x.netProceeds), coverage];
      })} />
      <p className="mr-small-note">Cuota mensual a tipo fijo, con intereses sobre saldo vivo y comisión al inicio. Compara ofertas por un mismo capital y plazo. Para refinanciar, incluye la comisión de cancelación en los costes de entrada.</p>
      <label className="mt-3 block max-w-xs text-xs text-muted-foreground">Calendario de amortización<select className={input} value={schedule} onChange={e => { showSchedule(e.target.value); setPage(0); }}><option value="a">Oferta A</option><option value="b">Oferta B</option></select></label>
      <Table headers={loanHeaders} rows={currencyRows(rows.slice(safePage * 12, (safePage + 1) * 12))} />
      {rows.length > 12 && <div className="mr-pagination"><Button variant="outline" size="sm" disabled={!safePage} onClick={() => setPage(safePage - 1)}>Anterior</Button><span>{safePage + 1} / {Math.ceil(rows.length / 12)}</span><Button variant="outline" size="sm" disabled={(safePage + 1) * 12 >= rows.length} onClick={() => setPage(safePage + 1)}>Siguiente</Button></div>}
    </Card>
    <Card title="Capacidad de endeudamiento"><Fields fields={capacityFields} values={draft.capacity} onChange={(key, value) => set('capacity', key, value)} /><p className="mr-small-note">La caja disponible se divide por la cobertura objetivo y se descuentan las cuotas existentes. La estimación supone una capacidad anual constante durante el plazo.</p>
      <Metrics values={[["Margen anual de cuota", euro(capacity?.annualRoom)], ['Cuota mensual estimada', euro(capacity?.monthlyRoom)], ['Capital estimado', euro(capacity?.principal)]]} /></Card>
  </>;
}

function ValuationView({ report, draft, set, dcf, relative, project, sensitivity, projections }) {
  const v = draft.valuation;
  const brief = value => value ? value.map(euro).join(' a ') : '—';
  return <>
    <Card title="Valoración por flujos descontados">
      <p className="mr-small-note">Usa los flujos libres del escenario base antes de intereses, deuda y dividendos. La tasa debe superar el crecimiento a perpetuidad. Revisa el peso del valor terminal y contrasta los supuestos antes de usarlo con socios o inversores.</p>
      <Fields fields={{ rate: 'Tasa de descuento WACC (%)', growth: 'Crecimiento terminal (%)', netDebt: 'Deuda neta a la fecha de valoración (€)' }} values={v} onChange={(key, value) => set('valuation', key, value)} />
      <Button className="mt-3" size="sm" variant="outline" disabled={!report.balance?.available || !report.balance.hasOpening} onClick={() => set('valuation', 'netDebt', String(report.workingCapital.netFinancialDebt))}>Usar deuda neta del balance seleccionado</Button>
      <Metrics values={[["Valor empresa", euro(dcf?.enterprise)], ['Valor de los socios', euro(dcf?.equity)], ['Valor terminal actualizado', euro(dcf?.terminalPresent)]]} />
      <Table headers={['Tasa', 'Crecimiento', 'Valor empresa']} rows={sensitivity.map(x => [`${fmt.format(x.rate)} %`, `${fmt.format(x.growth)} %`, euro(x.value)])} />
    </Card>
    <Card title="Múltiplos, patrimonio y participaciones">
      <p className="mr-small-note">Introduce un EBITDA anual normalizado y un rango de múltiplos sustentado en comparables. Los ajustes patrimoniales y el porcentaje de participación se indican por separado.</p>
      <Fields fields={{ ebitda: 'EBITDA anual normalizado (€)', low: 'Múltiplo inferior', high: 'Múltiplo superior', equity: 'Patrimonio neto de partida (€)', adjustment: 'Ajuste patrimonial neto (€)', stake: 'Participación (%)' }} values={v} onChange={(key, value) => set('valuation', key, value)} />
      <div className="mt-3 flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={!projections.base.rows.length} onClick={() => set('valuation', 'ebitda', String(projections.base.rows[0].ebitda))}>Usar EBITDA proyectado del año 1</Button><Button variant="outline" size="sm" disabled={!report.balance?.available || !report.balance.hasOpening} onClick={() => set('valuation', 'equity', String(report.balance.totalEquity))}>Usar patrimonio del balance seleccionado</Button></div>
      <Metrics values={[["Valor por múltiplos", brief(relative.enterprise)], ['Valor de los socios', brief(relative.equity)], ['Patrimonio ajustado', euro(relative.patrimonial)], ['Participación a prorrata', brief(relative.stake), 'Sin prima de control o descuento específico']]} />
    </Card>
    <Card title="Viabilidad de proyectos e inversiones">
      <Fields fields={{ investment: 'Inversión inicial (€)', rate: 'Tasa de descuento (%)', year1: 'Flujo neto año 1 (€)', year2: 'Flujo neto año 2 (€)', year3: 'Flujo neto año 3 (€)', year4: 'Flujo neto año 4 (€)', year5: 'Flujo neto año 5 (€)' }} values={draft.project} onChange={(key, value) => set('project', key, value)} />
      <Metrics values={[["VAN base", euro(project?.npv)], ['Recuperación simple', project?.payback == null ? '—' : `${fmt.format(project.payback)} años`], ['VAN con cobros −20 %', euro(project?.cautious)], ['VAN con cobros +20 %', euro(project?.upside)]]} />
      <p className="mr-small-note">Completa los años consecutivos del proyecto. La sensibilidad modifica los flujos positivos, manteniendo los desembolsos negativos.</p>
    </Card>
  </>;
}

function restoreDraft(raw, companyId) {
  if (raw?.format !== 'taxea-cfo-v1' || raw.companyId !== companyId || !raw.draft) throw Error('Selecciona un archivo de planificación de esta empresa.');
  const initial = newDraft(), source = raw.draft;
  const str = (v, max = 60) => (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, max) : '';
  const numbers = (defaults, rawValues) => Object.fromEntries(Object.keys(defaults).map(key => [key, str(rawValues?.[key] ?? defaults[key])]));
  const list = (v, max) => Array.isArray(v) ? v.slice(0, max).filter(x => x && typeof x === 'object') : [];
  return { ...initial, opening: str(source.opening), minimum: str(source.minimum ?? '0'), notes: str(source.notes, 1600),
    ...Object.fromEntries(['plan', 'a', 'b', 'capacity', 'valuation', 'project'].map(key => [key, numbers(initial[key], source[key])])),
    overrides: Object.fromEntries(Object.entries(source.overrides || {}).slice(0, 1000).filter(([key]) => /^(receivable|payable):[a-zA-Z0-9_-]+$/.test(key)).map(([k, v]) => [k, str(v, 10)])),
    budgets: Object.fromEntries(Object.entries(source.budgets || {}).slice(0, 120).filter(([k]) => /^(?:all|(?:centro|proyecto|departamento):[^|]+|unassigned)\|\d{4}-\d{2}$/.test(k)).map(([k, v]) => [k, numbers({ revenue: '', costs: '' }, v)])),
    events: list(source.events, 100).map(row => ({ id: crypto.randomUUID(), direction: row.direction === 'receivable' ? 'receivable' : 'payable', date: str(row.date, 10), amount: str(row.amount), label: str(row.label, 100) })),
    actions: list(source.actions, 200).filter(row => str(row.title).trim()).map(row => ({ id: crypto.randomUUID(), title: str(row.title, 180), owner: str(row.owner, 80), dueDate: str(row.dueDate, 10), status: Object.hasOwn(statusNames, row.status) ? row.status : 'pending' })),
  };
}

export default function CfoWorkspace({ report, sourceReady = true }) {
  const [view, setView] = useState('manage');
  const [scenario, setScenario] = useState('base');
  const [draft, setDraft] = useState(newDraft);
  const [audience, setAudience] = useState('management');
  const [download, setDownload] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const scope = useRef('');
  const exportState = useRef(null);
  scope.current = `${report.companyId}:${report.generatedAt}:${report.segment}`;
  const currentExport = useMemo(() => ({ scope: scope.current, draft, audience, sourceReady }), [report.companyId, report.generatedAt, report.segment, draft, audience, sourceReady]);
  exportState.current = currentExport;
  useEffect(() => () => { scope.current = ''; }, []);
  useEffect(() => { if (download?.url) return () => URL.revokeObjectURL(download.url); }, [download?.url]);
  useEffect(() => { setDownload(null); }, [currentExport]);
  const change = (key, value) => setDraft(current => ({ ...current, [key]: value }));
  const set = (group, key, value) => setDraft(current => ({ ...current, [group]: { ...current[group], [key]: value } }));
  const budgets = useMemo(() => Object.fromEntries(Object.entries(draft.budgets).filter(([k]) => k.startsWith(`${report.segment}|`)).map(([k, v]) => [k.split('|').at(-1), v])), [draft.budgets, report.segment]);
  const budget = useMemo(() => budgetComparison(report, budgets), [report, budgets]);
  const baseline = useMemo(() => planningBaseline(report), [report]);
  const cash = useMemo(() => cashForecast({ asOf: report.workingCapital?.asOf, opening: draft.opening !== '' ? draft.opening : report.bank?.known && report.bank.asOf === report.workingCapital?.asOf ? report.bank.cash : null,
    minimum: numberOrNull(draft.minimum), invoices: report.workingCapital?.rows, events: draft.events, overrides: draft.overrides }), [draft.events, draft.minimum, draft.opening, draft.overrides, report.bank, report.workingCapital]);
  const projections = useMemo(() => Object.fromEntries(plans.map(([key]) => [key, financialPlan(draft.plan, key)])), [draft.plan]);
  const loans = useMemo(() => ({ a: loanSchedule(draft.a), b: loanSchedule(draft.b) }), [draft.a, draft.b]);
  const capacity = debtCapacity(draft.capacity);
  const flows = projections.base.rows.map(x => x.fcff);
  const dcf = discountedValue({ ...draft.valuation, flows });
  const relative = relativeValue(draft.valuation);
  const sensitivity = dcf ? [-2, 0, 2].flatMap(a => [-1, 0, 1].map(b => {
    const rate = Number(draft.valuation.rate) + a, growth = Number(draft.valuation.growth) + b;
    return { rate, growth, value: discountedValue({ flows, rate, growth })?.enterprise ?? null };
  })) : [];
  const projectFlows = [1, 2, 3, 4, 5].map(i => draft.project[`year${i}`]);
  const lastFlow = projectFlows.findLastIndex(x => x !== '');
  const project = projectReturn({ ...draft.project, flows: projectFlows.slice(0, lastFlow + 1) });
  function addCashAction() {
    const title = `Revisar necesidad de caja de ${euro(cash.financingGap)} y confirmar cobros, pagos o financiación`;
    setDraft(current => current.actions.some(x => x.title === title && x.dueDate === cash.firstShortfall) ? current : {
      ...current, actions: [...current.actions, { id: crypto.randomUUID(), title, owner: '', dueDate: cash.firstShortfall || '', status: 'pending' }],
    });
    setView('manage');
  }

  async function exportFile(kind) {
    if (!sourceReady && kind !== 'json') return;
    const before = scope.current;
    setBusy(true);
    setError('');
    try {
      const { exportCfo, saveCfoDraft } = await import('./cfoExport.mjs');
      const file = kind === 'json' ? saveCfoDraft(report, draft) : await exportCfo(kind, report, {
        audience: audiences.find(([key]) => key === audience)[1], draft, planFields: { ...planFields, ...balanceFields }, cash, capacity, loans, dcf, relative, project, sensitivity,
        tables: [ ['Caja 13 semanas', cashHeaders, cashRows(cash)], ['Desviaciones', budgetHeaders, budgetRows(budget)],
          ...plans.map(([key, label]) => [`Escenario ${label}`, planHeaders, planRows(projections[key])]),
          ...plans.map(([key, label]) => [`Balance ${label}`, balanceHeaders, balanceRows(projections[key])]), ['Oferta A', loanHeaders, loanRows(loans.a)], ['Oferta B', loanHeaders, loanRows(loans.b)] ],
      });
      if (scope.current !== before || exportState.current !== currentExport) { URL.revokeObjectURL(file.url); return; }
      setDownload(file);
    } catch { if (scope.current === before) setError('No se pudo preparar la descarga. Vuelve a intentarlo.'); }
    finally { setBusy(false); }
  }

  async function openDraft(event) {
    const file = event.target.files?.[0];
    const scoped = scope.current;
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      if (file.size > 500_000) throw Error('El archivo de planificación supera el límite permitido.');
      const restored = restoreDraft(JSON.parse(await file.text()), report.companyId);
      if (scope.current === scoped) setDraft(restored);
    } catch (issue) { if (scope.current === scoped) setError(issue instanceof SyntaxError ? 'El archivo no contiene un plan válido de Taxea.' : issue.message); }
  }

  return <section aria-label="Dirección financiera" className="min-w-0 space-y-3">
    <div className="mr-section-head"><div><h3>Dirección financiera</h3><p>Diagnóstico, planificación y seguimiento para {report.companyName}.</p></div></div>
    <nav className="mr-tabs" aria-label="Áreas de dirección financiera">{subviews.map(([key, label]) => <button key={key} type="button" className={view === key ? 'active' : ''} aria-current={view === key ? 'page' : undefined} onClick={() => setView(key)}>{label}</button>)}</nav>
    <div hidden={view !== 'manage'}><CfoManagement report={report} actions={draft.actions} onActionsChange={value => change('actions', value)} /></div>
    {view === 'cash' && <CashView report={report} cash={cash} draft={draft} change={change} addCashAction={addCashAction} />}
    {view === 'budget' && <BudgetView report={report} budget={budget} baseline={baseline} draft={{ ...draft, budgets }} change={(key, value) => key === 'budgets' ? change(key, { ...draft.budgets, ...Object.fromEntries(Object.entries(value).map(([month, row]) => [`${report.segment}|${month}`, row])) }) : change(key, value)} />}
    {view === 'plan' && <PlanView report={report} draft={draft} set={set} change={change} projections={projections} baseline={baseline} scenario={scenario} setScenario={setScenario} />}
    {view === 'debt' && <FinanceView draft={draft} set={set} loans={loans} capacity={capacity} />}
    {view === 'value' && <ValuationView report={report} draft={draft} set={set} projections={projections} dcf={dcf} relative={relative} project={project} sensitivity={sensitivity} />}
    {view === 'export' && <Card title="Dossier de dirección financiera">
      <label className="block max-w-xs text-xs text-muted-foreground">Destinatario<select className={input} value={audience} onChange={e => setAudience(e.target.value)}>{audiences.map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      <label className="mt-3 block text-xs text-muted-foreground">Contexto y decisiones para el dossier<textarea className="mt-1 min-h-24 w-full rounded-md border border-border bg-background p-2 text-sm text-foreground" maxLength={1600} value={draft.notes} onChange={e => change('notes', e.target.value)} /></label>
      <p className="mr-small-note">Los supuestos y acciones se conservan en esta sesión. Descarga el plan para retomarlo otro día. Revisa las cifras y los requisitos del destinatario antes de compartir el dossier.</p>
      <div className="my-3 flex flex-wrap gap-2"><Button size="sm" disabled={busy || !sourceReady} onClick={() => exportFile('pdf')}>Preparar PDF</Button><Button size="sm" variant="outline" disabled={busy || !sourceReady} onClick={() => exportFile('xlsx')}>Preparar Excel</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => exportFile('json')}>Preparar archivo del plan</Button></div>
      {download && <p role="status" className="mr-context"><a href={download.url} download={download.name} className="font-medium underline">Descargar {download.name}</a></p>}
      <label className="mt-3 block text-xs text-muted-foreground">Abrir un plan de esta empresa<input className="mt-2 block max-w-full" type="file" accept=".json,application/json" onChange={openDraft} /></label>
      {error && <p className="mr-warning" role="alert">{error}</p>}
    </Card>}
  </section>;
}
