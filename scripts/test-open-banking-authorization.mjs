import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = readFileSync('base44/functions/openBanking/entry.ts', 'utf8');
const bankingSource = source.slice(source.indexOf("const API_ROOT ="));
const compiled = stripTypeScriptTypes(bankingSource);
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

const company = 'qa-consent';
const bank = 'Banco ficticio';
const bankAccount = (uid, number, hash) => ({ uid, currency: 'EUR', account_id: { iban: number }, name: 'Prueba', identification_hash: hash });
let providerAccounts = [bankAccount('uid-new', 'QA00FAKE0001')];
let nextSession = 'session-fixture';
let exchanges = 0;
let failOnceOnCreate;
let clockOffset = 0;
class TestDate extends Date { static now() { return Date.now() + clockOffset; } }
const deniedBalances = new Set();
const users = { id: 'qa-user', email: 'qa@example.invalid', data: { company_id: company } };
const accounts = [];
const consents = [];
const transactions = [];
const logs = [];
const makeEntity = (rows, prefix) => ({
  async filter(match) { return rows.filter(row => Object.entries(match).every(([key, value]) => row[key] === value)).map(row => ({ ...row })); },
  async get(id) { return { ...rows.find(row => row.id === id) }; },
  async create(row) {
    if (failOnceOnCreate && row.provider_account_id === failOnceOnCreate) {
      failOnceOnCreate = null;
      throw Error('Simulated storage interruption');
    }
    const result = { ...row, id: `${prefix}-${rows.length + 1}` };
    rows.push(result);
    return { ...result };
  },
  async update(id, data) { const row = rows.find(row => row.id === id); if (!row) throw Error('Missing fixture'); Object.assign(row, data); return { ...row }; },
  async bulkCreate(items) { for (const item of items) await this.create(item); },
});
const entities = {
  BankAccount: makeEntity(accounts, 'bank'), BankConsent: makeEntity(consents, 'consent'),
  BankTransaction: makeEntity(transactions, 'transaction'), BankSyncLog: makeEntity(logs, 'log'),
};
const provider = async (input, options) => {
  const url = new URL(input);
  assert.equal(url.origin, 'https://api.enablebanking.com');
  if (url.pathname === '/aspsps') return Response.json({ aspsps: [{ name: bank, country: 'ES', psu_types: ['personal', 'business'] }] });
  if (url.pathname === '/auth') {
    const body = JSON.parse(options.body);
    assert.equal(body.redirect_url, 'https://taxeaportal.com/finance/treasury');
    assert.ok(body.state);
    return Response.json({ authorization_id: `auth-${body.state}`, url: 'https://example.invalid/bank-authorization' });
  }
  if (url.pathname === '/sessions') {
    exchanges++;
    return Response.json({ session_id: nextSession, aspsp: { name: bank }, psu_type: 'personal', accounts: providerAccounts });
  }
  if (url.pathname === `/sessions/${nextSession}`) return Response.json({
    aspsp: { name: bank }, psu_type: 'personal', accounts_data: providerAccounts.map(({ uid, identification_hash }) => ({ uid, identification_hash })),
  });
  const [, uid, endpoint] = url.pathname.match(/^\/accounts\/([^/]+)\/(details|balances|transactions)$/) || [];
  assert.ok(uid, 'Unexpected provider request');
  if (endpoint === 'details') return Response.json(providerAccounts.find(item => item.uid === uid));
  if (endpoint === 'balances') {
    if (deniedBalances.has(uid)) return Response.json({ error: 'ASPSP_ERROR', detail: 'QA provider diagnostics not for the browser' }, { status: 500 });
    return Response.json({ balances: [{ balance_type: 'CLAV', balance_amount: { amount: '320.00', currency: 'EUR' } }] });
  }
  return Response.json({ transactions: [{ transaction_id: `payment-${uid}`, booking_date: '2026-11-18', credit_debit_indicator: 'CRDT',
    status: 'BOOK', transaction_amount: { amount: '37.50', currency: 'EUR' }, remittance_information: ['Pago prueba'] }] });
};

let handler;
new Function('Deno', 'createClientFromRequest', 'enabledPortalUser', 'requirePortalCompany', 'fetch', 'Date', compiled)(
  { serve(callback) { handler = callback; }, env: { get: key => key.endsWith('PRIVATE_KEY') ? privateKey : 'qa-synthetic-only' } },
  () => ({ auth: { me: async () => users }, asServiceRole: { entities } }),
  () => true,
  async (_service, _user, id) => {
    if (id !== company) throw Object.assign(Error('Empresa fuera de la sesión ficticia'), { status: 403 });
  },
  provider,
  TestDate,
);
const invoke = async body => {
  const response = await handler(new Request('https://example.invalid/openBanking', { method: 'POST', body: JSON.stringify(body) }));
  return { status: response.status, ...(await response.json()) };
};
const open = () => invoke({ action: 'create_link', institution_id: `ES:${bank}` });
const finish = (state, extra = {}) => invoke({ action: 'finalize', state, code: 'fake-single-use-code', defer_sync: true, ...extra });
const sync = id => invoke({ action: 'sync', bank_account_id: id, initial_sync: true });

const initial = await open();
const firstAccount = accounts[0];
assert.equal(initial.bank_account_id, firstAccount.id);
assert.equal((await finish('incorrect-state', { bank_account_id: firstAccount.id })).status, 403);
assert.equal((await finish(firstAccount.oauth_state, { company_id: 'other-company' })).status, 403);
assert.equal(exchanges, 0);
const linked = await finish(firstAccount.oauth_state);
assert.deepEqual(linked.accounts, [{ id: firstAccount.id, needs_sync: true }]);
assert.equal(firstAccount.session_id, nextSession);
assert.equal(firstAccount.estado_conexion, 'pendiente');
assert.equal(consents[0].estado, 'activo');
assert.equal((await sync(firstAccount.id)).created, 1);
assert.equal(firstAccount.saldo_disponible, 320);
assert.equal(firstAccount.estado_conexion, 'conectado');
assert.equal((await finish(firstAccount.oauth_state)).replayed, true);
assert.equal(exchanges, 1);

nextSession = 'session-renewed';
firstAccount.provider_identification_hash = 'stable-first-account';
providerAccounts = [bankAccount('uid-renewed', '', 'stable-first-account'), bankAccount('uid-other', 'QA00FAKE0002')];
transactions[0].referencia = 'payment-uid-renewed';
const renew = await invoke({ action: 'renew', bank_account_id: firstAccount.id });
assert.equal(renew.ok, true);
assert.equal(firstAccount.session_id, 'session-fixture');
assert.equal(firstAccount.estado_conexion, 'conectado', 'A new consent keeps a working connection until the exchange succeeds');
assert.equal((await sync(firstAccount.id)).skipped, true);
const secondState = firstAccount.oauth_state;
const renewed = await finish(secondState);
assert.equal(renewed.accounts.length, 2);
assert.equal(firstAccount.session_id, 'session-renewed');
assert.equal(firstAccount.provider_account_id, 'uid-renewed');
assert.equal(accounts.length, 2, 'The same bank account keeps its original id');
const otherAccount = accounts[1];
assert.equal(otherAccount.session_id, nextSession);
assert.equal((await sync(firstAccount.id)).duplicates, 1);
assert.equal((await finish(secondState)).replayed, true);
assert.equal(exchanges, 2);

deniedBalances.add('uid-other');
const failure = await sync(otherAccount.id);
assert.equal(failure.status, 502);
assert.doesNotMatch(failure.error, /provider diagnostics/);
assert.equal(otherAccount.estado_conexion, 'error');
assert.equal(firstAccount.estado_conexion, 'conectado');
const retry = await finish(secondState);
assert.equal(retry.accounts.find(item => item.id === otherAccount.id).needs_sync, true);
assert.equal(exchanges, 2);
deniedBalances.clear();
assert.equal((await sync(otherAccount.id)).created, 1);
assert.equal(otherAccount.estado_conexion, 'conectado');
assert.equal(transactions.length, 2, 'Renewal and retry preserve movement identity');
const snapshot = await invoke({ action: 'treasury_snapshot' });
assert.equal(snapshot.summary.connected_accounts, 2);
assert.equal(snapshot.summary.available_cash_eur, 640);

providerAccounts = [];
await invoke({ action: 'renew', bank_account_id: firstAccount.id });
const empty = await finish(firstAccount.oauth_state);
assert.equal(empty.code, 'no_accessible_accounts');
assert.equal(firstAccount.estado_conexion, 'conectado');
assert.equal(firstAccount.saldo_disponible, 320);
assert.equal(consents.at(-1).estado, 'pendiente');
assert.equal(transactions.length, 2);

nextSession = 'session-resume';
providerAccounts = [bankAccount('uid-c', 'QA00FAKE0003', 'hash-c'), bankAccount('uid-d', 'QA00FAKE0004', 'hash-d')];
await open();
const interruption = accounts.at(-1);
failOnceOnCreate = 'uid-d';
assert.equal((await finish(interruption.oauth_state)).status, 500);
assert.equal(consents.at(-1).estado, 'pendiente');
assert.equal(consents.at(-1).token_referencia, 'session-resume');
assert.equal(exchanges, 4);
assert.equal((await finish(interruption.oauth_state)).status, 503);
clockOffset = 9000;
const resumed = await finish(interruption.oauth_state);
assert.equal(resumed.accounts.length, 2);
assert.equal(accounts.filter(item => item.provider_account_id === 'uid-c').length, 1);
assert.equal(consents.at(-1).estado, 'activo');
assert.equal(exchanges, 4, 'Recovering a saved session never exchanges the authorization code again');
console.log('Open Banking: alta, retorno por estado, renovación, repetición, aislamiento, recuperación parcial y cuenta no habilitada verificados.');
