import { useRef, useState } from 'react';

const euroFormat = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const numberFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 2 });
const formatEuro = value => Number.isFinite(value) ? euroFormat.format(value) : 'Sin dato';
const formatPercent = value => Number.isFinite(value) ? percentFormat.format(value / 100) : 'Sin dato';
const formatRatio = value => Number.isFinite(value) ? `${numberFormat.format(value)}×` : 'Sin dato';
const shortDate = value => value ? value.slice(0, 10).split('-').reverse().join('/') : 'Sin fecha';

const defaultMetrics = ['revenue', 'margin', 'cash', 'overdue'];
const reviewSteps = [
  ['close', 'Revisar el cierre contable y los movimientos sin conciliar'],
  ['performance', 'Explicar los cambios de ventas, costes y margen'],
  ['cash', 'Confirmar los próximos cobros, pagos e impuestos'],
  ['decisions', 'Acordar decisiones, responsables y fechas con dirección'],
];
const statuses = [['pending', 'Pendiente'], ['in-progress', 'En curso'], ['done', 'Cerrada']];
const inputClass = 'mt-1 h-9 min-w-0 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground';
const buttonClass = 'rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted';

function overdueReceivables(report) {
  const rows = report.workingCapital?.rows;
  return Array.isArray(rows) ? rows.reduce((total, row) => (
    row.direction === 'receivable' && row.days > 0 && Number.isFinite(row.pending) ? total + row.pending : total
  ), 0) : null;
}

function metricOptions(report) {
  const pnl = report.pnl?.available ? report.pnl : null;
  const balance = report.balance?.available ? report.workingCapital : null;
  const bank = report.bank?.known ? report.bank : null;
  const companyScope = report.segment && report.segment !== 'all' ? 'Segmento seleccionado' : 'Empresa';
  return [
    { key: 'revenue', label: 'Cifra de negocios', value: formatEuro(pnl?.revenue), note: `PyG · ${companyScope}` },
    { key: 'margin', label: 'Margen EBITDA', value: formatPercent(pnl?.ebitdaMargin), note: `PyG · ${companyScope}` },
    { key: 'cash', label: 'Saldo bancario observado', value: formatEuro(bank?.cash), note: bank?.asOf ? `Empresa · ${shortDate(bank.asOf)}` : 'Saldo bancario verificado pendiente' },
    { key: 'overdue', label: 'Cobros vencidos', value: formatEuro(overdueReceivables(report)), note: `Cartera de empresa · ${shortDate(report.workingCapital?.asOf)}` },
    { key: 'result', label: 'Resultado neto', value: formatEuro(pnl?.netResult), note: `PyG · ${companyScope}` },
    { key: 'currentRatio', label: 'Ratio corriente', value: formatRatio(balance?.currentRatio), note: `Balance de empresa · ${shortDate(report.balance?.asOf)}` },
    { key: 'financialDebt', label: 'Deuda financiera registrada', value: formatEuro(balance?.financialDebt), note: `Balance de empresa · ${shortDate(report.balance?.asOf)}` },
    { key: 'concentration', label: 'Peso del primer cliente', value: formatPercent(report.customers?.topShare), note: 'Bases documentales de empresa' },
  ];
}

function managementSignals(report) {
  const signals = [];
  const add = (id, title, source, action) => signals.push({ id, title, source, action });
  const pnl = report.pnl;
  const overdue = overdueReceivables(report);
  if (!report.bank?.known) add('bank', 'Saldo pendiente de verificar', 'Banco conectado · saldo disponible no confirmado', 'Verificar el saldo inicial antes de confirmar la previsión de tesorería.');
  if (overdue > 0) add('overdue', 'Cobros vencidos', `Cartera a ${shortDate(report.workingCapital?.asOf)} · ${formatEuro(overdue)}`, 'Acordar fechas de cobro y priorizar el seguimiento de las facturas vencidas.');
  const pending = report.quality?.pending || 0;
  const excluded = report.quality?.excluded || 0;
  if (pending || excluded) add('closing', 'Partidas pendientes de cierre', `Contabilidad · ${pending} pendientes y ${excluded} excluidos`, 'Revisar las incidencias antes de cerrar las cifras del período.');
  const ratio = report.workingCapital?.currentRatio;
  if (report.balance?.available && report.balance?.hasOpening && Number.isFinite(ratio) && ratio < 1) {
    add('liquidity', 'Pasivo corriente superior al activo corriente', `Balance a ${shortDate(report.balance.asOf)} · ${formatRatio(ratio)}`, 'Comparar los vencimientos con el plan de caja y revisar el calendario de pagos.');
  }
  if (pnl?.available && pnl.previous?.available && Number.isFinite(pnl.ebitdaMargin) && Number.isFinite(pnl.previous.ebitdaMargin) && pnl.ebitdaMargin < pnl.previous.ebitdaMargin) {
    const fall = numberFormat.format(pnl.previous.ebitdaMargin - pnl.ebitdaMargin);
    add('margin', 'Caída del margen EBITDA', `PyG · ${fall} puntos porcentuales frente al mismo período anterior`, 'Comprobar el peso de precios, ventas y costes en el cambio de margen.');
  }
  if (pnl?.available && pnl.ebitda < 0) add('profitability', 'EBITDA negativo en el período', `PyG · ${formatEuro(pnl.ebitda)}`, 'Revisar los costes de mayor impacto y las actividades con pérdidas.');
  if (!pnl?.available) add('pnl', 'Resultado contable pendiente', 'PyG · sin asientos válidos en el período', 'Completar la revisión contable para valorar la rentabilidad del período.');
  return signals;
}

function CfoKpis({ report }) {
  const [selected, setSelected] = useState(defaultMetrics);
  const metrics = metricOptions(report);
  function toggle(key) {
    setSelected(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);
  }
  return <>
    <details className="mr-card">
      <summary className="cursor-pointer text-sm font-medium">Personalizar indicadores</summary>
      <fieldset className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="sr-only">Indicadores de dirección visibles</legend>
        {metrics.map(metric => <label key={metric.key} className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={selected.includes(metric.key)} onChange={() => toggle(metric.key)} />
          {metric.label}
        </label>)}
      </fieldset>
    </details>
    {selected.length > 0 && <div className="mr-kpis">
      {metrics.filter(metric => selected.includes(metric.key)).map(metric => <div key={metric.key} className="mr-metric">
        <span className="mr-metric-label">{metric.label}</span>
        <strong className="!whitespace-normal break-words">{metric.value}</strong>
        <div className="mr-metric-bottom">{metric.note}</div>
      </div>)}
    </div>}
  </>;
}

function CfoReview({ month }) {
  const [reviewed, setReviewed] = useState({});
  const completed = reviewed[month] || [];
  const switchStep = step => setReviewed(current => {
    const previous = current[month] || [];
    return { ...current, [month]: previous.includes(step) ? previous.filter(id => id !== step) : [...previous, step] };
  });
  return <article className="mr-card">
    <header className="mr-card-head"><h3>Revisión mensual con dirección</h3></header>
    <p className="text-xs text-muted-foreground">Mes de cierre {month} · {completed.length} de {reviewSteps.length} revisiones marcadas</p>
    <fieldset className="mt-3">
      <legend className="sr-only">Revisión mensual</legend>
      {reviewSteps.map(([id, label]) => <label key={id} className="flex items-start gap-2 border-b border-border py-3 text-xs last:border-0">
        <input type="checkbox" className="mt-0.5" checked={completed.includes(id)} onChange={() => switchStep(id)} />
        {label}
      </label>)}
    </fieldset>
  </article>;
}

function ActionForm({ draft, setDraft, add, titleRef }) {
  return <form className="mb-4 grid min-w-0 gap-3 sm:grid-cols-2" onSubmit={add}>
    <label className="min-w-0 text-xs sm:col-span-2">Acción
      <input ref={titleRef} className={inputClass} value={draft.title} maxLength={180} required onChange={event => setDraft({ ...draft, title: event.target.value })} />
    </label>
    <label className="min-w-0 text-xs">Responsable
      <input className={inputClass} value={draft.owner} maxLength={80} onChange={event => setDraft({ ...draft, owner: event.target.value })} />
    </label>
    <label className="min-w-0 text-xs">Fecha objetivo
      <input type="date" className={inputClass} value={draft.dueDate} onChange={event => setDraft({ ...draft, dueDate: event.target.value })} />
    </label>
    <div className="sm:col-span-2"><button className={buttonClass} type="submit">Añadir al plan</button></div>
  </form>;
}

function ActionList({ actions, update, remove }) {
  if (!actions.length) return <p className="text-xs text-muted-foreground">Las acciones acordadas aparecerán aquí.</p>;
  return <ul className="space-y-3">
    {actions.map(action => <li key={action.id} className="rounded-lg border border-border p-3">
      <p className="break-words text-sm font-medium">{action.title}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="text-xs">Responsable
          <input aria-label={`Responsable de ${action.title}`} className={inputClass} maxLength={80} value={action.owner || ''} onChange={event => update(action.id, { owner: event.target.value })} />
        </label>
        <label className="text-xs">Fecha objetivo
          <input aria-label={`Fecha objetivo de ${action.title}`} className={inputClass} type="date" value={action.dueDate || ''} onChange={event => update(action.id, { dueDate: event.target.value })} />
        </label>
        <label className="text-xs">Estado
          <select aria-label={`Estado de ${action.title}`} className={inputClass} value={action.status} onChange={event => update(action.id, { status: event.target.value })}>
            {statuses.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <div className="flex items-end"><button aria-label={`Quitar ${action.title} del plan`} className={buttonClass} type="button" onClick={() => remove(action.id)}>Quitar</button></div>
      </div>
    </li>)}
  </ul>;
}

function CfoActions({ actions, onActionsChange, draft, setDraft, titleRef }) {
  const [local, setLocal] = useState([]);
  const controlled = Array.isArray(actions) && typeof onActionsChange === 'function';
  const list = controlled ? actions : local;
  const commit = controlled ? onActionsChange : setLocal;
  function add(event) {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title) return;
    const id = globalThis.crypto.randomUUID();
    commit([...list, { id, title, owner: draft.owner.trim(), dueDate: draft.dueDate, status: 'pending' }]);
    setDraft({ title: '', owner: '', dueDate: '' });
  }
  return <article className="mr-card">
    <header className="mr-card-head"><h3>Plan de acciones</h3><span className="mr-badge">{list.filter(action => action.status !== 'done').length} abiertas</span></header>
    <ActionForm draft={draft} setDraft={setDraft} add={add} titleRef={titleRef} />
    <ActionList actions={list} update={(id, patch) => commit(list.map(action => action.id === id ? { ...action, ...patch } : action))} remove={id => commit(list.filter(action => action.id !== id))} />
    <p className="mr-small-note">Seguimiento durante la sesión.</p>
  </article>;
}

function CfoSignals({ report, prepareAction }) {
  const signals = managementSignals(report);
  return <article className="mr-card">
    <header className="mr-card-head"><h3>Qué merece atención</h3></header>
    {!signals.length && <p className="text-xs text-muted-foreground">Los indicadores revisados no han activado avisos en este corte.</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {signals.map(signal => <section key={signal.id} className="rounded-lg border border-border p-3">
        <h4 className="text-sm font-semibold">{signal.title}</h4>
        <p className="mt-1 text-xs text-muted-foreground">{signal.source}</p>
        <p className="mt-2 text-xs leading-relaxed">{signal.action}</p>
        <button type="button" className="mr-text-button" onClick={() => prepareAction(signal.action)}>Preparar acción</button>
      </section>)}
    </div>
  </article>;
}

export default function CfoManagement({ report, actions = null, onActionsChange = null }) {
  const [draft, setDraft] = useState({ title: '', owner: '', dueDate: '' });
  const titleRef = useRef(null);
  const prepareAction = title => {
    setDraft(current => ({ ...current, title }));
    titleRef.current?.focus();
  };
  if (!report) return <p className="mr-empty">Selecciona un período para consultar la dirección financiera.</p>;
  return <section aria-label="Diagnóstico y seguimiento de dirección" className="min-w-0">
    <div className="mr-section-head"><div><h3>Diagnóstico y seguimiento</h3><p>{shortDate(report.window?.start)} – {shortDate(report.window?.end)}</p></div></div>
    <CfoKpis report={report} />
    <CfoSignals report={report} prepareAction={prepareAction} />
    <div className="mr-grid">
      <CfoActions actions={actions} onActionsChange={onActionsChange} draft={draft} setDraft={setDraft} titleRef={titleRef} />
      <CfoReview month={report.window?.end?.slice(0, 7) || 'sin mes'} />
    </div>
  </section>;
}
