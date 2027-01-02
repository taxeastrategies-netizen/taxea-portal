const DAY = 86400000;
const CLOSED = new Set(['presentado', 'presentada', 'finalizado', 'finalizada', 'pagado', 'pagada', 'cancelado', 'cancelada', 'anulado', 'anulada', 'archivado', 'cerrado', 'cerrada', 'completado', 'completada', 'no_aplica', 'sin_obligacion', 'no_obligado']);
export function civilDay(value, timeZone = 'Europe/Madrid') {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(value + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const fields = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}
export function shiftDay(day, amount) {
  if (!civilDay(day) || !Number.isInteger(amount)) return null;
  return new Date(Date.parse(day + 'T00:00:00Z') + amount * DAY).toISOString().slice(0, 10);
}
export function daysBetween(from, to) {
  return civilDay(from) && civilDay(to) ? Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY) : null;
}
export function withinWindow(value, window, timeZone = 'Europe/Madrid') {
  const day = civilDay(value, timeZone);
  return Boolean(day && day >= window.start && day <= window.end);
}
export function reportingWindow(period = '30d', now = new Date(), timeZone = 'Europe/Madrid') {
  const today = civilDay(now, timeZone);
  if (!today) throw new RangeError('Periodo financiero no válido.');

  let end = today;
  let start;
  let previous;
  const fixed = /^([1-9]\d{3})(?:-(0[1-9]|1[0-2]|T[1-4]))?$/.exec(period);
  if (fixed) {
    const [, year, slot] = fixed;
    const isQuarter = slot?.startsWith('T');
    const month = !slot ? 1 : isQuarter ? (Number(slot.slice(1)) - 1) * 3 + 1 : Number(slot);
    const months = !slot ? 12 : isQuarter ? 3 : 1;
    const first = month - 1;
    start = new Date(Date.UTC(Number(year), first, 1)).toISOString().slice(0, 10);
    if (Number(year) < 2000 || start > today) throw new RangeError('Periodo financiero no válido.');
    const lastDay = new Date(Date.UTC(Number(year), first + months, 0)).toISOString().slice(0, 10);
    if (lastDay < end) end = lastDay;
    // Closed historical periods compare to the immediately preceding calendar period.
    if (year < today.slice(0, 4)) {
      previous = {
        start: new Date(Date.UTC(Number(year), first - months, 1)).toISOString().slice(0, 10),
        end: shiftDay(start, -1),
      };
    }
  } else if (period === 'ytd' || period === 'mtd') {
    start = period === 'ytd' ? today.slice(0, 4) + '-01-01' : today.slice(0, 8) + '01';
  } else {
    const rollingDays = ({ '7d': 7, '30d': 30, '90d': 90, '365d': 365 })[period];
    if (!Number.isInteger(rollingDays)) throw new RangeError('Periodo financiero no válido.');
    start = shiftDay(end, 1 - rollingDays);
  }
  const days = daysBetween(start, end) + 1;
  return { period, days, start, end, previous: previous || { start: shiftDay(start, -days), end: shiftDay(start, -1) }, timeZone };
}
export function reportingMonthWindows(window) {
  const result = [];
  const month = new Date(window.start.slice(0, 7) + '-01T00:00:00Z');
  while (month.toISOString().slice(0, 10) <= window.end) {
    const first = month.toISOString().slice(0, 10);
    month.setUTCMonth(month.getUTCMonth() + 1);
    const last = shiftDay(month.toISOString().slice(0, 10), -1);
    result.push({ start: first < window.start ? window.start : first, end: last > window.end ? window.end : last, timeZone: window.timeZone });
  }
  return result;
}
export function obligationDay(row) {
  return civilDay(row?.filingDeadline || row?.fecha_limite || row?.dueDate);
}
export function obligationOpen(row) {
  return !row?.anulada && !CLOSED.has(String(row?.state || row?.estado || '').trim().toLowerCase());
}
export function classifyObligations(rows = [], { now = new Date(), horizon = 30, timeZone = 'Europe/Madrid' } = {}) {
  const today = civilDay(now, timeZone), end = shiftDay(today, Math.max(0, Math.min(366, Number(horizon) || 0)));
  const open = rows.filter(obligationOpen), sort = (a, b) => String(obligationDay(a)).localeCompare(String(obligationDay(b)));
  return {
    today, end,
    upcoming: open.filter(row => { const day = obligationDay(row); return day && day >= today && day <= end; }).sort(sort),
    overdue: open.filter(row => { const day = obligationDay(row); return day && day < today; }).sort(sort),
    undated: open.filter(row => !obligationDay(row)),
  };
}
