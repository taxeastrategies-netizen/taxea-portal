import assert from 'node:assert/strict';
import test from 'node:test';
import { filterByPeriod, financialRecordQuarter, financialRecordYear } from '../src/lib/financialCore.js';

const records = [
  { id: 'legacy-year', anio: '2026', fecha_emision: '2026-12-31', trimestre: 'T4' },
  { id: 'current-date', anio: null, fecha: '2027-01-01' },
  { id: 'empty-year', anio: '', fecha_emision: '2026-12-31' },
  { id: 'numeric-year', anio: 2026, fecha_emision: '2026-02-01', trimestre: 'T1' },
  { id: 'other-year', fecha_operacion: '2022-01-01' },
  { id: 'invalid-date', fecha: '2027-02-30' },
];
const ids = items => items.map(item => item.id);

test('filtra por ejercicio con años numéricos, de texto y derivados de fechas civiles', () => {
  assert.deepEqual(ids(filterByPeriod(records, { year: '2026' })), ['legacy-year', 'empty-year', 'numeric-year']);
  assert.deepEqual(ids(filterByPeriod(records, { year: 2027, quarter: 'T1' })), ['current-date']);
  assert.deepEqual(ids(filterByPeriod(records, { year: 2022 })), ['other-year']);
  assert.deepEqual(ids(filterByPeriod(records, { year: 2026, quarter: 'T4' })), ['legacy-year', 'empty-year']);
  assert.deepEqual(filterByPeriod(records, { year: 'all' }), records);
  assert.equal(financialRecordYear(records.at(-1)), null);
  assert.equal(financialRecordQuarter(records.at(-1)), null);
});
