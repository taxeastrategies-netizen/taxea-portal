import assert from 'node:assert/strict';
import test from 'node:test';
import { exerciseYears } from '../src/lib/exerciseYears.mjs';
import { acceptsDashboardRetry, dashboardReading, dashboardRetryWait } from '../src/lib/dashboardReading.mjs';

test('la navegación cubre el ejercicio actual, el anterior y los históricos', () => {
  const values = exerciseYears(2027);
  assert.deepEqual(values.slice(0, 3), [2027, 2026, 2025]);
  assert.equal(values.at(-1), 2000);
  assert.equal(exerciseYears(2027, { includeNext: true })[0], 2028);
  assert.deepEqual(exerciseYears(2031, { minYear: 2029 }), [2031, 2030, 2029]);
});

test('cada fuente del dashboard acepta solo la empresa y el ejercicio solicitados', () => {
  const business = { companyId: 'company-a', year: 2027, accounting: {} };
  const fiscal = { companyId: 'company-a', fiscalYear: 2026, items: [] };
  assert.equal(dashboardReading({ data: business }, 'company-a', 2027, 'year'), business);
  assert.equal(dashboardReading(fiscal, 'company-a', 2026, 'fiscalYear'), fiscal);
  assert.throws(() => dashboardReading(fiscal, 'company-a', 2027, 'fiscalYear'), { status: 422 });
  assert.throws(() => dashboardReading(business, 'company-b', 2027, 'year'), { status: 422 });
});

test('los límites de Base44 esperan el Retry-After y tienen un único reintento', () => {
  const rateLimit = { response: { status: 429, headers: new Headers({ 'Retry-After': '12' }) } };
  assert.equal(acceptsDashboardRetry(0, rateLimit), true);
  assert.equal(acceptsDashboardRetry(1, rateLimit), false);
  assert.equal(acceptsDashboardRetry(0, { status: 403 }), false);
  assert.equal(dashboardRetryWait(rateLimit), 12_000);
  assert.equal(dashboardRetryWait({ status: 429 }), 25_000);
  const now = Date.parse('2027-01-02T18:00:00Z');
  assert.equal(dashboardRetryWait({ status: 503, headers: { 'retry-after': 'Sat, 02 Jan 2027 18:00:08 GMT' } }, now), 8_000);
});
