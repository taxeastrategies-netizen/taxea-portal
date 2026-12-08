const DAY = 86_400_000;
export const money = value => Math.round((value + Number.EPSILON) * 100) / 100;

export function numberOrNull(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && Math.abs(parsed) <= 1e12 ? parsed : null;
}

function epoch(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return null;
  const t = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(t) && iso(t) === day ? t : null;
}
const iso = t => new Date(t).toISOString().slice(0, 10);
const sum = (rows, getter) => money(rows.reduce((total, row) => total + getter(row), 0));

export function cashForecast({ asOf, opening, minimum = 0, invoices = [], events = [], overrides = {} }) {
  const start = epoch(asOf);
  if (start === null) return null;
  const cash = numberOrNull(opening);
  const reserve = numberOrNull(minimum);
  const rows = Array.from({ length: 13 }, (_, i) => ({
    week: i + 1, start: iso(start + (i * 7 + 1) * DAY), end: iso(start + (i * 7 + 7) * DAY),
    invoiceIn: 0, invoiceOut: 0, plannedIn: 0, plannedOut: 0,
    inflows: 0, outflows: 0, net: 0, opening: null, balance: null,
  }));
  const unscheduled = [];
  let beyondHorizon = 0;
  const dates = new Map();
  const add = (day, direction, value, source) => {
    const time = epoch(day);
    if (time === null || time <= start) return false;
    const week = Math.floor(((time - start) / DAY - 1) / 7);
    if (week >= rows.length) { beyondHorizon++; return true; }
    const key = source + (direction === 'receivable' ? 'In' : 'Out');
    rows[week][key] = money(rows[week][key] + value);
    const current = dates.get(day) || { in: 0, out: 0 };
    const directionKey = direction === 'receivable' ? 'in' : 'out';
    current[directionKey] = money(current[directionKey] + value);
    dates.set(day, current);
    return true;
  };
  for (const invoice of invoices) {
    const value = numberOrNull(invoice.pending);
    if (!(value > 0) || !['receivable', 'payable'].includes(invoice.direction)) continue;
    const key = `${invoice.direction}:${invoice.id}`;
    if (!add(overrides[key] || invoice.due, invoice.direction, value, 'invoice')) unscheduled.push({ key, ...invoice, pending: value });
  }
  let invalidEvents = 0;
  for (const event of events) {
    const value = numberOrNull(event.amount);
    if (!(value > 0) || !['receivable', 'payable'].includes(event.direction) || !add(event.date, event.direction, value, 'planned')) invalidEvents++;
  }
  let balance = cash, lowest = cash, firstShortfall = cash !== null && reserve !== null && cash < reserve ? asOf : null;
  const datedFlows = [...dates.entries()].sort(([a], [b]) => a.localeCompare(b));
  let index = 0;
  for (const row of rows) {
    row.inflows = money(row.invoiceIn + row.plannedIn);
    row.outflows = money(row.invoiceOut + row.plannedOut);
    row.net = money(row.inflows - row.outflows);
    row.opening = balance;
    while (index < datedFlows.length && datedFlows[index][0] <= row.end) {
      const [date, flow] = datedFlows[index++];
      if (balance === null) continue;
      balance = money(balance + flow.in - flow.out);
      lowest = Math.min(lowest, balance);
      if (!firstShortfall && reserve !== null && balance < reserve) firstShortfall = date;
    }
    row.balance = balance;
  }
  return { asOf, rows, opening: cash, lowest, closing: balance, firstShortfall, beyondHorizon, invalidEvents, unscheduled,
    unplannedReceivable: sum(unscheduled.filter(x => x.direction === 'receivable'), x => x.pending),
    unplannedPayable: sum(unscheduled.filter(x => x.direction === 'payable'), x => x.pending),
    financingGap: lowest !== null && reserve !== null ? money(Math.max(0, reserve - lowest)) : null,
  };
}

export function budgetComparison(report, budgets) {
  const cutoff = report.bank?.asOf?.slice(0, 7);
  return (report.monthly || []).map(row => {
    const budget = budgets[row.month] || {};
    const revenueBudget = numberOrNull(budget.revenue), costBudget = numberOrNull(budget.costs);
    const closed = Boolean(cutoff && row.month < cutoff);
    const revenue = closed && row.count > 0 ? numberOrNull(row.revenue) : null;
    const ebitda = closed && row.count > 0 ? numberOrNull(row.ebitda) : null;
    const costs = revenue !== null && ebitda !== null ? money(revenue - ebitda) : null;
    return { month: row.month, revenueBudget, costBudget, revenue, ebitda, costs, closed,
      budgetEbitda: revenueBudget !== null && costBudget !== null ? money(revenueBudget - costBudget) : null,
      revenueDiff: revenue !== null && revenueBudget !== null ? money(revenue - revenueBudget) : null,
      costDiff: costs !== null && costBudget !== null ? money(costBudget - costs) : null,
    };
  });
}

export function planningBaseline(report) {
  const rows = budgetComparison(report, {}).filter(row => row.revenue !== null && row.costs !== null);
  return { count: rows.length, firstMonth: rows[0]?.month, lastMonth: rows.at(-1)?.month,
    revenue: rows.length ? money(sum(rows, row => row.revenue) / rows.length) : null,
    costs: rows.length ? money(sum(rows, row => row.costs) / rows.length) : null };
}

export const scenarioDeltas = {
  cautious: { sales: -10, variable: 3, days: 15 },
  base: { sales: 0, variable: 0, days: 0 },
  upside: { sales: 10, variable: -3, days: -5 },
};

// Annual accrual model with an explicit bridge from EBIT to unlevered cash flow.
export function financialPlan(input, scenario = 'base') {
  const fields = ['revenue', 'variablePct', 'fixedCosts', 'salesGrowth', 'costGrowth', 'depreciation', 'capex', 'taxPct', 'collectionDays', 'paymentDays', 'openingWorkingCapital', 'interest', 'principal', 'newDebt', 'distribution', 'capitalContribution'];
  const n = Object.fromEntries(fields.map(key => [key, numberOrNull(input[key])]));
  const missing = fields.filter(key => n[key] === null);
  const nonnegative = ['revenue', 'fixedCosts', 'depreciation', 'capex', 'collectionDays', 'paymentDays', 'interest', 'principal', 'newDebt', 'distribution', 'capitalContribution'];
  const invalid = nonnegative.some(key => n[key] < 0) || n.variablePct < 0 || n.variablePct > 100 || n.taxPct < 0 || n.taxPct > 100 || n.salesGrowth < -100 || n.salesGrowth > 300 || n.costGrowth < -100 || n.costGrowth > 300 || n.collectionDays > 365 || n.paymentDays > 365;
  const years = Number(input.years);
  if (missing.length || invalid || !Number.isInteger(years) || years < 1 || years > 5) return { rows: [], missing, invalid };
  const delta = scenarioDeltas[scenario] || scenarioDeltas.base;
  const sales = n.revenue * (1 + delta.sales / 100);
  const variableRate = Math.max(0, Math.min(100, n.variablePct + delta.variable)) / 100;
  const collectionDays = Math.min(365, Math.max(0, n.collectionDays + delta.days));
  let cash = numberOrNull(input.openingCash), workingCapital = n.openingWorkingCapital;
  let debt = numberOrNull(input.openingDebt);
  let fixedAssets = numberOrNull(input.openingFixedAssets), equity = numberOrNull(input.openingEquity);
  const [openingReceivables, openingPayables, otherAssets, otherLiabilities] = ['openingReceivables', 'openingPayables', 'otherAssets', 'otherLiabilities'].map(key => numberOrNull(input[key]));
  const balanceInputs = [cash, debt, fixedAssets, equity, openingReceivables, openingPayables, otherAssets, otherLiabilities];
  const completeBalance = !balanceInputs.includes(null) && [debt, fixedAssets, openingReceivables, openingPayables, otherAssets, otherLiabilities].every(value => value >= 0);
  const openingDifference = completeBalance ? money(cash + openingReceivables + fixedAssets + otherAssets - openingPayables - debt - otherLiabilities - equity) : null;
  const balanceReady = completeBalance && Math.abs(openingDifference) <= 0.01 && Math.abs(money(openingReceivables - openingPayables - n.openingWorkingCapital)) <= 0.01;
  if (debt !== null && debt < 0) return { rows: [], missing, invalid: true };
  const rows = Array.from({ length: years }, (_, idx) => {
    const revenue = money(sales * (1 + n.salesGrowth / 100) ** idx);
    const variable = money(revenue * variableRate);
    const fixed = money(n.fixedCosts * (1 + n.costGrowth / 100) ** idx);
    const ebitda = money(revenue - variable - fixed);
    const ebit = money(ebitda - n.depreciation);
    const outstandingReceivable = money(revenue * collectionDays / 365);
    const outstandingPayable = money(variable * n.paymentDays / 365);
    const nextWorkingCapital = money(outstandingReceivable - outstandingPayable);
    const changeWorkingCapital = money(nextWorkingCapital - workingCapital);
    workingCapital = nextWorkingCapital;
    const operatingTax = money(Math.max(0, ebit) * n.taxPct / 100);
    const principal = debt === null ? n.principal : Math.min(n.principal, money(debt + n.newDebt));
    const interest = debt !== null && debt + n.newDebt === 0 ? 0 : n.interest;
    const tax = money(Math.max(0, ebit - interest) * n.taxPct / 100);
    const result = money(ebit - interest - tax);
    const fcff = money(ebit - operatingTax + n.depreciation - n.capex - changeWorkingCapital);
    const cashBeforeDebtService = money(ebitda - tax - n.capex - changeWorkingCapital);
    const cashChange = money(cashBeforeDebtService - interest - principal + n.newDebt + n.capitalContribution - n.distribution);
    if (cash !== null) cash = money(cash + cashChange);
    if (debt !== null) debt = money(debt + n.newDebt - principal);
    let balance = null;
    if (balanceReady) {
      fixedAssets = money(fixedAssets + n.capex - n.depreciation);
      equity = money(equity + result + n.capitalContribution - n.distribution);
      const assets = money(Math.max(0, cash) + outstandingReceivable + fixedAssets + otherAssets);
      const liabilities = money(Math.max(0, -cash) + outstandingPayable + debt + otherLiabilities);
      balance = { assets, liabilities, equity, fixedAssets, difference: money(assets - liabilities - equity) };
    }
    return { year: idx + 1, revenue, variable, fixed, ebitda, ebit, tax, result, outstandingReceivable, outstandingPayable, workingCapital, changeWorkingCapital,
      capex: n.capex, depreciation: n.depreciation, fcff, cashBeforeDebtService, interest, principal, newDebt: n.newDebt, capitalContribution: n.capitalContribution, distribution: n.distribution,
      cashChange, cash, debt, balance, breakEven: variableRate < 1 ? money(fixed / (1 - variableRate)) : null, marginPct: revenue > 0 ? money(ebitda / revenue * 100) : null };
  });
  return { rows, missing, invalid: false, balanceReady, openingDifference };
}

export function loanSchedule(input) {
  const principal = numberOrNull(input.principal), annualRate = numberOrNull(input.rate), months = numberOrNull(input.months), fees = numberOrNull(input.fees);
  if (!(principal > 0) || annualRate === null || annualRate < 0 || annualRate > 100 || !Number.isInteger(months) || months < 1 || months > 600 || fees === null || fees < 0 || fees >= principal) return null;
  const r = annualRate / 1200;
  const regular = r ? principal * r / -Math.expm1(-months * Math.log1p(r)) : principal / months;
  let outstanding = principal;
  const rows = Array.from({ length: months }, (_, i) => {
    const interest = money(outstanding * r);
    const amortization = i === months - 1 ? outstanding : Math.min(outstanding, money(Math.max(0, regular - interest)));
    outstanding = money(outstanding - amortization);
    return { month: i + 1, interest, principal: amortization, installment: money(interest + amortization), balance: outstanding };
  });
  const interest = sum(rows, row => row.interest);
  return { installment: rows[0].installment, interest, fees, totalCost: money(interest + fees), netProceeds: money(principal - fees),
    annualService: sum(rows.slice(0, 12), row => row.installment), rows };
}

export function debtCapacity({ cashAvailable, existingService, target, rate, months }) {
  const values = [cashAvailable, existingService, target, rate, months].map(numberOrNull);
  const [cash, service, coverage, annualRate, term] = values;
  if (values.includes(null) || service < 0 || coverage < 1 || annualRate < 0 || annualRate > 100 || !Number.isInteger(term) || term < 1 || term > 600) return null;
  const annualRoom = Math.max(0, cash / coverage - service);
  const monthlyRoom = annualRoom / Math.min(12, term), r = annualRate / 1200;
  return { annualRoom: money(annualRoom), monthlyRoom: money(monthlyRoom), principal: money(r ? monthlyRoom * -Math.expm1(-term * Math.log1p(r)) / r : monthlyRoom * term) };
}

export function discountedValue({ flows, rate, growth, netDebt = null }) {
  const r = numberOrNull(rate), g = numberOrNull(growth), debt = numberOrNull(netDebt);
  const values = Array.isArray(flows) ? flows.map(numberOrNull) : [];
  if (r === null || g === null || r <= 0 || r > 100 || g <= -100 || r - g < 0.1 || !values.length || values.includes(null) || values.at(-1) <= 0) return null;
  const discount = 1 + r / 100;
  const explicit = values.reduce((total, flow, i) => total + flow / discount ** (i + 1), 0);
  const terminal = values.at(-1) * (1 + g / 100) / ((r - g) / 100);
  const terminalPresent = terminal / discount ** values.length;
  const enterprise = money(explicit + terminalPresent);
  return { enterprise, equity: debt === null ? null : money(enterprise - debt), terminalPresent: money(terminalPresent), explicit: money(explicit) };
}

export function relativeValue({ ebitda, low, high, netDebt, equity, adjustment, stake }) {
  const [profit, a, b, debt, book, adjusted, share] = [ebitda, low, high, netDebt, equity, adjustment, stake].map(numberOrNull);
  const valid = profit > 0 && a >= 0 && a !== null && b >= a && b !== null;
  const factor = share !== null && share > 0 && share <= 100 ? share / 100 : null;
  const market = valid ? [money(profit * a), money(profit * b)] : null;
  const owners = market && debt !== null ? market.map(value => money(value - debt)) : null;
  const patrimonial = book !== null && adjusted !== null ? money(book + adjusted) : null;
  return { enterprise: market, equity: owners, patrimonial, stake: owners && factor !== null ? owners.map(value => money(value * factor)) : null };
}

export function projectReturn({ investment, flows, rate }) {
  const outlay = numberOrNull(investment), r = numberOrNull(rate);
  const values = Array.isArray(flows) ? flows.map(numberOrNull) : [];
  if (!(outlay > 0) || r === null || r < 0 || r > 100 || !values.length || values.includes(null)) return null;
  const npv = factor => money(-outlay + values.reduce((total, flow, idx) => total + flow * (flow > 0 ? factor : 1) / (1 + r / 100) ** (idx + 1), 0));
  let cumulative = -outlay, payback = null;
  values.forEach((value, i) => {
    if (payback === null && cumulative < 0 && cumulative + value >= 0) payback = i + -cumulative / value;
    cumulative += value;
  });
  return { npv: npv(1), payback: payback === null ? null : money(payback), cautious: npv(0.8), upside: npv(1.2) };
}
