import { safeCell } from './multinationalReportExport.mjs';

const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const format = value => value == null ? 'Sin dato' : typeof value === 'number' ? euro.format(value) : String(value);
const slug = name => String(name || 'Empresa').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 60) || 'Empresa';
const file = (blob, name) => ({ url: URL.createObjectURL(blob), name });
const actionStates = { pending: 'Pendiente', 'in-progress': 'En curso', done: 'Cerrada' };

export function saveCfoDraft(report, draft) {
  const contents = JSON.stringify({ format: 'taxea-cfo-v1', companyId: report.companyId, draft }, null, 2);
  return file(new Blob([contents], { type: 'application/json' }), `Taxea_Plan_${slug(report.companyName)}.json`);
}

export function cfoSheets(report, data) {
  const { audience, draft, cash, planFields, capacity, loans, dcf, relative, project, sensitivity, tables } = data;
  const financial = report.pnl?.available ? report.pnl : null;
  const balance = report.balance?.available ? report.balance : null;
  return [
    ['Resumen dirección', [ ['Empresa', report.companyName], ['Destinatario', audience], ['Corte contable', `${report.window.start} / ${report.window.end}`],
      ['Ámbito de resultados', report.segment === 'all' ? 'Empresa' : report.segment], ['Fecha de lectura', report.generatedAt],
      ['Cifra de negocios', financial?.revenue], ['EBITDA', financial?.ebitda], ['Margen EBITDA (%)', financial?.ebitdaMargin], ['Resultado', financial?.netResult],
      ['Activo', balance?.totalAssets], ['Pasivo', balance?.totalLiabilities], ['Patrimonio', balance?.totalEquity],
      ['Saldo bancario observado', report.bank?.known ? report.bank.cash : null], ['Fecha banco', report.bank?.asOf],
      ['Pendiente de cobro', report.workingCapital?.receivable], ['Pendiente de pago', report.workingCapital?.payable],
      ['Asientos pendientes', report.quality?.pending], ['Asientos excluidos', report.quality?.excluded], ['Cobertura balance', balance?.openingNotice || (balance?.hasOpening ? 'Apertura registrada' : 'Pendiente de confirmar')],
      ['Contexto y decisiones', draft.notes], ['Alcance', 'Importes en EUR. Las proyecciones y valoraciones dependen de los supuestos adjuntos.'] ]],
    ['Supuestos de proyección', [['Supuesto', 'Valor'], ...Object.entries(planFields).map(([key, label]) => [label, draft.plan[key]]),
      ['Escenario prudente', 'Ventas −10 %, coste variable +3 puntos, plazo de cobro +15 días'],
      ['Escenario expansión', 'Ventas +10 %, coste variable −3 puntos, plazo de cobro −5 días']]],
    ['Resumen de caja', [['Indicador', 'Dato'], ['Fecha inicial', cash?.asOf], ['Fuente saldo inicial', draft.opening !== '' ? 'Supuesto informado' : 'Banco observado si disponible'],
      ['Saldo inicial', cash?.opening], ['Reserva mínima', draft.minimum], ['Saldo mínimo', cash?.lowest], ['Primera fecha bajo mínimo', cash?.firstShortfall], ['Necesidad de caja', cash?.financingGap],
      ['Pendiente de planificar a cobrar', cash?.unplannedReceivable], ['Pendiente de planificar a pagar', cash?.unplannedPayable], ['Fuera del horizonte', cash?.beyondHorizon], ['Otros movimientos no admitidos', cash?.invalidEvents]]],
    ['Otros cobros y pagos', [['Fecha', 'Concepto', 'Dirección', 'Importe'], ...draft.events.map(row => [row.date, row.label, row.direction === 'receivable' ? 'Cobro' : 'Pago', Number(row.amount)])]],
    ['Cambios de vencimiento', [['Factura en Taxea', 'Fecha prevista'], ...Object.entries(draft.overrides)]],
    ...tables.map(([label, headers, rows]) => [label, [headers, ...rows]]),
    ['Capacidad de financiación', [['Supuesto o resultado', 'Dato'], ['Caja anual antes de deuda', draft.capacity.cashAvailable], ['Cuotas anuales existentes', draft.capacity.existingService],
      ['Cobertura mínima', draft.capacity.target], ['Interés nominal anual (%)', draft.capacity.rate], ['Plazo (meses)', draft.capacity.months], ['Margen anual de cuota', capacity?.annualRoom],
      ['Capital estimado', capacity?.principal], ['Neto recibido A', loans.a?.netProceeds], ['Coste A', loans.a?.totalCost], ['Neto recibido B', loans.b?.netProceeds], ['Coste B', loans.b?.totalCost],
      ['Capital A', draft.a.principal], ['Interés A (%)', draft.a.rate], ['Plazo A (meses)', draft.a.months], ['Comisión A', draft.a.fees],
      ['Capital B', draft.b.principal], ['Interés B (%)', draft.b.rate], ['Plazo B (meses)', draft.b.months], ['Comisión B', draft.b.fees]]],
    ['Valoración e inversión', [['Magnitud', 'Importe o supuesto'], ['WACC (%)', draft.valuation.rate], ['Crecimiento terminal (%)', draft.valuation.growth],
      ['Deuda neta informada', draft.valuation.netDebt], ['Valor empresa DCF', dcf?.enterprise], ['Valor terminal actualizado', dcf?.terminalPresent], ['Valor socios DCF', dcf?.equity],
      ['EBITDA normalizado', draft.valuation.ebitda], ['Múltiplo inferior', draft.valuation.low], ['Múltiplo superior', draft.valuation.high],
      ['Valor empresa por múltiplos inferior', relative.enterprise?.[0]], ['Valor empresa por múltiplos superior', relative.enterprise?.[1]],
      ['Valor socios por múltiplos inferior', relative.equity?.[0]], ['Valor socios por múltiplos superior', relative.equity?.[1]],
      ['Patrimonio neto de partida', draft.valuation.equity], ['Ajustes patrimoniales', draft.valuation.adjustment], ['Patrimonio ajustado', relative.patrimonial], ['Participación (%)', draft.valuation.stake],
      ['Participación a prorrata inferior', relative.stake?.[0]], ['Participación a prorrata superior', relative.stake?.[1]],
      ['Inversión inicial', draft.project.investment], ['Tasa de descuento del proyecto (%)', draft.project.rate],
      ...[1, 2, 3, 4, 5].map(i => [`Flujo neto del año ${i}`, draft.project[`year${i}`]]),
      ['VAN del proyecto', project?.npv], ['Recuperación simple (años)', project?.payback], ['VAN cobros −20 %', project?.cautious], ['VAN cobros +20 %', project?.upside],
      [], ['WACC (%)', 'Crecimiento terminal (%)', 'Valor empresa'], ...sensitivity.map(x => [x.rate, x.growth, x.value])]],
    ['Plan de acciones', [['Acción', 'Responsable', 'Fecha objetivo', 'Estado'], ...draft.actions.map(row => [row.title, row.owner, row.dueDate, actionStates[row.status] || 'Pendiente'])]],
  ];
}

async function workbook(sheets) {
  const xlsx = await import('xlsx');
  const wb = xlsx.utils.book_new();
  for (const [name, rows] of sheets) {
    const ws = xlsx.utils.aoa_to_sheet(rows.map(row => row.map(safeCell)));
    const width = Math.max(1, ...rows.map(row => row.length));
    ws['!cols'] = Array.from({ length: width }, (_, index) => ({ wch: Math.min(60, Math.max(16, ...rows.slice(0, 100).map(row => String(row[index] ?? '').length + 2))) }));
    xlsx.utils.book_append_sheet(wb, ws, name);
  }
  return new Blob([xlsx.write(wb, { type: 'array', bookType: 'xlsx', compression: true })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

async function managementPdf(report, data, sheets) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ compress: true });
  let y = 0;
  const plain = value => String(value ?? 'Sin dato').replace(/[−–—]/g, '-').replace(/\u202f/g, ' ');
  function page(title, first = false) {
    if (!first) pdf.addPage();
    pdf.setTextColor(171, 33, 54).setFont('helvetica', 'bold').setFontSize(8).text('TAXEA STRATEGIES  /  MULTINATIONAL REPORT', 16, 16);
    pdf.setTextColor(28, 37, 56).setFontSize(16).text(plain(title), 16, 27);
    pdf.setFont('helvetica', 'normal').setFontSize(9).text(`${slug(report.companyName)}  /  ${data.audience}`, 16, 34);
    pdf.setDrawColor(225, 227, 232).line(16, 39, 194, 39);
    y = 48;
  }
  function pair(label, value, section) {
    pdf.setFontSize(8.5);
    const lines = pdf.splitTextToSize(plain(value), 107);
    const keys = pdf.splitTextToSize(plain(label), 62);
    const height = 4.4 * Math.max(lines.length, keys.length) + 2;
    if (y + height > 279) page(section);
    pdf.setFont('helvetica', 'bold').text(keys, 16, y);
    pdf.setFont('helvetica', 'normal').text(lines, 83, y);
    y += height;
  }
  const accounting = sheets[0][1].slice(0, 19);
  const scenario = sheets.find(([name]) => name === 'Escenario Base');
  const actions = data.draft.actions;
  const annual = scenario?.[1].slice(1) || [];
  const finance = sheets.find(([name]) => name === 'Capacidad de financiación')[1];
  const valuation = sheets.find(([name]) => name === 'Valoración e inversión')[1];
  const financeSummary = finance.slice(1, 12).map(([key, value]) => [key, typeof value === 'number' && ['Margen anual de cuota', 'Capital estimado', 'Neto recibido A', 'Coste A', 'Neto recibido B', 'Coste B'].includes(key) ? format(value) : value]);
  const valuationSummary = valuation.slice(1, 24).map(([key, value]) => [key, typeof value === 'number' && !key.includes('%') ? format(value) : value]);
  const contents = {
    management: ['Cuenta de resultados y balance', 'Caja y escenarios', 'Plan de acciones'],
    bank: ['Cuenta de resultados y balance', 'Caja y escenarios', 'Capacidad de financiación'],
    investor: ['Cuenta de resultados y balance', 'Caja y escenarios', 'Valoración e inversión'],
    tender: ['Cuenta de resultados y balance', 'Caja y escenarios', 'Capacidad de financiación'],
  };
  const kind = { Dirección: 'management', Banco: 'bank', Inversores: 'investor', Licitación: 'tender' }[data.audience] || 'management';
  const sections = contents[kind];
  page(sections[0], true);
  for (const [index, [key, value]] of accounting.entries()) pair(key, [5, 6, 8, 9, 10, 11, 12, 14, 15].includes(index) ? format(value) : value, sections[0]);
  if (data.draft.notes) pair('Contexto y decisiones', data.draft.notes, sections[0]);
  if (kind === 'tender') pair('Criterios del expediente', 'Contrastar importes, solvencia y documentos exigidos en el pliego de la licitación.', sections[0]);
  page(sections[1]);
  const cash = data.cash;
  for (const [label, value] of [['Corte de caja', cash?.asOf], ['Saldo inicial', format(cash?.opening)], ['Saldo mínimo previsto', format(cash?.lowest)], ['Primera fecha bajo reserva', cash?.firstShortfall], ['Necesidad de caja', format(cash?.financingGap)], ['Cobros aún sin planificar', format(cash?.unplannedReceivable)], ['Pagos aún sin planificar', format(cash?.unplannedPayable)]]) pair(label, value, sections[1]);
  for (const row of annual) pair(`Escenario base · año ${row[0]}`, `Ventas ${format(row[1])}  /  EBITDA ${format(row[4])}  /  Caja final ${format(row[13])}`, sections[1]);
  pair('Lectura', 'Cifras previstas a partir de vencimientos, ajustes y supuestos informados. El Excel adjunta los calendarios y supuestos.', sections[1]);
  page(sections[2]);
  if (kind === 'management') {
    if (!actions.length) pair('Seguimiento', 'Sin acciones registradas en este plan.', sections[2]);
    for (const action of actions) pair(actionStates[action.status] || 'Pendiente', [action.title, action.owner, action.dueDate].filter(Boolean).join(' / '), sections[2]);
  } else {
    for (const [label, value] of kind === 'investor' ? valuationSummary : financeSummary) pair(label, value, sections[2]);
  }
  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) pdf.setPage(i).setTextColor(103, 112, 130).setFontSize(8).text(`${i} / ${pages}`, 194, 287, { align: 'right' });
  return pdf.output('blob');
}

export async function exportCfo(kind, report, data) {
  const sheets = cfoSheets(report, data);
  const blob = kind === 'xlsx' ? await workbook(sheets) : await managementPdf(report, data, sheets);
  return file(blob, `Taxea_Dossier_${slug(data.audience)}_${slug(report.companyName)}_${report.window.end}.${kind}`);
}
