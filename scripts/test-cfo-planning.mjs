import assert from 'node:assert/strict';
import { budgetComparison, cashForecast, financialPlan, loanSchedule, debtCapacity, discountedValue, relativeValue, projectReturn } from '../src/lib/cfoPlanning.mjs';
import { cfoSheets } from '../src/components/libros/cfoExport.mjs';

const invoices = [
  { id: 'a', due: '2026-12-10', pending: 900, direction: 'payable' },
  { id: 'b', due: '2026-12-13', pending: 800, direction: 'receivable' },
  { id: 'c', due: '2026-12-02', pending: 200, direction: 'receivable' },
  { id: 'd', due: '2026-12-08', pending: 50, direction: 'payable' },
  { id: 'e', due: '2027-01-40', pending: 70, direction: 'payable' },
  { id: 'f', due: '2027-03-10', pending: 70, direction: 'payable' },
];
const cash = cashForecast({ asOf: '2026-12-08', opening: 1000, minimum: 200, invoices, overrides: { 'receivable:c': '2026-12-20' }, events: [{ date: '2026-12-14', amount: 100, direction: 'payable' }] });
assert.equal(cash.rows.length, 13);
assert.equal(cash.lowest, 100, 'Intraweek shortfall is visible even if the week ends above the reserve');
assert.equal(cash.firstShortfall, '2026-12-10');
assert.equal(cash.financingGap, 100);
assert.equal(cash.closing, 1000);
assert.equal(cash.unplannedPayable, 120);
assert.equal(cash.beyondHorizon, 1);
assert.equal(cashForecast({ asOf: '2026-12-08', opening: null, invoices }).closing, null);
assert.equal(cashForecast({ asOf: '2026-12-08', opening: -5, invoices: [] }).financingGap, 5);

const report = { bank: { asOf: '2026-12-08' }, window: { start: '2026-11-01', end: '2026-12-31' }, monthly: [
  { month: '2026-11', count: 1, revenue: 1500, ebitda: 400 }, { month: '2026-12', count: 1, revenue: 800, ebitda: 200 },
] };
const [closed, open] = budgetComparison(report, { '2026-11': { revenue: '1000', costs: '1000' }, '2026-12': { revenue: '900' } });
assert.equal(closed.revenueDiff, 500);
assert.equal(closed.costDiff, -100);
assert.equal(open.revenue, null);
assert.equal(open.revenueBudget, 900);

const settings = { revenue: 100000, variablePct: 40, fixedCosts: 20000, salesGrowth: 0, costGrowth: 0, depreciation: 5000,
  capex: 6000, taxPct: 20, collectionDays: 0, paymentDays: 0, openingWorkingCapital: 0, interest: 2000, principal: 3000, newDebt: 0,
  distribution: 500, capitalContribution: 1000, openingCash: 20000, openingDebt: 15000, years: 3,
  openingFixedAssets: 10000, openingReceivables: 0, openingPayables: 0, otherAssets: 0, otherLiabilities: 0, openingEquity: 15000 };
const plan = financialPlan(settings);
assert.deepEqual(plan.rows.map(x => x.balance.difference), [0, 0, 0]);
assert.equal(plan.rows[0].ebitda, 40000);
assert.equal(plan.rows[0].fcff, 27000);
assert.equal(plan.rows[0].cash, 42900);
assert.equal(plan.rows[0].debt, 12000);
assert.equal(plan.rows[0].breakEven, 33333.33);
assert.equal(financialPlan({ ...settings, openingCash: '' }).rows[0].cash, null);
assert.equal(financialPlan({ ...settings, openingEquity: 10 }).rows[0].balance, null);
assert.equal(financialPlan({ ...settings, taxPct: '' }).rows.length, 0);
assert.ok(financialPlan(settings, 'cautious').rows[0].cash < plan.rows[0].cash);
assert.ok(financialPlan(settings, 'upside').rows[0].ebitda > plan.rows[0].ebitda);

const debt = loanSchedule({ principal: 12000, rate: 0, months: 12, fees: 120 });
assert.equal(debt.installment, 1000);
assert.equal(debt.rows.at(-1).balance, 0);
assert.equal(debt.totalCost, 120);
const term = loanSchedule({ principal: 13000, rate: 6, months: 36, fees: 0 });
assert.equal(term.rows.at(-1).balance, 0);
assert.equal(Math.round(term.rows.reduce((s, r) => s + r.principal, 0) * 100), 1300000);
assert.equal(debtCapacity({ cashAvailable: 30000, existingService: 6000, target: 1.25, rate: 0, months: 24 }).principal, 36000);
assert.equal(debtCapacity({ cashAvailable: '', existingService: 0, target: 1.25, rate: 0, months: 24 }), null);

const valuation = discountedValue({ flows: [1000, 1000, 1000], rate: 10, growth: 0, netDebt: 2000 });
assert.equal(valuation.enterprise, 10000);
assert.equal(valuation.equity, 8000);
assert.equal(discountedValue({ flows: [1000], rate: 10, growth: 10 }), null);
assert.equal(discountedValue({ flows: [1000, -100], rate: 10, growth: 2 }), null);
assert.deepEqual(relativeValue({ ebitda: 1000, low: 3, high: 5, netDebt: 1000, equity: 1200, adjustment: -100, stake: 40 }), { enterprise: [3000, 5000], equity: [2000, 4000], patrimonial: 1100, stake: [800, 1600] });
assert.deepEqual(projectReturn({ investment: 1000, flows: [700, 500], rate: 0 }), { npv: 200, payback: 1.6, cautious: -40, upside: 440 });
assert.equal(projectReturn({ investment: 1000, flows: ['', 500], rate: 0 }), null);

const pack = cfoSheets(report, { audience: 'Dirección', draft: { opening: '', minimum: '0', notes: 'QA', plan: settings, events: [], overrides: {}, actions: [{ title: 'Revisar caja', status: 'pending' }], capacity: {}, a: {}, b: {}, valuation: {}, project: {} },
  cash, planFields: {}, loans: {}, relative: {}, sensitivity: [], tables: [['Caja 13 semanas', ['Semana'], [[1]]]] });
assert.equal(pack.find(([name]) => name === 'Plan de acciones')[1][1][0], 'Revisar caja');
assert.equal(pack.find(([name]) => name === 'Resumen de caja')[1].find(([name]) => name === 'Necesidad de caja')[1], 100);
assert.equal(new Set(pack.map(([name]) => name)).size, pack.length);
console.log('CFO: caja diaria, cartera, presupuesto, escenarios, balance, deuda, valoración, inversión y dossier verificados.');
