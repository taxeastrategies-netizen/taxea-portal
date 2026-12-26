import assert from 'node:assert/strict';
import {
  archiveTaxModelDelivery, inspectTaxModelDelivery, normalizeFilingModel, normalizeFilingPeriod,
} from '../base44/functions/taxModelDelivery/archive.mjs';

const now = () => Date.parse('2026-12-26T12:00:00Z');
const actor = { id: 'qa-administrator', role: 'admin', email: 'admin@example.invalid' };
const first = { id: 'qa-a', nif_cif: 'ES B12345674', razon_social: 'Consultora Ficticia Sur S.L.', activa: true };
const second = { id: 'qa-b', nif_cif: '12345678Z', razon_social: 'Ana Ejemplo Pruebas', activa: true };
const stagingCompanyId = '__admin_staging__';
const privateUrl = id => 'https://taxeaportal.com/private-document/' + id;
const pdf = (id, companyId, fingerprint, createdDate = '2026-12-26T11:00:00Z') => ({
  id, company_id: companyId, sha256: fingerprint.repeat(64), created_date: createdDate, size: 12,
  mime_type: 'application/pdf', status: 'ready', generation: '7', storage_provider: 'gcs',
  object_name: `companies/${companyId}/${id}.pdf`,
});

function matches(row, filter) {
  return Object.entries(filter).every(([key, clause]) => {
    if (key === '$or') return clause.some(branch => matches(row, branch));
    if (clause && typeof clause === 'object') {
      if ('$in' in clause) return clause.$in.includes(row[key] ?? null);
      if ('$gt' in clause) return Number(row[key]) > clause.$gt;
      if ('$lte' in clause) return Number(row[key]) <= clause.$lte;
      if ('$regex' in clause) return new RegExp(clause.$regex).test(row[key] || '');
    }
    return row[key] === clause;
  });
}

function collection(rows) {
  return {
    rows,
    get: async id => rows.find(row => row.id === id) || null,
    filter: async (filter, sorter, max) => rows.filter(row => matches(row, filter)).slice(0, max),
    create: async row => {
      const saved = { id: 'qa-document-' + (rows.length + 1), ...row };
      rows.push(saved);
      return saved;
    },
    updateMany: async (filter, update) => {
      const matched = rows.filter(row => matches(row, filter));
      matched.forEach(row => Object.assign(row, update.$set));
      return { updated: matched.length };
    },
  };
}

function fixture() {
  const Company = collection([{ ...first }, { ...second }]);
  const Document = collection([]);
  const DocumentAsset = collection([
    pdf('qa-staged-original', stagingCompanyId, 'a'),
    pdf('qa-staged-copy', stagingCompanyId, 'a', '2026-12-26T11:01:00Z'),
    pdf('qa-staged-variant', stagingCompanyId, 'b'),
    pdf('qa-staged-correction', stagingCompanyId, 'c'),
  ]);
  const svc = { entities: { Company, DocumentAsset, Document } };
  const extracted = {
    nif: 'B-1234567-4', nombre: 'CONSULTORA FICTICIA SUR SL', modelo: 'Modelo 303',
    periodo: 'T3', anio: '2026', fechaPresentacion: '20/10/2026',
    csv: 'QA00AA1122334455', justificante: '3030000123456', esJustificante: true,
  };
  let copies = 0;
  const copyStagedAsset = async (id, companyId) => {
    copies++;
    const source = await DocumentAsset.get(id);
    const destination = pdf('qa-destination-' + source.sha256[0], companyId, source.sha256[0]);
    DocumentAsset.rows.push(destination);
    return { ok: true, assetId: destination.id, file_url: privateUrl(destination.id) };
  };
  const defaults = {
    svc, actor, companyId: first.id, stagedAssetId: 'qa-staged-original', extracted,
    confirmed: true, batchId: 'qa-batch-one', copyStagedAsset, now,
  };
  return {
    defaults, Company, Document, DocumentAsset, extracted, copies: () => copies,
    archive: options => archiveTaxModelDelivery({ ...defaults, ...options }),
    inspect: options => inspectTaxModelDelivery({ ...defaults, ...options }),
  };
}

{
  const test = fixture();
  assert.equal(normalizeFilingPeriod('Q3'), '3T');
  assert.equal(normalizeFilingPeriod('2P'), 'P2');
  assert.equal(normalizeFilingModel('modelo_420_igic'), '420');
  assert.deepEqual(await test.inspect(), {
    eligible: true, reason: null, company: { id: first.id, name: first.razon_social },
    summary: { modelCode: '303', year: 2026, period: '3T', filingDate: '2026-10-20' },
  });
  assert.equal((await test.inspect({ extracted: { ...test.extracted, nif: '12345678R' } })).reason, 'INVALID_NIF');
  assert.equal((await test.inspect({ extracted: { ...test.extracted, nif: second.nif_cif } })).reason, 'NAME_MISMATCH');
  assert.equal((await test.inspect({ extracted: { ...test.extracted, esJustificante: false } })).reason, 'JUSTIFICANTE_REQUIRED');
  assert.equal((await test.inspect({ extracted: { ...test.extracted, fechaPresentacion: '2026-02-31' } })).reason, 'FILING_DATE_REQUIRED');
  test.Company.rows.push({ ...first, id: 'qa-c', nif_cif: 'B12345674', razon_social: 'Otro titular ficticio' });
  assert.equal((await test.inspect()).reason, 'DUPLICATE_NIF');
  await assert.rejects(test.archive(), { code: 'DUPLICATE_NIF' });
  assert.equal(test.DocumentAsset.rows.some(row => row.tax_delivery_company_id), false);
  assert.equal(test.copies(), 0);
  await assert.rejects(test.archive({ actor: { ...actor, role: 'user' } }), { code: 'ADMIN_REQUIRED' });
}

{
  const test = fixture();
  const archived = await test.archive();
  assert.equal(archived.reused, false);
  assert.equal(archived.summary.period, '3T');
  assert.equal(archived.document.company_id, first.id);
  assert.equal(archived.document.tax_delivery_batch_id, 'qa-batch-one');
  assert.equal(archived.document.administracion, 'AEAT');
  assert.ok(!archived.document.nombre.includes('B12345674'));
  assert.ok(!JSON.stringify(archived.document).includes(test.extracted.csv));
  assert.equal((await test.archive({ stagedAssetId: 'qa-staged-copy', batchId: 'qa-repeat' })).document.id, archived.document.id);
  const logical = await test.archive({
    stagedAssetId: 'qa-staged-variant', extracted: { ...test.extracted, csv: '' }, batchId: 'qa-repeat-other-export',
  });
  assert.equal(logical.reused, true);
  assert.equal(logical.document.id, archived.document.id);
  await assert.rejects(test.archive({
    companyId: second.id, stagedAssetId: 'qa-staged-copy',
    extracted: { ...test.extracted, nif: second.nif_cif, nombre: 'PRUEBAS, ANA EJEMPLO', csv: 'QA00AA1122334477' },
  }), { code: 'DOCUMENT_IDENTITY_CONFLICT' });
  const correction = await test.archive({
    stagedAssetId: 'qa-staged-correction', extracted: {
      ...test.extracted, csv: 'QA00AA1122334401', justificante: '3032220123456',
    },
  });
  assert.notEqual(correction.document.id, archived.document.id);
  assert.equal(test.Document.rows.length, 2);
  assert.equal(test.copies(), 2);
}

{
  const test = fixture();
  let resumeFirst;
  let beginFirstCopy;
  const firstCopyWaiting = new Promise(resolve => { beginFirstCopy = resolve; });
  const allowFirstCopy = new Promise(resolve => { resumeFirst = resolve; });
  const inFlight = test.archive({
    copyStagedAsset: async (...args) => {
      beginFirstCopy();
      await allowFirstCopy;
      return test.defaults.copyStagedAsset(...args);
    },
  });
  await firstCopyWaiting;
  await assert.rejects(test.archive(), { code: 'DELIVERY_BUSY' });
  await assert.rejects(test.archive({
    companyId: second.id, stagedAssetId: 'qa-staged-copy',
    extracted: { ...test.extracted, nif: second.nif_cif, nombre: second.razon_social, csv: 'QA00AA1122334477' },
  }), { code: 'DOCUMENT_IDENTITY_CONFLICT' });
  assert.equal(test.Document.rows.length, 0);
  resumeFirst();
  await inFlight;
  assert.equal(test.Document.rows.length, 1);
}

{
  const test = fixture();
  const create = test.Document.create;
  test.Document.create = async row => {
    await create(row);
    throw new Error('simulated transport failed after commit');
  };
  const archived = await test.archive({ linkDocument: async () => ({ success: false }) });
  assert.equal(archived.reused, true);
  assert.equal(archived.warning, 'CALENDAR_LINK_PENDING');
  assert.equal(test.Document.rows.length, 1);
  assert.equal((await test.archive()).document.id, archived.document.id);
}

console.log('Tax model archive: synthetic identity, scope, contention, duplicate/rectification and partial recovery passed.');
