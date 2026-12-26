import assert from 'node:assert/strict';
import { handleTaxModelDelivery } from '../base44/functions/taxModelDelivery/delivery.mjs';
import { taxDeliveryEmail } from '../base44/functions/taxModelDelivery/email.mjs';

const alpha = { id: 'alpha', razon_social: 'Taller Ficticio Uno, S.L.', owner_email: 'alpha-portal@example.invalid', email: 'alpha-fiscal@example.invalid' };
const beta = { id: 'beta', razon_social: 'Consultoría Ficticia Dos, S.L.', owner_email: 'beta-portal@example.invalid', email: 'beta-fiscal@example.invalid' };
const actors = {
  admin: { id: 'admin', role: 'admin', email: 'admin@example.invalid' },
  alpha: { id: 'alpha-user', role: 'user', email: alpha.owner_email },
  beta: { id: 'beta-user', role: 'user', email: beta.owner_email },
};

function collection() {
  const rows = new Map();
  return {
    rows,
    filter: async query => [...rows.values()].filter(row => Object.entries(query).every(([key, value]) => row[key] === value)),
    create: async data => {
      const row = { ...data, id: 'row-' + (rows.size + 1) };
      rows.set(row.id, row);
      return row;
    },
    update: async (id, patch) => {
      const row = { ...rows.get(id), ...patch };
      rows.set(id, row);
      return row;
    },
  };
}

const batches = collection(), seen = collection(), notices = collection();
const mail = [], documents = new Map(), activeLeases = new Set();
let emailFailure = null;
const service = {
  entities: {
    Company: { get: async id => [alpha, beta].find(company => company.id === id) || null },
    User: { get: async () => null }, TaxModelDeliveryBatch: batches, TaxModelDeliverySeen: seen, Notification: notices,
  },
  integrations: { Core: { SendEmail: async request => {
    mail.push(request);
    if (emailFailure) throw emailFailure;
    return { success: true };
  } } },
};
async function lock(_svc, companyId, callback) {
  if (activeLeases.has(companyId)) throw Object.assign(new Error('busy'), { status: 409 });
  activeLeases.add(companyId);
  try { return await callback(async () => {}); } finally { activeLeases.delete(companyId); }
}
const fixtures = {
  sample303: { company: alpha, model: '303' }, sample111: { company: alpha, model: '111' },
  sample420: { company: beta, model: '420' }, sample115: { company: beta, model: '115' },
  sample130: { company: alpha, model: '130' },
};
async function request(actor, payload) {
  const response = await handleTaxModelDelivery({
    request: new Request('https://taxea.invalid/function', {
      method: 'POST', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    makeClient: () => ({ auth: { me: async () => actors[actor] }, asServiceRole: service }),
    inspect: async ({ stagedAssetId }) => ({
      eligible: Boolean(fixtures[stagedAssetId]), company: fixtures[stagedAssetId]?.company, reason: 'IDENTITY_MISMATCH',
    }),
    lock,
    archive: async ({ companyId, batchId, record }) => {
      assert.equal(fixtures[record.assetId].company.id, companyId);
      const existing = documents.get(record.assetId);
      const document = existing || { id: 'doc-' + record.assetId, company_id: companyId, tax_delivery_batch_id: batchId };
      documents.set(record.assetId, document);
      return { document, reused: Boolean(existing), summary: { modelCode: fixtures[record.assetId].model, year: 2026, period: '3T' } };
    },
  });
  return { status: response.status, ...(await response.json()) };
}
const publish = (batchId, ...assetIds) => ({ action: 'publish', batchId, items: assetIds.map(assetId => ({ assetId, extraction: {} })) });
const claim = (actor, companyId, surface) => request(actor, { action: 'claim_notices', companyId, surface });
const batch = publish('qa-batch', 'sample303', 'sample111', 'sample420', 'bad-nif', 'sample111');
assert.equal((await request('alpha', batch)).status, 403);
assert.equal((await claim('alpha', 'beta', 'popup')).status, 404);
assert.equal((await claim('admin', 'alpha', 'popup')).status, 404);
const sent = await request('admin', batch);
assert.equal(sent.items.filter(row => row.status === 'archived').length, 3);
assert.equal(sent.items.filter(row => row.status === 'error').length, 1);
assert.equal(mail.length, 2);
const alphaMail = mail.find(email => email.to === alpha.email);
assert.match(alphaMail.body, /Modelo 303/);
assert.match(alphaMail.body, /Modelo 111/);
assert.doesNotMatch(alphaMail.body, /Modelo 420|B00000018|private-document/);
assert.equal(notices.rows.size, 2);
assert.ok([...notices.rows.values()].some(notice => notice.destinatario_email === alpha.owner_email));
assert.ok([...notices.rows.values()].every(notice => notice.tipo === 'modelo_presentado'));

for (const surface of ['popup', 'dashboard']) {
  const simultaneous = await Promise.all([claim('alpha', 'alpha', surface), claim('alpha', 'alpha', surface)]);
  assert.equal(simultaneous.flatMap(result => result.documents || []).length, 2);
  assert.deepEqual((await claim('alpha', 'alpha', surface)).documents, []);
  assert.equal((await claim('beta', 'beta', surface)).documents[0].model, '420');
  assert.deepEqual((await claim('beta', 'beta', surface)).documents, []);
}
await request('admin', batch);
await request('admin', publish('qa-second-batch', 'sample303', 'sample111'));
assert.equal(documents.size, 3);
assert.equal(notices.rows.size, 2);
assert.equal(mail.length, 2);

emailFailure = Object.assign(new Error('rate limit'), { response: { status: 429 } });
const pending = publish('qa-retry', 'sample115');
assert.equal((await request('admin', pending)).summaries[0].status, 'pending');
emailFailure = null;
assert.equal((await request('admin', pending)).summaries[0].status, 'sent');
assert.equal((await request('admin', pending)).summaries[0].status, 'already_sent');
assert.equal(documents.size, 4);

emailFailure = new Error('timeout after sending');
const uncertain = publish('qa-uncertain', 'sample130');
assert.equal((await request('admin', uncertain)).summaries[0].status, 'uncertain');
emailFailure = null;
assert.equal((await request('admin', uncertain)).summaries[0].status, 'uncertain');
assert.equal(mail.length, 5);
assert.equal(documents.size, 5);
const example = taxDeliveryEmail('Taller ficticio <test>', [{ model: '303', year: 2026, period: '3T' }], { demo: true });
assert.match(example.subject, /^\[PRUEBA\]/);
assert.match(example.html, /&lt;test&gt;/);
assert.match(example.html, /https:\/\/taxeaportal\.com\/documentos/);
console.log('Subida Modelos: 2 perfiles ficticios, aislamiento, deduplicación, ambos avisos persistentes, correo agrupado, reintento y envío incierto verificados. Correos reales: 0.');
