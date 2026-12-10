import{enabledPortalUser,requirePortalCompany,requirePortalCompanyBatch,portalBoundaryError}from'./portalAccess.generated.mjs';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.46';
import {
  buildInvoicePosting,
  commitJournalEntry,
  ensureBankPostingAccount,
  postBankReconciliation,
  postInvoice,
  updatePostingOperation,
} from './accountingEngine.ts';

const API_ROOT = 'https://api.enablebanking.com';
const DEFAULT_COUNTRY = 'ES';
const REQUESTED_HISTORY_DAYS = 365;
const REQUESTED_ACCESS_DAYS = 90;
const MAX_LIST = 5000;
const MAX_TRANSACTION_PAGES = 20;
const MANUAL_SYNC_COOLDOWN_MS = 15 * 60 * 1000;
const SCHEDULED_SYNC_MIN_AGE_MS = 8 * 60 * 60 * 1000;
const MAX_SCHEDULED_ACCOUNTS = 25;

const clean = (value: unknown, max = 500) => String(value ?? '').trim().slice(0, max);
const asMoney = (value: number) => Math.round(value * 100) / 100;
const isoDate = (date = new Date()) => date.toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function credentials() {
  return {
    applicationId: clean(Deno.env.get('ENABLE_BANKING_APPLICATION_ID'), 200),
    privateKey: String(Deno.env.get('ENABLE_BANKING_PRIVATE_KEY') || '').replace(/\\n/g, '\n').trim(),
  };
}

function providerConfigured() {
  const { applicationId, privateKey } = credentials();
  return Boolean(applicationId && privateKey);
}

function publicError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || 'Error interno');
  return message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [credencial]')
    .replace(/-----BEGIN[\s\S]*?PRIVATE KEY-----/gi, '[clave privada]')
    .slice(0, 700);
}

function base64Url(input: Uint8Array | string) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function pemBytes(pem: string) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const binary = atob(body);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function providerToken() {
  const { applicationId, privateKey } = credentials();
  if (!applicationId || !privateKey) {
    throw Object.assign(new Error('Open Banking aún no está activado. Faltan las credenciales de Enable Banking en Base44.'), { status: 503, code: 'provider_not_configured' });
  }
  try {
    const key = await crypto.subtle.importKey(
      'pkcs8',
      pemBytes(privateKey),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: applicationId }));
    const payload = base64Url(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 }));
    const signingInput = `${header}.${payload}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
    return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
  } catch {
    throw Object.assign(new Error('La clave privada de Enable Banking no tiene un formato PKCS#8 válido.'), { status: 503, code: 'invalid_provider_key' });
  }
}

async function providerRequest(path: string, token: string, options: RequestInit = {}) {
  const response = await fetch(`${API_ROOT}${path}`, {
    signal: AbortSignal.timeout(25000),
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const rawCode = clean(payload?.error, 64).toUpperCase();
    const providerCode = /^[A-Z][A-Z_0-9]+$/.test(rawCode) ? rawCode : '';
    const reason = providerCode ? ` (${providerCode})` : '';
    const error = Object.assign(new Error(`Enable Banking respondió ${response.status}${reason}.`), {
      status: response.status === 429 ? 429 : 502,
      providerStatus: response.status,
      providerCode,
    });
    throw error;
  }
  if (response.status === 204) return null;
  return await response.json();
}

function providerSlug(name: string) {
  const value = name.toUpperCase();
  if (value.includes('REVOLUT')) return 'revolut';
  if (value.includes('WISE')) return 'wise';
  if (value.includes('QONTO')) return 'qonto';
  if (value.includes('BBVA')) return 'bbva';
  if (value.includes('SANTANDER') || value.includes('BSCH')) return 'santander';
  if (value.includes('CAIXA')) return 'caixabank';
  if (value.includes('SABADELL')) return 'sabadell';
  if (value.includes('BANKINTER')) return 'bankinter';
  if (/^ING\b/.test(value)) return 'ing';
  return 'otro';
}

function safeRedirect(raw: unknown) {
  const fallback = new URL('https://taxeaportal.com/finance/treasury');
  try {
    const parsed = new URL(clean(raw, 1000));
    parsed.search = '';
    parsed.hash = '';
    if (parsed.toString() === fallback.toString()) return parsed;
  } catch { /* production fallback */ }
  return fallback;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function exchangeProof(companyId: string, state: string, authorizationId: string, sessionId: string, savedAt: string, proof?: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(credentials().privateKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const payload = encoder.encode(JSON.stringify(['taxea-bank-exchange-v1', companyId, state, authorizationId, sessionId, savedAt]));
  if (proof !== undefined) {
    if (!/^[0-9a-f]{64}$/.test(proof)) return false;
    return await crypto.subtle.verify('HMAC', key, Uint8Array.from(proof.match(/../g) || [], pair => parseInt(pair, 16)), payload);
  }
  const signature = await crypto.subtle.sign('HMAC', key, payload);
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function recoverExchange(token: string, sessionId: string) {
  const session = await providerRequest(`/sessions/${encodeURIComponent(sessionId)}`, token);
  const accountRefs = Array.isArray(session?.accounts_data) ? session.accounts_data : session?.accounts || [];
  const accounts = await Promise.all(accountRefs.map(async (reference: any) => {
    const uid = clean(reference?.uid || reference, 200);
    if (!uid) return null;
    const details = await providerRequest(`/accounts/${encodeURIComponent(uid)}/details`, token).catch(() => null);
    return { ...(typeof reference === 'object' ? reference : {}), ...details, uid };
  }));
  return { ...session, session_id: sessionId, accounts: accounts.filter(Boolean) };
}

function normalizedEmail(value: unknown) {
  return clean(value, 320).toLowerCase();
}

async function assertCompany(base44: any,user: any,requestedCompanyId: unknown){
    const companyId=clean(requestedCompanyId,120)||clean(user.company_id||user.data?.company_id,120);
    await requirePortalCompany(base44.asServiceRole,user,companyId);return companyId;
   }

async function ownedAccount(base44: any, companyId: string, accountId: unknown) {
  const id = clean(accountId, 120);
  if (!id) throw Object.assign(new Error('bank_account_id es obligatorio.'), { status: 400 });
  const account = await base44.asServiceRole.entities.BankAccount.get(id).catch(() => null);
  if (!account || account.company_id !== companyId) {
    throw Object.assign(new Error('Cuenta bancaria no encontrada en la empresa activa.'), { status: 404 });
  }
  return account;
}

async function ownedTransaction(base44: any, companyId: string, transactionId: unknown) {
  const id = clean(transactionId, 120);
  if (!id) throw Object.assign(new Error('bank_transaction_id es obligatorio.'), { status: 400 });
  const transaction = await base44.asServiceRole.entities.BankTransaction.get(id).catch(() => null);
  if (!transaction || transaction.company_id !== companyId) {
    throw Object.assign(new Error('Movimiento bancario no encontrado en la empresa activa.'), { status: 404 });
  }
  return transaction;
}

function accountIban(details: any) {
  return clean(details?.account_id?.iban, 80).replace(/\s/g, '').toUpperCase();
}

function completedAuthorization(account: any, state = clean(account?.oauth_state, 200)) {
  const sessionId = clean(account?.session_id, 200);
  // Starting a consent sets agreement_id to its state. Only the exchange sets it to the new session.
  return Boolean(state && account.oauth_state === state && account.proveedor_integracion === 'enable_banking'
    && account.provider_account_id && sessionId && account.agreement_id === sessionId
    && account.activa !== false && account.estado_conexion !== 'desconectado');
}

function balanceValues(balances: any[]) {
  const availableOrder = ['CLAV', 'ITAV', 'FWAV', 'XPCD', 'CLBD', 'ITBD', 'OPBD'];
  const bookedOrder = ['CLBD', 'ITBD', 'OPBD', 'CLAV', 'ITAV'];
  const find = (order: string[]) => {
    for (const type of order) {
      const match = (balances || []).find(item => item.balance_type === type);
      if (match?.balance_amount?.amount !== undefined) return Number(match.balance_amount.amount) || 0;
    }
    return Number(balances?.[0]?.balance_amount?.amount) || 0;
  };
  return { available: find(availableOrder), booked: find(bookedOrder) };
}

function transactionDescription(transaction: any) {
  return clean(
    (Array.isArray(transaction.remittance_information) ? transaction.remittance_information.join(' · ') : transaction.remittance_information) ||
    transaction.note || transaction.bank_transaction_code?.description || transaction.creditor?.name || transaction.debtor?.name || 'Movimiento bancario',
    500,
  );
}

function categorize(concept: string, type: string) {
  const value = concept.toLowerCase();
  if (/hacienda|aeat|tribut|iva|irpf|igic|seguridad social/.test(value)) return 'impuesto';
  if (/n[oó]mina|salario|sueldo|payroll/.test(value)) return 'nomina';
  if (/comisi[oó]n|mantenimiento cuenta|servicio bancario/.test(value)) return 'comision_bancaria';
  if (/transferencia interna|traspaso|between accounts/.test(value)) return 'transferencia_interna';
  if (/devoluci[oó]n|refund|reembolso/.test(value)) return 'devolucion';
  if (/pr[eé]stamo|hipoteca|leasing|cr[eé]dito/.test(value)) return 'prestamo';
  return type === 'entrada' ? 'ingreso' : 'gasto';
}

async function normalizeTransaction(transaction: any, companyId: string, bankAccountId: string, providerAccountId: string) {
  const amountValue = Number(transaction.transaction_amount?.amount || 0);
  const indicator = clean(transaction.credit_debit_indicator, 10).toUpperCase();
  const signedAmount = indicator === 'DBIT' ? -Math.abs(amountValue) : indicator === 'CRDT' ? Math.abs(amountValue) : amountValue;
  const type = signedAmount >= 0 ? 'entrada' : 'salida';
  const concept = transactionDescription(transaction);
  const providerId = clean(transaction.transaction_id || transaction.entry_reference || transaction.reference_number, 300);
  const operationDate = clean(transaction.booking_date || transaction.transaction_date || transaction.value_date, 30).slice(0, 10) || isoDate();
  const currency = clean(transaction.transaction_amount?.currency, 8) || 'EUR';
  const fallbackIdentity = [providerAccountId, operationDate, signedAmount.toFixed(2), currency, concept, transaction.creditor?.name, transaction.debtor?.name].join('|');
  const transactionKey = await sha256(`${providerAccountId}|${providerId || fallbackIdentity}`);
  const booked = clean(transaction.status, 10).toUpperCase() === 'BOOK';
  return {
    company_id: companyId,
    bank_account_id: bankAccountId,
    fecha_operacion: operationDate,
    fecha_valor: clean(transaction.value_date || transaction.booking_date, 30).slice(0, 10) || operationDate,
    concepto: concept,
    importe: Math.abs(signedAmount),
    tipo: type,
    moneda: currency,
    referencia: providerId || null,
    nombre_contraparte: clean(type === 'salida' ? transaction.creditor?.name : transaction.debtor?.name, 300) || null,
    iban_contraparte: clean(type === 'salida' ? transaction.creditor_account?.iban : transaction.debtor_account?.iban, 80) || null,
    estado_conciliacion: 'sin_conciliar',
    categoria_ia: categorize(concept, type),
    es_demo: false,
    origen_datos: 'open_banking',
    proveedor_transaccion_id: providerId || null,
    clave_transaccion: transactionKey,
    estado_proveedor: booked ? 'booked' : 'pending',
    importado_at: new Date().toISOString(),
  };
}

function sameProviderMovement(left: any, right: any) {
  return left.fecha_operacion === right.fecha_operacion
    && Number(left.importe) === Number(right.importe)
    && left.tipo === right.tipo
    && clean(left.moneda, 8) === clean(right.moneda, 8)
    && clean(left.concepto, 500) === clean(right.concepto, 500);
}

async function upsertTransactions(base44: any, account: any, rows: any[]) {
  const companyTransactions = await base44.asServiceRole.entities.BankTransaction.filter(
    { company_id: account.company_id }, '-fecha_operacion', MAX_LIST,
  );
  const existing = (companyTransactions || []).filter((item: any) => item.bank_account_id === account.id);
  const byKey = new Map(existing.filter((item: any) => item.clave_transaccion).map((item: any) => [item.clave_transaccion, item]));
  const byReference = new Map(existing.filter((item: any) => item.referencia).map((item: any) => [String(item.referencia), item]));
  const companyByProviderId = new Map<string, any[]>();
  for (const item of companyTransactions || []) {
    const providerId = clean(item.proveedor_transaccion_id || item.referencia, 300);
    if (!providerId) continue;
    const matches = companyByProviderId.get(providerId) || [];
    matches.push(item);
    companyByProviderId.set(providerId, matches);
  }
  const additions = [];
  let updated = 0;
  let duplicates = 0;
  for (const row of rows) {
    const found = byKey.get(row.clave_transaccion) || (row.proveedor_transaccion_id ? byReference.get(row.proveedor_transaccion_id) : null);
    if (found) {
      duplicates += 1;
      const changed = found.estado_proveedor !== row.estado_proveedor || found.concepto !== row.concepto || Number(found.importe) !== Number(row.importe);
      if (changed) {
        await base44.asServiceRole.entities.BankTransaction.update(found.id, {
          fecha_operacion: row.fecha_operacion,
          fecha_valor: row.fecha_valor,
          concepto: row.concepto,
          importe: row.importe,
          tipo: row.tipo,
          moneda: row.moneda,
          referencia: row.referencia,
          nombre_contraparte: row.nombre_contraparte,
          iban_contraparte: row.iban_contraparte,
          categoria_ia: found.categoria_ia || row.categoria_ia,
          origen_datos: 'open_banking',
          proveedor_transaccion_id: row.proveedor_transaccion_id,
          clave_transaccion: row.clave_transaccion,
          estado_proveedor: row.estado_proveedor,
          importado_at: row.importado_at,
        });
        updated += 1;
      }
      continue;
    }
    const providerMatches = row.proveedor_transaccion_id ? (companyByProviderId.get(row.proveedor_transaccion_id) || []) : [];
    if (providerMatches.some((item: any) => sameProviderMovement(item, row))) {
      duplicates += 1;
      continue;
    }
    additions.push(row);
    byKey.set(row.clave_transaccion, row);
    if (row.proveedor_transaccion_id) {
      companyByProviderId.set(row.proveedor_transaccion_id, [...providerMatches, row]);
    }
  }
  if (additions.length) await base44.asServiceRole.entities.BankTransaction.bulkCreate(additions);
  return { created: additions.length, updated, duplicates };
}

async function fetchTransactions(token: string, providerAccountId: string, requestedFrom: string) {
  let from = requestedFrom;
  const to = isoDate();
  const load = async () => {
    const rows: any[] = [];
    let continuation = '';
    for (let page = 0; page < MAX_TRANSACTION_PAGES; page += 1) {
      const query = new URLSearchParams({ date_from: from, date_to: to });
      if (continuation) query.set('continuation_key', continuation);
      const result = await providerRequest(`/accounts/${encodeURIComponent(providerAccountId)}/transactions?${query}`, token);
      rows.push(...(result?.transactions || []));
      continuation = clean(result?.continuation_key, 1000);
      if (!continuation) break;
    }
    return rows;
  };
  try {
    return { rows: await load(), from };
  } catch (error: any) {
    if (![400, 422].includes(Number(error?.providerStatus))) throw error;
    const fallback = new Date(Date.now() - 90 * 86400000);
    from = isoDate(fallback);
    return { rows: await load(), from };
  }
}

async function syncProviderAccount(base44: any, token: string, account: any, requestedFrom?: string) {
  if (account.proveedor_integracion !== 'enable_banking') {
    throw Object.assign(new Error('Esta cuenta pertenece a una conexión histórica. Debe reconectarse con el proveedor Open Banking actual.'), { status: 409 });
  }
  const providerAccountId = clean(account.provider_account_id, 200);
  if (!providerAccountId) throw Object.assign(new Error('La cuenta todavía no está autorizada por el banco.'), { status: 409 });
  const requested = clean(requestedFrom, 10) || account.sync_desde || `${new Date().getUTCFullYear()}-01-01`;
  const [details, balanceData, transactionData] = await Promise.all([
    providerRequest(`/accounts/${encodeURIComponent(providerAccountId)}/details`, token),
    providerRequest(`/accounts/${encodeURIComponent(providerAccountId)}/balances`, token),
    fetchTransactions(token, providerAccountId, requested),
  ]);
  const balances = balanceValues(balanceData?.balances || []);
  if (!balanceData?.balances?.some((item: any) => item?.balance_amount?.amount != null && Number.isFinite(Number(item.balance_amount.amount)))) {
    throw Object.assign(new Error('El banco todavía no ha publicado un saldo para esta cuenta. Reintenta la sincronización.'), { status: 502 });
  }
  const normalized = await Promise.all((transactionData.rows || []).map((item: any) => normalizeTransaction(item, account.company_id, account.id, providerAccountId)));
  const result = await upsertTransactions(base44, account, normalized);
  const iban = accountIban(details) || account.iban || '';
  const booked = normalized.filter(item => item.estado_proveedor === 'booked').length;
  const pending = normalized.length - booked;
  await base44.asServiceRole.entities.BankAccount.update(account.id, {
    nombre_banco: account.nombre_banco || clean(details?.account_servicer?.name, 300) || 'Cuenta bancaria',
    iban,
    ultimos_4: iban.slice(-4) || account.ultimos_4 || '',
    titular: clean(details?.name, 300) || account.titular || '',
    provider_identification_hash: clean(details?.identification_hash, 1000) || account.provider_identification_hash || undefined,
    moneda: clean(details?.currency, 8) || account.moneda || 'EUR',
    saldo_disponible: balances.available,
    saldo_contable: balances.booked,
    estado_conexion: 'conectado',
    fecha_ultima_sync: new Date().toISOString(),
    ultimo_error_sync: null,
    sync_desde: transactionData.from,
    dias_historico_disponibles: Math.max(1, Math.ceil((Date.now() - Date.parse(transactionData.from)) / 86400000)),
    origen_datos: 'open_banking',
  });
  return { ...result, balance: balances.available, booked, pending, from: transactionData.from };
}

const RECONCILIATION_STOP_WORDS = new Set([
  'sl', 'slu', 'sa', 'sau', 'sc', 'scp', 'sociedad', 'limitada', 'anonima',
  'grupo', 'servicios', 'service', 'services', 'the', 'de', 'del', 'la', 'las', 'los', 'y',
]);

function normalizeForReconciliation(value: unknown) {
  return clean(value, 1200)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tokensForReconciliation(value: unknown) {
  return clean(value, 1200)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
    .filter(token => token.length >= 4 && !RECONCILIATION_STOP_WORDS.has(token));
}

function reconciliationDayGap(from: unknown, to: unknown) {
  const value = Math.round((Date.parse(clean(to, 30)) - Date.parse(clean(from, 30))) / 86400000);
  return Number.isFinite(value) ? value : null;
}

function expectedTransactionType(invoice: any) {
  const creditNote = Number(invoice.total_factura || 0) < 0;
  return invoice.tipo === 'recibida'
    ? (creditNote ? 'entrada' : 'salida')
    : (creditNote ? 'salida' : 'entrada');
}

function invoiceCounterparty(invoice: any) {
  return invoice.tipo === 'recibida'
    ? { name: invoice.proveedor_nombre || invoice.cliente_nombre, taxId: invoice.proveedor_nif || invoice.cliente_nif }
    : { name: invoice.cliente_nombre || invoice.proveedor_nombre, taxId: invoice.cliente_nif || invoice.proveedor_nif };
}

function reconciliationSignal(invoice: any, transaction: any, contact: any) {
  const bankText = `${transaction.nombre_contraparte || ''} ${transaction.concepto || ''} ${transaction.referencia || ''} ${transaction.iban_contraparte || ''}`;
  const compactBankText = normalizeForReconciliation(bankText);
  const party = invoiceCounterparty(invoice);
  const invoiceNumber = normalizeForReconciliation(invoice.numero_factura);
  const taxIds = [party.taxId, contact?.nif_cif].map(normalizeForReconciliation).filter(value => value.length >= 8);
  const names = [party.name, contact?.razon_social, contact?.nombre].map(value => clean(value, 300)).filter(Boolean);
  const bankTokens = new Set(tokensForReconciliation(bankText));
  const matchedTokens = [...new Set(names.flatMap(tokensForReconciliation).filter(token => bankTokens.has(token)))];
  const numberMatch = invoiceNumber.length >= 4 && compactBankText.includes(invoiceNumber);
  const taxIdMatch = taxIds.some(value => compactBankText.includes(value));
  const fullNameMatch = names.some(value => {
    const normalized = normalizeForReconciliation(value);
    return normalized.length >= 6 && compactBankText.includes(normalized);
  });
  const distinctiveTokenMatch = matchedTokens.some(token => token.length >= 8);
  const partyMatch = fullNameMatch || distinctiveTokenMatch || matchedTokens.length >= 2;
  const score = numberMatch ? 140 : taxIdMatch ? 130 : fullNameMatch ? 110 : distinctiveTokenMatch ? 90 : matchedTokens.length >= 2 ? 80 : 0;
  return {
    strong: numberMatch || taxIdMatch || partyMatch,
    score,
    reason: numberMatch ? 'número de factura' : taxIdMatch ? 'NIF' : fullNameMatch ? 'nombre completo' : distinctiveTokenMatch ? 'nombre distintivo' : matchedTokens.length >= 2 ? 'nombre de contraparte' : '',
  };
}

function paymentVisible(payment: any, operationById: Map<string, any>) {
  if (payment.operation_status && payment.operation_status !== 'committed') return false;
  const operationId = clean(payment.accounting_operation_id, 120);
  return !operationId || operationById.get(operationId)?.status === 'committed';
}

async function reserveAutomaticPayment(base44: any, companyId: string, invoice: any, payload: any) {
  const svc = base44.asServiceRole;
  const existing = await svc.entities.InvoicePayment.filter({ company_id: companyId, invoice_id: invoice.id, idempotency_key: payload.idempotency_key }, 'created_at', 20);
  if (existing?.[0]) return { payment: existing[0], alreadyExisted: true };
  const candidate = await svc.entities.InvoicePayment.create({ ...payload, operation_status: 'preparing' });
  await sleep(50);
  const contenders = await svc.entities.InvoicePayment.filter({ company_id: companyId, invoice_id: invoice.id, idempotency_key: payload.idempotency_key }, 'created_at', 20);
  const winner = [...(contenders || [])].sort((left: any, right: any) => String(left.created_at || left.created_date || '').localeCompare(String(right.created_at || right.created_date || '')) || String(left.id).localeCompare(String(right.id)))[0];
  if (winner?.id !== candidate.id) {
    await svc.entities.InvoicePayment.delete(candidate.id).catch(() => null);
    return { payment: winner, alreadyExisted: true };
  }
  const allReservations = await svc.entities.InvoicePayment.filter({ company_id: companyId, invoice_id: invoice.id }, 'created_at', MAX_LIST);
  const total = asMoney(Math.abs(Number(invoice.total_factura || 0)));
  let accumulated = 0;
  const accepted = new Set<string>();
  for (const reservation of [...(allReservations || [])].sort((left: any, right: any) => String(left.created_at || left.created_date || '').localeCompare(String(right.created_at || right.created_date || '')) || String(left.id).localeCompare(String(right.id)))) {
    const next = asMoney(accumulated + Math.abs(Number(reservation.amount) || 0));
    if (next <= total + 0.01) { accepted.add(reservation.id); accumulated = next; }
  }
  if (!accepted.has(candidate.id)) {
    await svc.entities.InvoicePayment.delete(candidate.id).catch(() => null);
    throw new Error('Otra operación ha reservado ya el importe pendiente de la factura.');
  }
  return { payment: candidate, alreadyExisted: false };
}

async function repairInvoicePaymentTotals(base44: any, companyId: string, invoice: any) {
  const payments = await base44.asServiceRole.entities.InvoicePayment.filter({ company_id: companyId, invoice_id: invoice.id }, '-payment_date', MAX_LIST);
  const operationIds = [...new Set((payments || []).map((payment: any) => clean(payment.accounting_operation_id, 120)).filter(Boolean))];
  const operations = await Promise.all(operationIds.map(id => base44.asServiceRole.entities.AccountingPostingOperation.get(id).catch(() => null)));
  const operationById = new Map(operations.filter(operation => operation?.companyId === companyId).map(operation => [operation.id, operation]));
  const visible = (payments || []).filter((payment: any) => paymentVisible(payment, operationById));
  const total = asMoney(Math.abs(Number(invoice.total_factura || 0)));
  const paid = asMoney(visible.reduce((sum: number, payment: any) => sum + Math.abs(Number(payment.amount || 0)), 0));
  const outstanding = asMoney(Math.max(0, total - paid));
  await base44.asServiceRole.entities.Invoice.update(invoice.id, {
    estado_cobro: outstanding <= 0.01 ? 'cobrada' : paid > 0.01 ? 'parcial' : 'pendiente',
    importe_pagado: paid,
    importe_pendiente: outstanding,
    ultimo_pago_at: visible.sort((left: any, right: any) => String(right.created_at || '').localeCompare(String(left.created_at || '')))[0]?.created_at || null,
  });
  return { paid, outstanding };
}

async function autoReconcileCompany(base44: any, companyId: string, actor: string) {
  const [accounts, transactions, invoices, payments, contacts, postingOperations] = await Promise.all([
    base44.asServiceRole.entities.BankAccount.filter({ company_id: companyId }, '-created_date', MAX_LIST),
    base44.asServiceRole.entities.BankTransaction.filter({ company_id: companyId }, '-fecha_operacion', MAX_LIST),
    base44.asServiceRole.entities.Invoice.filter({ company_id: companyId }, '-fecha_emision', MAX_LIST),
    base44.asServiceRole.entities.InvoicePayment.filter({ company_id: companyId }, '-payment_date', MAX_LIST),
    base44.asServiceRole.entities.Contact.filter({ company_id: companyId }, '-created_date', MAX_LIST),
    base44.asServiceRole.entities.AccountingPostingOperation.filter({ companyId }, '-startedAt', MAX_LIST),
  ]);
  const operationById = new Map((postingOperations || []).map((operation: any) => [operation.id, operation]));
  const activeAccountIds = new Set((accounts || []).filter((account: any) => account.activa !== false).map((account: any) => account.id));
  const paymentsByInvoice = new Map<string, number>();
  for (const payment of (payments || []).filter((item: any) => paymentVisible(item, operationById))) {
    paymentsByInvoice.set(payment.invoice_id, asMoney((paymentsByInvoice.get(payment.invoice_id) || 0) + Math.abs(Number(payment.amount || 0))));
  }
  const contactsByTaxId = new Map<string, any>();
  const contactsByName = new Map<string, any>();
  for (const contact of contacts || []) {
    const taxId = normalizeForReconciliation(contact.nif_cif);
    const names = [contact.razon_social, contact.nombre].map(normalizeForReconciliation).filter(Boolean);
    if (taxId) contactsByTaxId.set(taxId, contact);
    for (const name of names) if (name.length >= 6) contactsByName.set(name, contact);
  }
  const contactForInvoice = (invoice: any) => {
    const party = invoiceCounterparty(invoice);
    const taxId = normalizeForReconciliation(party.taxId);
    const name = normalizeForReconciliation(party.name);
    return (taxId && contactsByTaxId.get(taxId)) || (name && contactsByName.get(name)) || null;
  };
  const eligibleInvoices = (invoices || []).filter((invoice: any) => {
    if (invoice.anulada || invoice.estado_cobro === 'cobrada' || ['FISCAL_ADVISOR_REVIEW_PHASE1', 'FISCAL_POSTING_ERROR'].includes(invoice.accounting_migration_hold_reason)) return false;
    const total = Math.abs(Number(invoice.total_factura || 0));
    invoice.__outstanding = asMoney(Math.max(0, total - (paymentsByInvoice.get(invoice.id) || 0)));
    return invoice.__outstanding > 0.01;
  });
  const availableTransactions = (transactions || []).filter((transaction: any) =>
    activeAccountIds.has(transaction.bank_account_id)
    && transaction.estado_proveedor !== 'pending'
    && !transaction.es_demo
    && !transaction.entidad_id
    && !['duplicada', 'descartada', 'movimiento_interno'].includes(transaction.estado_conciliacion),
  );
  const candidates: any[] = [];
  for (const invoice of eligibleInvoices) {
    const currency = clean(invoice.moneda || 'EUR', 8).toUpperCase();
    const contact = contactForInvoice(invoice);
    for (const transaction of availableTransactions) {
      if (transaction.tipo !== expectedTransactionType(invoice)) continue;
      if (clean(transaction.moneda || 'EUR', 8).toUpperCase() !== currency) continue;
      if (Math.abs(Number(transaction.importe || 0) - invoice.__outstanding) > 0.01) continue;
      const gap = reconciliationDayGap(invoice.fecha_emision || invoice.fecha_operacion, transaction.fecha_operacion);
      if (gap === null || gap < -3 || gap > 90) continue;
      const signal = reconciliationSignal(invoice, transaction, contact);
      if (!signal.strong || signal.score < 80) continue;
      candidates.push({ invoice, transaction, contact, gap, signal, score: signal.score + Math.max(0, 30 - Math.abs(gap)) });
    }
  }
  const byInvoice = new Map<string, any[]>();
  const byTransaction = new Map<string, any[]>();
  for (const candidate of candidates) {
    byInvoice.set(candidate.invoice.id, [...(byInvoice.get(candidate.invoice.id) || []), candidate]);
    byTransaction.set(candidate.transaction.id, [...(byTransaction.get(candidate.transaction.id) || []), candidate]);
  }
  const sorted = (rows: any[]) => rows.slice().sort((left, right) => right.score - left.score || Math.abs(left.gap) - Math.abs(right.gap));
  const safeMatches = candidates.filter(candidate => {
    const invoiceMatches = sorted(byInvoice.get(candidate.invoice.id) || []);
    const transactionMatches = sorted(byTransaction.get(candidate.transaction.id) || []);
    const invoiceUnique = invoiceMatches[0]?.transaction.id === candidate.transaction.id
      && (!invoiceMatches[1] || invoiceMatches[0].score - invoiceMatches[1].score >= 25);
    const transactionUnique = transactionMatches[0]?.invoice.id === candidate.invoice.id
      && (!transactionMatches[1] || transactionMatches[0].score - transactionMatches[1].score >= 25);
    return invoiceUnique && transactionUnique;
  });
  let reconciled = 0;
  let amount = 0;
  let issued = 0;
  let received = 0;
  const issues: any[] = [];
  for (const match of safeMatches) {
    const previousPayment = await base44.asServiceRole.entities.InvoicePayment.filter({
      company_id: companyId,
      invoice_id: match.invoice.id,
      bank_transaction_id: match.transaction.id,
    }, '-created_at', 1);
    if (previousPayment?.[0] && paymentVisible(previousPayment[0], operationById)) continue;
    const currentTransaction = await base44.asServiceRole.entities.BankTransaction.get(match.transaction.id).catch(() => null);
    const currentInvoice = await base44.asServiceRole.entities.Invoice.get(match.invoice.id).catch(() => null);
    if (!currentTransaction || currentTransaction.entidad_id || !currentInvoice || currentInvoice.anulada || currentInvoice.estado_cobro === 'cobrada') continue;
    const currentPayments = await base44.asServiceRole.entities.InvoicePayment.filter({ company_id: companyId, invoice_id: currentInvoice.id }, '-payment_date', MAX_LIST);
    const alreadyPaid = asMoney((currentPayments || []).filter((payment: any) => paymentVisible(payment, operationById)).reduce((sum: number, payment: any) => sum + Math.abs(Number(payment.amount || 0)), 0));
    const currentOutstanding = asMoney(Math.max(0, Math.abs(Number(currentInvoice.total_factura || 0)) - alreadyPaid));
    const paymentAmount = asMoney(Math.abs(Number(currentTransaction.importe || 0)));
    if (currentOutstanding <= 0.01 || Math.abs(currentOutstanding - paymentAmount) > 0.01) continue;
    const now = new Date().toISOString();
    const currency = clean(currentTransaction.moneda || currentInvoice.moneda || 'EUR', 8).toUpperCase();
    const note = `Conciliación automática de alta confianza: importe, sentido, moneda, fecha y ${match.signal.reason}.`;
    let reservation: any;
    try {
      reservation = previousPayment?.[0]
        ? { payment: previousPayment[0], alreadyExisted: true }
        : await reserveAutomaticPayment(base44, companyId, currentInvoice, {
          company_id: companyId, invoice_id: currentInvoice.id, amount: paymentAmount, currency,
          payment_date: currentTransaction.fecha_operacion, method: 'transferencia',
          reference: clean(currentTransaction.referencia || currentTransaction.concepto, 160), notes: note,
          origin: 'bank_reconciliation', bank_transaction_id: currentTransaction.id,
          idempotency_key: `bank:${currentTransaction.id}`, created_at: now, created_by: actor,
        });
    } catch (error) {
      issues.push({ invoice_id: currentInvoice.id, bank_transaction_id: currentTransaction.id, error: publicError(error) });
      continue;
    }
    let bankPosting: any = null;
    try {
      await postInvoice(base44.asServiceRole, companyId, currentInvoice, actor, { status: 'confirmado' });
      const postedInvoice = await base44.asServiceRole.entities.Invoice.get(currentInvoice.id);
      const proposal = await buildInvoicePosting(base44.asServiceRole, companyId, postedInvoice);
      let counterparty = postedInvoice.counterparty_account_id
        ? await base44.asServiceRole.entities.AccountingAccount.get(postedInvoice.counterparty_account_id).catch(() => null)
        : null;
      counterparty = counterparty || proposal.counterparty?.account;
      if (!counterparty || counterparty.companyId !== companyId) throw new Error('No se pudo resolver la subcuenta del cliente o proveedor.');
      const physicalBank = (accounts || []).find((account: any) => account.id === currentTransaction.bank_account_id);
      const bankLedger = await ensureBankPostingAccount(base44.asServiceRole, companyId, physicalBank);
      bankPosting = await postBankReconciliation(base44.asServiceRole, companyId, currentTransaction, bankLedger, counterparty, actor, {
        documentId: currentInvoice.id,
        description: `${currentInvoice.tipo === 'recibida' ? 'Pago' : 'Cobro'} factura ${currentInvoice.numero_factura || ''}`.trim(),
        counterpartyLineType: 'tercero', status: 'confirmado', deferCommit: true,
      });
      if (!bankPosting.operation?.id) throw new Error('No se pudo reservar la unidad contable de conciliación.');
      const stagedPayment = await base44.asServiceRole.entities.InvoicePayment.update(reservation.payment.id, {
        journal_entry_id: bankPosting.entry.id,
        accounting_operation_id: bankPosting.operation.id,
        operation_status: 'preparing',
      });
      await updatePostingOperation(base44.asServiceRole, bankPosting.operation, { paymentId: stagedPayment.id, bankTransactionId: currentTransaction.id, stage: 'linked_records_staged' });
      const committed = await commitJournalEntry(base44.asServiceRole, companyId, bankPosting.entry, actor);
      await base44.asServiceRole.entities.InvoicePayment.update(stagedPayment.id, { journal_entry_id: committed.entry.id, operation_status: 'committed' });
      const committedOperation = await updatePostingOperation(base44.asServiceRole, bankPosting.operation, { status: 'committed', stage: 'bank_link_pending', journalEntryId: committed.entry.id, paymentId: stagedPayment.id, bankTransactionId: currentTransaction.id, committedAt: now, lastError: '' });
      operationById.set(committedOperation.id, committedOperation);
      await repairInvoicePaymentTotals(base44, companyId, currentInvoice);
      await base44.asServiceRole.entities.BankTransaction.update(currentTransaction.id, {
        estado_conciliacion: 'conciliada_auto', confianza_conciliacion: 'alta', entidad_tipo: 'invoice', entidad_id: currentInvoice.id,
        contacto_id: match.contact?.id || currentTransaction.contacto_id || null,
        journal_entry_id: committed.entry.id, accounting_account_id: counterparty.id, accounting_account_code: counterparty.code,
        accounting_operation_id: committedOperation.id, reconciled_at: now, reconciled_by: actor,
        notas: clean(`${currentTransaction.notas ? `${currentTransaction.notas}\n` : ''}${note} Factura ${currentInvoice.numero_factura}.`, 2000),
      });
      await updatePostingOperation(base44.asServiceRole, committedOperation, { stage: 'committed' }).catch(() => null);
      await base44.asServiceRole.entities.InvoiceTimelineEvent.create({
        invoice_id: currentInvoice.id, company_id: companyId, event_type: 'conciliacion_bancaria', event_label: 'Factura conciliada automáticamente',
        event_detail: `${paymentAmount.toFixed(2)} ${currency} · ${clean(currentTransaction.concepto, 120)} · ${match.signal.reason}`,
        created_at: now, created_by: actor, origin: 'automatizacion',
      }).catch(error => console.warn('[openBanking] reconciliation timeline skipped:', publicError(error)));
    } catch (error) {
      await base44.asServiceRole.entities.InvoicePayment.update(reservation.payment.id, { operation_status: 'recovery_required' }).catch(() => null);
      if (bankPosting?.operation) {
        const recoveredOperation = await updatePostingOperation(base44.asServiceRole, bankPosting.operation, { status: 'recovery_required', stage: 'auto_reconciliation_failed', lastError: publicError(error) }).catch(() => null);
        if (recoveredOperation) operationById.set(recoveredOperation.id, recoveredOperation);
      }
      await repairInvoicePaymentTotals(base44, companyId, currentInvoice).catch(() => null);
      issues.push({ invoice_id: currentInvoice.id, bank_transaction_id: currentTransaction.id, error: publicError(error) });
      continue;
    }
    reconciled += 1;
    amount = asMoney(amount + paymentAmount);
    if (currentInvoice.tipo === 'recibida') received += 1;
    else issued += 1;
  }
  return {
    reconciled,
    amount,
    issued,
    received,
    remaining_invoices: Math.max(0, eligibleInvoices.length - reconciled),
    reviewed_invoices: eligibleInvoices.length,
    criteria_version: 'exact-v2-party-evidence',
    issues,
  };
}

function syncAgeMs(account: any) {
  const timestamp = Date.parse(account.fecha_ultima_sync || '');
  return Number.isFinite(timestamp) ? Date.now() - timestamp : Number.POSITIVE_INFINITY;
}

function bankStateAgeMs(account: any) {
  const timestamp = Date.parse(account.updated_date || account.created_date || '');
  return Number.isFinite(timestamp) ? Date.now() - timestamp : Number.POSITIVE_INFINITY;
}

async function createLog(base44: any, account: any, user: any, logType: 'psd2' | 'auto' = 'psd2') {
  return await base44.asServiceRole.entities.BankSyncLog.create({
    company_id: account.company_id,
    bank_account_id: account.id,
    tipo: logType,
    estado: 'en_proceso',
    proveedor_api: 'enable_banking',
    fecha_inicio_sync: isoDate(),
    iniciado_por: user.email,
  });
}

async function syncWithLog(base44: any, token: string, account: any, user: any, from?: string, logType: 'psd2' | 'auto' = 'psd2') {
  const started = Date.now();
  const log = await createLog(base44, account, user, logType);
  await base44.asServiceRole.entities.BankAccount.update(account.id, { estado_conexion: 'sincronizando' });
  try {
    const result = await syncProviderAccount(base44, token, account, from);
    await base44.asServiceRole.entities.BankSyncLog.update(log.id, {
      estado: 'completado',
      movimientos_nuevos: result.created,
      movimientos_duplicados: result.duplicates,
      movimientos_actualizados: result.updated,
      historico_desde: result.from,
      saldo_despues: result.balance,
      fecha_fin_sync: isoDate(),
      duracion_ms: Date.now() - started,
    });
    return result;
  } catch (error) {
    const detail = publicError(error);
    await base44.asServiceRole.entities.BankSyncLog.update(log.id, {
      estado: 'error', error_detalle: detail, fecha_fin_sync: isoDate(), duracion_ms: Date.now() - started,
    }).catch(() => null);
    await base44.asServiceRole.entities.BankAccount.update(account.id, {
      estado_conexion: /expired|revoked|closed|consent|session/i.test(detail) ? 'requiere_renovacion' : 'error',
      ultimo_error_sync: detail,
    }).catch(() => null);
    throw error;
  }
}

function consentExpiry(institution: any) {
  const providerSeconds = Math.max(3600, Number(institution?.maximum_consent_validity) || REQUESTED_ACCESS_DAYS * 86400);
  const seconds = Math.min(REQUESTED_ACCESS_DAYS * 86400, providerSeconds);
  return new Date(Date.now() + seconds * 1000);
}

async function startAuthorization(base44: any, token: string, user: any, companyId: string, institution: any, account: any, body: any, renewal = false) {
  const expiry = consentExpiry(institution);
  const state = crypto.randomUUID();
  const redirect = safeRedirect(body.redirect_url);
  const requestedType = clean(body.psu_type || account.provider_psu_type, 20).toLowerCase();
  const supportedTypes = Array.isArray(institution?.psu_types) ? institution.psu_types : [];
  const psuType = ['business', 'personal'].includes(requestedType) && (!supportedTypes.length || supportedTypes.includes(requestedType))
    ? requestedType
    : supportedTypes.includes('business') ? 'business' : 'personal';
  const authorization = await providerRequest('/auth', token, {
    method: 'POST',
    body: JSON.stringify({
      access: { valid_until: expiry.toISOString(), balances: true, transactions: true },
      aspsp: { name: institution.name, country: institution.country || DEFAULT_COUNTRY },
      state,
      redirect_url: redirect.toString(),
      psu_type: psuType,
    }),
  });
  const keepExistingAccess = renewal && account.estado_conexion === 'conectado' && Boolean(account.session_id && account.provider_account_id);
  await base44.asServiceRole.entities.BankAccount.update(account.id, {
    estado_conexion: keepExistingAccess ? 'conectado' : 'pendiente',
    proveedor_integracion: 'enable_banking',
    institution_id: clean(institution.name, 300),
    requisition_id: keepExistingAccess ? account.requisition_id : clean(authorization.authorization_id, 200),
    agreement_id: state,
    authorization_id: clean(authorization.authorization_id, 200),
    oauth_state: state,
    fecha_consentimiento_expira: account.provider_account_id ? account.fecha_consentimiento_expira : isoDate(expiry),
    ultimo_error_sync: null,
    activa: true,
  });
  await base44.asServiceRole.entities.BankConsent.create({
    company_id: companyId,
    bank_account_id: account.id,
    proveedor: 'enable_banking',
    tipo_conexion: 'psd2',
    estado: 'pendiente',
    permisos: ['saldos', 'datos de cuenta', 'movimientos'],
    fecha_consentimiento: new Date().toISOString(),
    fecha_expiracion: isoDate(expiry),
    token_referencia: clean(authorization.authorization_id, 200),
    requisition_id: clean(authorization.authorization_id, 200),
    agreement_id: state,
    institution_id: clean(institution.name, 300),
    nota_auditoria: `${renewal ? 'Renovación' : 'Consentimiento'} PSD2 iniciado por ${user.email}.`,
  });
  return Response.json({
    ok: true,
    link: authorization.url,
    bank_account_id: account.id,
    authorization_id: authorization.authorization_id,
    history_days: REQUESTED_HISTORY_DAYS,
    renewal,
  });
}

Deno.serve(async (request) => {
  let userAuthenticated=false;
  try {
    if(request.method!=='POST')return Response.json({error:'Método no permitido.'},{status:405});
    const base44 = createClientFromRequest(request);
    const user = await base44.auth.me().catch(() => null);
    if (!user?.id) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    userAuthenticated=true;
    if(!enabledPortalUser(user))return Response.json({error:'Acceso suspendido.'},{status:403});
    const body = await request.json().catch(() => ({}));
    const action = clean(body.action, 80) || 'scheduled_sync_all';

    if (action === 'status') {
      return Response.json({
        ok: true,
        configured: providerConfigured(),
        provider: 'Enable Banking',
        country: DEFAULT_COUNTRY,
        requested_history_days: REQUESTED_HISTORY_DAYS,
        requested_access_days: REQUESTED_ACCESS_DAYS,
        automatic_sync_hours: SCHEDULED_SYNC_MIN_AGE_MS / 3600000,
        credential_names: ['ENABLE_BANKING_APPLICATION_ID', 'ENABLE_BANKING_PRIVATE_KEY'],
        production_requires_contract: true,
      });
    }

    if (action === 'scheduled_sync_all') {
      const isAdmin = user.role === 'admin' || user.role === 'super_admin';
      if (!isAdmin) return Response.json({ error: 'Solo una automatización administrativa puede ejecutar la sincronización global.' }, { status: 403 });
      if (!providerConfigured()) return Response.json({ ok: true, skipped: true, reason: 'provider_not_configured', processed: 0 });
      const token = await providerToken();
      const allAccounts = await base44.asServiceRole.entities.BankAccount.filter({ origen_datos: 'open_banking', activa: true }, 'fecha_ultima_sync', MAX_LIST);
      const eligibleAccounts = (allAccounts || [])
        .filter((account: any) => account.proveedor_integracion === 'enable_banking' && account.provider_account_id)
        .filter((account: any) => ['conectado', 'error'].includes(account.estado_conexion)
          ? syncAgeMs(account) >= SCHEDULED_SYNC_MIN_AGE_MS
          : (account.estado_conexion === 'pendiente' && completedAuthorization(account) && bankStateAgeMs(account) >= 120000)
            || (account.estado_conexion === 'sincronizando' && bankStateAgeMs(account) >= 600000));
      const eligible = eligibleAccounts.slice(0, MAX_SCHEDULED_ACCOUNTS);
      const summary = { processed: 0, created: 0, updated: 0, failed: 0 };
      for (const account of eligible) {
        try {
          const result = await syncWithLog(base44, token, account, user, account.sync_desde, 'auto');
          summary.processed += 1;
          summary.created += Number(result.created || 0);
          summary.updated += Number(result.updated || 0);
        } catch {
          summary.processed += 1;
          summary.failed += 1;
        }
        await sleep(350);
      }
      const reconciliations = [];
      for (const companyId of [...new Set(eligible.map((account: any) => account.company_id))]) {
        reconciliations.push({ company_id: companyId, ...(await autoReconcileCompany(base44, companyId, 'Conciliación automática Taxea')) });
      }
      return Response.json({ ok: true, ...summary, reconciliations, eligible_remaining: Math.max(0, eligibleAccounts.length - eligible.length), min_account_age_hours: SCHEDULED_SYNC_MIN_AGE_MS / 3600000 });
    }

    const companyId = await assertCompany(base44, user, body.company_id);

    if (action === 'classify_transaction') {
      const transaction = await ownedTransaction(base44, companyId, body.bank_transaction_id);
      if (transaction.estado_conciliacion === 'duplicada') {
        return Response.json({ error: 'Un movimiento duplicado no puede reclasificarse.' }, { status: 409 });
      }
      if (transaction.entidad_id) {
        return Response.json({ error: 'El movimiento ya está conciliado con un documento.' }, { status: 409 });
      }
      const status = clean(body.status, 40);
      if (!['movimiento_interno', 'descartada'].includes(status)) {
        return Response.json({ error: 'Clasificación bancaria no válida.' }, { status: 400 });
      }
      await base44.asServiceRole.entities.BankTransaction.update(transaction.id, {
        estado_conciliacion: status,
        ...(status === 'movimiento_interno' ? { categoria_ia: 'transferencia_interna' } : {}),
        notas: `${clean(transaction.notas, 1500)}${transaction.notas ? '\n' : ''}${status === 'movimiento_interno' ? 'Marcado como movimiento interno' : 'Descartado de conciliación'} por ${user.email}.`,
      });
      return Response.json({ ok: true, transaction_id: transaction.id, status });
    }

    if (action === 'accounting_options') {
      const transaction = await ownedTransaction(base44, companyId, body.bank_transaction_id);
      const [accountingAccounts, bankAccounts] = await Promise.all([
        base44.asServiceRole.entities.AccountingAccount.filter({ companyId }, 'code', MAX_LIST),
        base44.asServiceRole.entities.BankAccount.filter({ company_id: companyId }, '-created_date', MAX_LIST),
      ]);
      const sourceBank = (bankAccounts || []).find((account: any) => account.id === transaction.bank_account_id);
      const accounts = (accountingAccounts || [])
        .filter((account: any) => account.status !== 'inactiva' && /^\d{8}$/.test(account.code || '') && /^[1-7]/.test(account.code || ''))
        .map((account: any) => ({ id: account.id, code: account.code, name: account.name, type: account.type }));
      const bankLedgerAccounts = accounts.filter((account: any) => account.type === 'banco' && /^57[23]\d{5}$/.test(account.code));
      const recommended = sourceBank?.accounting_account_id
        || (clean(transaction.moneda || 'EUR', 8).toUpperCase() === 'EUR' && bankLedgerAccounts.length === 1 ? bankLedgerAccounts[0].id : '');
      return Response.json({
        ok: true,
        accounts,
        bank_accounts: bankLedgerAccounts,
        recommended_bank_account_id: recommended,
        transaction_currency: clean(transaction.moneda || 'EUR', 8).toUpperCase(),
      });
    }

    if (action === 'reconcile_accounting_account') {
      const transaction = await ownedTransaction(base44, companyId, body.bank_transaction_id);
      if (transaction.es_demo) return Response.json({ error: 'No se puede contabilizar un movimiento de demostración.' }, { status: 409 });
      if (transaction.estado_proveedor === 'pending') return Response.json({ error: 'El movimiento aún está pendiente en el banco.' }, { status: 409 });
      if (transaction.entidad_id) return Response.json({ error: 'El movimiento ya está conciliado.' }, { status: 409 });
      if (!['sin_conciliar', 'sugerida_ia', 'revisar'].includes(transaction.estado_conciliacion)) {
        return Response.json({ error: 'El movimiento no está disponible para conciliación.' }, { status: 409 });
      }
      const accountId = clean(body.accounting_account_id, 120);
      const bankLedgerId = clean(body.bank_accounting_account_id, 120);
      const [counterpartyAccount, bankLedger, sourceBankAccount] = await Promise.all([
        base44.asServiceRole.entities.AccountingAccount.get(accountId).catch(() => null),
        base44.asServiceRole.entities.AccountingAccount.get(bankLedgerId).catch(() => null),
        base44.asServiceRole.entities.BankAccount.get(transaction.bank_account_id).catch(() => null),
      ]);
      if (!counterpartyAccount || counterpartyAccount.companyId !== companyId || counterpartyAccount.status === 'inactiva') {
        return Response.json({ error: 'La cuenta de contrapartida no es válida para esta empresa.' }, { status: 409 });
      }
      if (!bankLedger || bankLedger.companyId !== companyId || bankLedger.status === 'inactiva' || bankLedger.type !== 'banco' || !/^57[23]\d{5}$/.test(bankLedger.code || '')) {
        return Response.json({ error: 'La cuenta contable bancaria no es válida.' }, { status: 409 });
      }
      if (!sourceBankAccount || sourceBankAccount.company_id !== companyId) {
        return Response.json({ error: 'La cuenta bancaria de origen no pertenece a la empresa.' }, { status: 409 });
      }
      if (clean(transaction.moneda || 'EUR', 8).toUpperCase() !== 'EUR' && /euros?/i.test(bankLedger.name || '')) {
        return Response.json({ error: 'Selecciona una subcuenta bancaria específica para la divisa del movimiento.' }, { status: 409 });
      }
      const posting = await postBankReconciliation(
        base44.asServiceRole,
        companyId,
        transaction,
        bankLedger,
        counterpartyAccount,
        user.email,
        {
          documentId: transaction.id,
          description: clean(body.description, 500) || clean(transaction.concepto, 500) || 'Conciliación bancaria',
          counterpartyLineType: counterpartyAccount.type === 'ingreso' ? 'ingreso' : counterpartyAccount.type === 'gasto' ? 'gasto' : 'ajuste',
          status: 'confirmado',
          deferCommit: true,
        },
      );
      if (!posting.operation?.id) return Response.json({ error: 'No se pudo reservar la unidad contable de conciliación.' }, { status: 409 });
      const now = new Date().toISOString();
      try {
        const committed = await commitJournalEntry(base44.asServiceRole, companyId, posting.entry, user.email);
        const committedOperation = await updatePostingOperation(base44.asServiceRole, posting.operation, { status: 'committed', stage: 'bank_link_pending', journalEntryId: committed.entry.id, bankTransactionId: transaction.id, committedAt: now, lastError: '' });
        await base44.asServiceRole.entities.BankAccount.update(sourceBankAccount.id, { accounting_account_id: bankLedger.id, accounting_account_code: bankLedger.code });
        await base44.asServiceRole.entities.BankTransaction.update(transaction.id, {
          estado_conciliacion: 'conciliada_manual',
          confianza_conciliacion: 'alta',
          entidad_tipo: 'accounting_account',
          entidad_id: counterpartyAccount.id,
          journal_entry_id: committed.entry.id,
          accounting_account_id: counterpartyAccount.id,
          accounting_account_code: counterpartyAccount.code,
          accounting_operation_id: committedOperation.id,
          reconciled_at: now,
          reconciled_by: user.email,
          notas: `${clean(transaction.notas, 1400)}${transaction.notas ? '\n' : ''}Conciliado con ${counterpartyAccount.code} ${counterpartyAccount.name} por ${user.email}.`,
        });
        await updatePostingOperation(base44.asServiceRole, committedOperation, { stage: 'committed' }).catch(() => null);
        return Response.json({ ok: true, transaction_id: transaction.id, journal_entry: committed.entry, account: { id: counterpartyAccount.id, code: counterpartyAccount.code, name: counterpartyAccount.name } });
      } catch (error) {
        await updatePostingOperation(base44.asServiceRole, posting.operation, { status: 'recovery_required', stage: 'bank_link_failed', lastError: publicError(error) }).catch(() => null);
        throw error;
      }
    }

    if (action === 'treasury_snapshot') {
      const [accounts, transactions] = await Promise.all([
        base44.asServiceRole.entities.BankAccount.filter({ company_id: companyId }, '-created_date', MAX_LIST),
        base44.asServiceRole.entities.BankTransaction.filter({ company_id: companyId }, '-fecha_operacion', MAX_LIST),
      ]);
      const activeAccounts = (accounts || []).filter((account: any) => account.activa !== false);
      const activeAccountIds = new Set(activeAccounts.map((account: any) => account.id));
      const visibleTransactions = (transactions || []).filter((transaction: any) =>
        transaction.estado_conciliacion !== 'duplicada' && activeAccountIds.has(transaction.bank_account_id),
      );
      const safeAccounts = activeAccounts.map((account: any) => {
        const { authorization_id: _authorizationId, oauth_state: _oauthState, session_id: _sessionId, provider_identification_hash: _accountHash, ...safe } = account;
        return { ...safe, autorizacion_completada: completedAuthorization(account) };
      });
      const booked = visibleTransactions.filter((transaction: any) => transaction.estado_proveedor !== 'pending');
      const connected = activeAccounts.filter((account: any) => account.estado_conexion === 'conectado');
      const euroAccounts = connected.filter((account: any) => clean(account.moneda, 8).toUpperCase() === 'EUR');
      const reconciliationStates = new Set(['conciliada_auto', 'conciliada_manual']);
      const resolvedStates = new Set(['conciliada_auto', 'conciliada_manual', 'descartada', 'movimiento_interno']);
      const cashMovements = booked.filter((transaction: any) =>
        transaction.categoria_ia !== 'transferencia_interna' && transaction.estado_conciliacion !== 'movimiento_interno',
      );
      return Response.json({
        ok: true,
        accounts: safeAccounts,
        transactions: visibleTransactions,
        summary: {
          connected_accounts: connected.length,
          available_cash_eur: asMoney(euroAccounts.reduce((sum: number, account: any) => sum + Number(account.saldo_disponible || 0), 0)),
          reconciled_transactions: booked.filter((transaction: any) => reconciliationStates.has(transaction.estado_conciliacion)).length,
          unreconciled_transactions: booked.filter((transaction: any) => !resolvedStates.has(transaction.estado_conciliacion)).length,
          inflows: asMoney(cashMovements.filter((transaction: any) => transaction.tipo === 'entrada').reduce((sum: number, transaction: any) => sum + Number(transaction.importe || 0), 0)),
          outflows: asMoney(cashMovements.filter((transaction: any) => transaction.tipo === 'salida').reduce((sum: number, transaction: any) => sum + Number(transaction.importe || 0), 0)),
          last_sync: connected.map((account: any) => account.fecha_ultima_sync).filter(Boolean).sort().at(-1) || null,
        },
      });
    }

    if (action === 'auto_reconcile') {
      const result = await autoReconcileCompany(base44, companyId, user.full_name || user.email || 'Usuario');
      return Response.json({ ok: true, ...result });
    }

    if (action === 'create_csv_account') {
      const bankName = clean(body.nombre_banco, 160);
      const iban = clean(body.iban, 50).replace(/\s+/g, '').toUpperCase();
      const holder = clean(body.titular, 180);
      const openingBalance = Number(body.saldo_inicial || 0);
      if (!bankName) return Response.json({ error: 'Indica el nombre del banco.' }, { status: 400 });
      if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return Response.json({ error: 'El IBAN no tiene un formato válido.' }, { status: 400 });
      if (!Number.isFinite(openingBalance)) return Response.json({ error: 'El saldo inicial no es válido.' }, { status: 400 });
      const existing = iban
        ? (await base44.asServiceRole.entities.BankAccount.filter({ company_id: companyId, iban }, '-created_date', 10)).find((item: any) => item.activa !== false)
        : null;
      if (existing) return Response.json({ ok: true, already_exists: true, account: existing });
      const account = await base44.asServiceRole.entities.BankAccount.create({
        company_id: companyId,
        nombre_banco: bankName,
        proveedor: 'otro',
        tipo_banco: 'otro',
        iban,
        ultimos_4: iban.slice(-4),
        titular: holder,
        moneda: 'EUR',
        saldo_disponible: openingBalance,
        saldo_contable: openingBalance,
        estado_conexion: 'pendiente',
        origen_datos: 'csv',
        activa: true,
        notas: `Cuenta CSV creada por ${user.email}. Pendiente de importar y validar movimientos.`,
      });
      return Response.json({ ok: true, already_exists: false, account });
    }

    if (action === 'create_treasury_event') {
      const type = clean(body.tipo, 40);
      const concept = clean(body.concepto, 300);
      const amount = Number(body.importe);
      const expectedDate = clean(body.fecha_prevista, 10);
      const priority = clean(body.prioridad, 30) || 'normal';
      if (!['cobro_previsto','pago_previsto','transferencia_interna','impuesto','nomina','cuota_prestamo','inversion','retirada_socio','otro'].includes(type)) return Response.json({ error: 'Tipo de previsión no admitido.' }, { status: 400 });
      if (!concept) return Response.json({ error: 'Indica el concepto de la previsión.' }, { status: 400 });
      if (!Number.isFinite(amount) || amount <= 0) return Response.json({ error: 'El importe previsto debe ser mayor que cero.' }, { status: 400 });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expectedDate)) return Response.json({ error: 'La fecha prevista no es válida.' }, { status: 400 });
      if (!['urgente','normal','diferible','estrategico'].includes(priority)) return Response.json({ error: 'Prioridad no admitida.' }, { status: 400 });
      const bankAccountId = clean(body.bank_account_id, 120);
      if (bankAccountId) await ownedAccount(base44, companyId, bankAccountId);
      const event = await base44.asServiceRole.entities.TreasuryEvent.create({ company_id: companyId, tipo: type, concepto: concept, importe: amount, fecha_prevista: expectedDate, prioridad: priority, recurrente: body.recurrente === true, bank_account_id: bankAccountId, moneda: 'EUR', estado: 'pendiente', notas: `Previsión creada por ${user.email}.` });
      return Response.json({ ok: true, event });
    }

    const token = await providerToken();

    if (action === 'institutions') {
      const country = /^[A-Z]{2}$/.test(clean(body.country, 2).toUpperCase()) ? clean(body.country, 2).toUpperCase() : DEFAULT_COUNTRY;
      const result = await providerRequest(`/aspsps?country=${country}&service=AIS`, token);
      const institutions = (result?.aspsps || []).map((item: any) => ({
        id: `${item.country || country}:${item.name}`,
        name: item.name,
        country: item.country || country,
        bic: item.bic || '',
        logo: item.logo || item.group?.logo || '',
        transaction_total_days: null,
        max_access_valid_for_days: Math.max(1, Math.floor((Number(item.maximum_consent_validity) || REQUESTED_ACCESS_DAYS * 86400) / 86400)),
        psu_types: item.psu_types || [],
        beta: Boolean(item.beta),
      })).sort((a: any, b: any) => a.name.localeCompare(b.name, 'es'));
      return Response.json({ ok: true, institutions });
    }

    if (action === 'create_link') {
      const institutionId = clean(body.institution_id, 500);
      if (!institutionId) return Response.json({ error: 'Selecciona un banco.' }, { status: 400 });
      const [country, ...nameParts] = institutionId.split(':');
      const bankName = nameParts.join(':');
      const result = await providerRequest(`/aspsps?country=${encodeURIComponent(country || DEFAULT_COUNTRY)}&service=AIS`, token);
      const institution = (result?.aspsps || []).find((item: any) => item.name === bankName && item.country === country);
      if (!institution) return Response.json({ error: 'El banco seleccionado ya no figura disponible en el proveedor.' }, { status: 409 });
      const institutionName = clean(institution.name, 300);
      const previousAttempts = await base44.asServiceRole.entities.BankAccount.filter({
        company_id: companyId,
        proveedor_integracion: 'enable_banking',
        institution_id: institutionName,
      }, '-created_date', 20);
      let account = (previousAttempts || []).find((item: any) => item.estado_conexion === 'error' && !item.provider_account_id);
      if (!account) {
        account = await base44.asServiceRole.entities.BankAccount.create({
          company_id: companyId,
          nombre_banco: institutionName || 'Banco',
          tipo_banco: providerSlug(institution.name) === 'revolut' ? 'neobanco' : 'tradicional',
          proveedor: providerSlug(institution.name),
          moneda: 'EUR',
          saldo_disponible: 0,
          saldo_contable: 0,
          estado_conexion: 'pendiente',
          proveedor_integracion: 'enable_banking',
          institution_id: institutionName,
          origen_datos: 'open_banking',
          sync_desde: `${new Date().getUTCFullYear()}-01-01`,
          dias_historico_disponibles: REQUESTED_HISTORY_DAYS,
          permisos_concedidos: ['saldos', 'datos de cuenta', 'movimientos'],
        });
      }
      try {
        return await startAuthorization(base44, token, user, companyId, institution, account, body, false);
      } catch (error) {
        await base44.asServiceRole.entities.BankAccount.update(account.id, { estado_conexion: 'error', ultimo_error_sync: publicError(error) }).catch(() => null);
        throw error;
      }
    }

    if (action === 'renew') {
      const account = await ownedAccount(base44, companyId, body.bank_account_id);
      const bankName = clean(account.institution_id || account.nombre_banco, 300);
      const result = await providerRequest(`/aspsps?country=${DEFAULT_COUNTRY}&service=AIS`, token);
      const institution = (result?.aspsps || []).find((item: any) => item.name === bankName);
      if (!institution) return Response.json({ error: 'El banco ya no figura disponible. Inicia una conexión nueva desde el catálogo.' }, { status: 409 });
      return await startAuthorization(base44, token, user, companyId, institution, account, body, true);
    }

    if (action === 'finalize') {
      const code = clean(body.code, 2000);
      const returnedState = clean(body.state, 200);
      if (!code || !returnedState) return Response.json({ error: 'El banco no devolvió una autorización completa. Reintenta la conexión.' }, { status: 409 });
      const bankAccounts = base44.asServiceRole.entities.BankAccount;
      const findByState = () => bankAccounts.filter({
        company_id: companyId, oauth_state: returnedState, proveedor_integracion: 'enable_banking',
      }, '-created_date', 100);
      let placeholder = body.bank_account_id
        ? await ownedAccount(base44, companyId, body.bank_account_id)
        : null;
      if (!placeholder) {
        const matches = await findByState();
        placeholder = matches?.[0] || null;
      }
      if (!placeholder) {
        return Response.json({ error: 'No se encontró la autorización bancaria pendiente. Reintenta la conexión.' }, { status: 404 });
      }
      if (placeholder.proveedor_integracion !== 'enable_banking') {
        return Response.json({ error: 'Esta autorización pertenece al proveedor anterior. Vuelve a conectar el banco.' }, { status: 409 });
      }
      const expectedState = clean(placeholder.oauth_state || placeholder.agreement_id, 200);
      if (returnedState !== expectedState) return Response.json({ error: 'La respuesta bancaria no coincide con la última autorización de esta cuenta.' }, { status: 403 });
      const authorizationId = clean(placeholder.authorization_id || placeholder.requisition_id, 200);
      const getConsents = () => base44.asServiceRole.entities.BankConsent.filter({ company_id: companyId, requisition_id: authorizationId }, '-created_date', 20);
      const finalizedResponse = async (waitAttempts = 1) => {
        for (let attempt = 0; attempt < waitAttempts; attempt += 1) {
          if (attempt > 0) await sleep(250);
          const linked = (await findByState() || []).filter((item: any) => completedAuthorization(item, returnedState));
          const consents = linked.length ? await getConsents() : [];
          if (linked.length && consents?.some((consent: any) =>
            consent.estado === 'activo' && linked.some((item: any) => item.session_id === consent.agreement_id))) {
            return {
              ok: true,
              replayed: true,
              session_status: linked.every((item: any) => item.estado_conexion === 'conectado') ? 'AUTHORIZED' : 'PROCESSING',
              accounts: linked.map((item: any) => ({
                id: item.id, created: 0, updated: 0, duplicates: 0,
                needs_sync: ['pendiente', 'error'].includes(item.estado_conexion),
                sync_failed: ['requiere_renovacion', 'sincronizando'].includes(item.estado_conexion),
              })),
            };
          }
        }
        return null;
      };
      const alreadyFinalized = await finalizedResponse();
      if (alreadyFinalized) return Response.json(alreadyFinalized);
      const consents = await getConsents();
      const pending = consents?.find((consent: any) => consent.estado === 'pendiente' && consent.agreement_id === returnedState);
      if (!pending) {
        return Response.json({ error: 'No se encontró el consentimiento pendiente. Reintenta la conexión desde Tesorería.' }, { status: 409 });
      }
      if (pending.bank_account_id !== placeholder.id) {
        placeholder = await ownedAccount(base44, companyId, pending.bank_account_id);
        if (placeholder.oauth_state !== returnedState || placeholder.authorization_id !== authorizationId) {
          return Response.json({ error: 'El consentimiento ya no corresponde a la autorización de esta cuenta.' }, { status: 409 });
        }
      }
      let session;
      const recoveredSessionId = clean(pending.token_referencia, 200);
      const savedAt = clean(pending.exchange_saved_at, 40);
      const proof = clean(pending.exchange_proof, 64);
      const recovering = recoveredSessionId && savedAt && proof && await exchangeProof(companyId, returnedState, authorizationId, recoveredSessionId, savedAt, proof);
      if (recovering) {
        if (Date.now() - Date.parse(savedAt) < 8000) {
          return Response.json({ error: 'Taxea todavía está guardando la autorización bancaria. Reintenta en unos segundos.' }, { status: 503 });
        }
        session = await recoverExchange(token, recoveredSessionId);
      } else {
        try {
          session = await providerRequest('/sessions', token, { method: 'POST', body: JSON.stringify({ code }) });
        } catch (error: any) {
          if (error?.providerCode === 'WRONG_SESSION_STATUS') {
            const replay = await finalizedResponse(20);
            if (replay) return Response.json(replay);
          }
          throw error;
        }
      }
      const sessionId = clean(session.session_id, 200);
      const seenUids = new Set<string>();
      const providerAccounts = (Array.isArray(session?.accounts) ? session.accounts : []).filter((item: any) => {
        const uid = clean(item?.uid, 200);
        if (!uid || seenUids.has(uid)) return false;
        seenUids.add(uid);
        return true;
      });
      if (!sessionId || !providerAccounts.length) {
        const message = 'La autorización terminó, pero Enable Banking no devolvió cuentas accesibles. Comprueba qué cuentas seleccionaste. Si sigue ocurriendo, el administrador debe revisar la habilitación de producción para cuentas de clientes.';
        await bankAccounts.update(placeholder.id, {
          estado_conexion: placeholder.estado_conexion === 'conectado' ? 'conectado' : placeholder.provider_account_id ? 'requiere_renovacion' : 'error',
          ultimo_error_sync: message,
        });
        console.warn('[openBanking] session finalized without accessible accounts');
        return Response.json({ error: message, code: 'no_accessible_accounts' }, { status: 409 });
      }
      if (!recovering) {
        const exchangedAt = new Date().toISOString();
        await base44.asServiceRole.entities.BankConsent.update(pending.id, {
          token_referencia: sessionId,
          exchange_saved_at: exchangedAt,
          exchange_proof: await exchangeProof(companyId, returnedState, authorizationId, sessionId, exchangedAt),
        });
      }
      const expires = new Date(session?.access?.valid_until || Date.now() + REQUESTED_ACCESS_DAYS * 86400000);
      const expiresOn = Number.isFinite(expires.getTime()) ? isoDate(expires) : isoDate(consentExpiry(null));
      const sessionPsuType = clean(session?.psu_type, 20).toLowerCase();
      const existingCompanyAccounts = await bankAccounts.filter({
        company_id: companyId, proveedor_integracion: 'enable_banking',
      }, '-created_date', MAX_LIST);
      const placeholderWasFresh = !clean(placeholder.provider_account_id, 200);
      const usedAccountIds = new Set<string>();
      const accounts = [];
      for (let index = 0; index < providerAccounts.length; index += 1) {
        const providerItem = providerAccounts[index];
        const providerAccountId = clean(providerItem.uid, 200);
        const accountHash = clean(providerItem.identification_hash, 1000);
        const knownHashes = new Set([accountHash, ...(Array.isArray(providerItem.identification_hashes) ? providerItem.identification_hashes.map((hash: unknown) => clean(hash, 1000)) : [])].filter(Boolean));
        const iban = accountIban(providerItem);
        const providerCurrency = clean(providerItem.currency, 8).toUpperCase();
        let account = (existingCompanyAccounts || []).find((item: any) =>
          !usedAccountIds.has(item.id) && clean(item.provider_account_id, 200) === providerAccountId,
        ) || null;
        if (!account && knownHashes.size) {
          const matches = (existingCompanyAccounts || []).filter((item: any) =>
            !usedAccountIds.has(item.id) && knownHashes.has(item.provider_identification_hash)
            && (!providerCurrency || clean(item.moneda, 8).toUpperCase() === providerCurrency));
          if (matches.length === 1) account = matches[0];
        }
        if (!account && iban) {
          const matches = (existingCompanyAccounts || []).filter((item: any) =>
            !usedAccountIds.has(item.id)
            && clean(item.iban, 80).replace(/\s/g, '').toUpperCase() === iban
            && (!providerCurrency || clean(item.moneda, 8).toUpperCase() === providerCurrency),
          );
          if (matches.length === 1) account = matches[0];
        }
        if (!account && placeholderWasFresh && !usedAccountIds.has(placeholder.id)) account = placeholder;
        const binding = {
          nombre_banco: clean(session?.aspsp?.name, 300) || account?.nombre_banco || placeholder.nombre_banco,
          iban: iban || account?.iban || '',
          ultimos_4: iban.slice(-4) || account?.ultimos_4 || '',
          titular: clean(providerItem.name, 300) || account?.titular || '',
          moneda: providerCurrency || account?.moneda || 'EUR',
          estado_conexion: 'pendiente',
          proveedor_integracion: 'enable_banking',
          requisition_id: sessionId,
          agreement_id: sessionId,
          authorization_id: authorizationId,
          session_id: sessionId,
          oauth_state: returnedState,
          provider_account_id: providerAccountId,
          provider_identification_hash: accountHash || account?.provider_identification_hash || undefined,
          provider_psu_type: ['personal', 'business'].includes(sessionPsuType) ? sessionPsuType : account?.provider_psu_type || undefined,
          fecha_consentimiento_expira: expiresOn,
          ultimo_error_sync: null,
          activa: true,
        };
        if (!account) {
          account = await bankAccounts.create({
            ...binding,
            company_id: companyId,
            tipo_banco: placeholder.tipo_banco || 'tradicional',
            proveedor: placeholder.proveedor || 'otro',
            saldo_disponible: 0,
            saldo_contable: 0,
            institution_id: clean(session?.aspsp?.name, 300) || placeholder.institution_id,
            origen_datos: 'open_banking',
            sync_desde: placeholder.sync_desde,
            permisos_concedidos: placeholder.permisos_concedidos || ['saldos', 'datos de cuenta', 'movimientos'],
          });
        } else {
          await bankAccounts.update(account.id, binding);
        }
        usedAccountIds.add(account.id);
        accounts.push({ ...account, ...binding });
      }
      if (placeholderWasFresh && !usedAccountIds.has(placeholder.id)) {
        await bankAccounts.update(placeholder.id, {
          estado_conexion: 'desconectado',
          activa: false,
          notas: `${clean(placeholder.notas, 1200)}${placeholder.notas ? '\n' : ''}Registro provisional sustituido por una cuenta bancaria ya existente durante la autorización.`,
        });
      } else if (!usedAccountIds.has(placeholder.id)) {
        await bankAccounts.update(placeholder.id, {
          estado_conexion: placeholder.estado_conexion === 'conectado' ? 'conectado' : 'requiere_renovacion',
          ultimo_error_sync: 'La cuenta original no se incluyó en la nueva autorización bancaria.',
        });
      }
      await base44.asServiceRole.entities.BankConsent.update(pending.id, {
        estado: 'activo',
        token_referencia: sessionId,
        agreement_id: sessionId,
        fecha_expiracion: expiresOn,
        exchange_proof: '',
        nota_auditoria: `Consentimiento PSD2 activo. Autorizado por ${user.email}.`,
      });
      if (body.defer_sync === true) {
        return Response.json({ ok: true, session_status: 'PROCESSING', accounts: accounts.map(account => ({ id: account.id, needs_sync: true })) });
      }
      const results = [];
      for (const account of accounts) {
        try {
          const result = await syncWithLog(base44, token, account, user, account.sync_desde);
          results.push({ id: account.id, ...result, sync_failed: false });
        } catch {
          results.push({ id: account.id, needs_sync: true, sync_failed: true });
        }
      }
      const autoReconciliation = await autoReconcileCompany(base44, companyId, user.full_name || user.email || 'Usuario').catch(() => null);
      return Response.json({ ok: true, accounts: results, session_status: results.some(item => item.sync_failed) ? 'PROCESSING' : 'AUTHORIZED', auto_reconciliation: autoReconciliation });
    }

    if (action === 'sync') {
      const account = await ownedAccount(base44, companyId, body.bank_account_id);
      if (account.activa === false || ['requiere_renovacion', 'desconectado'].includes(account.estado_conexion)
        || (account.estado_conexion === 'pendiente' && !completedAuthorization(account))) {
        return Response.json({ error: 'Completa o renueva la autorización del banco antes de sincronizar.' }, { status: 409 });
      }
      if (account.estado_conexion === 'sincronizando' && bankStateAgeMs(account) < 600000) {
        return Response.json({ error: 'Esta cuenta ya se está sincronizando. Espera a que termine la descarga.' }, { status: 409 });
      }
      const ageMs = syncAgeMs(account);
      if (!body.force && account.estado_conexion === 'conectado' && ageMs < MANUAL_SYNC_COOLDOWN_MS) {
        return Response.json({ ok: true, skipped: true, reason: 'recently_synced', created: 0, updated: 0, next_sync_at: new Date(Date.now() + (MANUAL_SYNC_COOLDOWN_MS - ageMs)).toISOString() });
      }
      const result = await syncWithLog(base44, token, account, user, account.sync_desde || `${new Date().getUTCFullYear()}-01-01`);
      const autoReconciliation = body.initial_sync === true ? null
        : await autoReconcileCompany(base44, companyId, user.full_name || user.email || 'Usuario').catch(() => null);
      return Response.json({ ok: true, ...result, auto_reconciliation: autoReconciliation });
    }

    if (action === 'disconnect') {
      const account = await ownedAccount(base44, companyId, body.bank_account_id);
      const sessionId = account.proveedor_integracion === 'enable_banking' ? clean(account.session_id || account.requisition_id, 200) : '';
      if (sessionId) {
        await providerRequest(`/sessions/${encodeURIComponent(sessionId)}`, token, { method: 'DELETE' }).catch(error => console.warn('[openBanking] remote revoke failed:', publicError(error)));
      }
      const linked = sessionId
        ? await base44.asServiceRole.entities.BankAccount.filter({ company_id: companyId, requisition_id: sessionId }, '-created_date', 50)
        : [account];
      for (const linkedAccount of linked || [account]) {
        await base44.asServiceRole.entities.BankAccount.update(linkedAccount.id, { estado_conexion: 'desconectado', activa: false });
      }
      const consents = sessionId
        ? await base44.asServiceRole.entities.BankConsent.filter({ company_id: companyId, agreement_id: sessionId }, '-created_date', 100)
        : await base44.asServiceRole.entities.BankConsent.filter({ company_id: companyId, bank_account_id: account.id }, '-created_date', 100);
      for (const consent of consents || []) {
        await base44.asServiceRole.entities.BankConsent.update(consent.id, {
          estado: 'revocado',
          revocado_por: user.email,
          fecha_revocacion: new Date().toISOString(),
          motivo_revocacion: clean(body.reason, 300) || 'Revocado por el usuario desde Taxea.',
        });
      }
      return Response.json({ ok: true, accounts_disconnected: linked?.length || 1, consents_revoked: consents?.length || 0 });
    }

    return Response.json({ error: 'Acción no soportada.' }, { status: 400 });
  } catch (error: any) {
    if(!userAuthenticated)return Response.json({error:'Unauthorized'},{status:401});
    console.error('[openBanking]', publicError(error));
    return Response.json({ error: publicError(error), code: error?.code || null }, { status: Number(error?.status) || 500 });
  }
});
