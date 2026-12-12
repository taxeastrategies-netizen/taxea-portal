import { createClientFromRequest } from 'npm:@base44/sdk@0.8.53';
import { secrets } from 'base44:runtime';
import { portalOwnerEmailScope, signContractBridgeRequest } from './contractBridgeAuth.mjs';
import {
  PortalContractError, RECORD_ID, authorizeContracts, findAutomaticContractIdentity, findContractIdentity, manualContractMatch, pinContractMatch,
} from './portalContractIdentity.mjs';

const CRM_APP_ID = '6a2b2f4f37eff72355967f1a';
const CRM_BRIDGE_URL = `https://taxea-growth-hub.base44.app/api/apps/${CRM_APP_ID}/functions/onboardingPortalContracts`;
const MEDIA = 'https://media.base44.com';
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_REQUEST_BYTES = 4096;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const FORMAT = { word: '.docx', pdf: '.pdf' };
const status = (reason) => Number(reason?.status ?? reason?.response?.status);
const respond = (data, statusCode = 200) => Response.json(data, { status: statusCode, headers: { 'Cache-Control': 'no-store' } });
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Atlantic/Canary' }).format(new Date());
const isId = (value) => typeof value === 'string' && RECORD_ID.test(value);

async function safeRequest(req) {
  const reader = req.body?.getReader();
  if (!reader) throw new PortalContractError(400, 'INVALID_REQUEST');
  const bytes = new Uint8Array(MAX_REQUEST_BYTES);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) throw new Error('size');
      bytes.set(value, length);
      length += value.length;
    }
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('shape');
    return body;
  } catch {
    throw new PortalContractError(400, 'INVALID_REQUEST');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function bridge(payload) {
  const body = JSON.stringify(payload);
  try {
    const requestHeaders = await signContractBridgeRequest(secrets.get('TAXEA_PORTAL_CONTRACT_BRIDGE_V1'), body);
    const response = await fetch(CRM_BRIDGE_URL, {
      method: 'POST', headers: { 'content-type': 'application/json', ...requestHeaders }, body,
      signal: AbortSignal.timeout(12_000), redirect: 'manual', cache: 'no-store',
    });
    if (response.status === 404) throw new PortalContractError(404, 'CONTRACT_NOT_FOUND');
    if (response.status === 409) throw new PortalContractError(409, 'LINK_CHANGED');
    if (!response.ok) throw new Error('bridge status');
    const data = await response.json();
    if (payload.ownerEmailScope && data?.ownerScopeEnforced !== true) throw new Error('owner scope not acknowledged');
    return data;
  } catch (error) {
    if (error instanceof PortalContractError) throw error;
    throw new PortalContractError(503, 'CONTRACTS_UNAVAILABLE');
  }
}

function cursor(value) {
  if (value == null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 700) throw new PortalContractError(400, 'INVALID_CURSOR');
  return value;
}

function projection(record) {
  const formats = Array.isArray(record.formats)
    ? [...new Set(record.formats.filter(value => Object.hasOwn(FORMAT, value)))] : [];
  return {
    id: record.id,
    signatureDate: DATE.test(record.signatureDate || '') ? record.signatureDate : null,
    startDate: DATE.test(record.startDate || '') ? record.startDate : null,
    createdDate: typeof record.createdDate === 'string' ? record.createdDate.slice(0, 40) : null,
    formats,
  };
}

function downloadGrant(record, format) {
  const url = new URL(record.signedUrl);
  if (url.origin !== MEDIA || !url.pathname.startsWith(`/files/private/${CRM_APP_ID}/`) ||
      !url.search || url.hash || url.username || url.password || record.format !== format ||
      !isId(record.archiveContext) || !isId(record.requestId) || !/^[A-Za-z0-9+/]{43}=$/u.test(record.key || '') ||
      !/^[a-f0-9]{64}$/u.test(record.sha256 || '') || !Number.isSafeInteger(record.size) ||
      record.size < 1 || record.size > MAX_FILE_BYTES || typeof record.name !== 'string' ||
      record.name.length > 190 || /[\x00-\x1f/\\:<>|*?"]/u.test(record.name) ||
      !record.name.toLowerCase().endsWith(FORMAT[format])) throw new Error('invalid grant');
  const { name, size, sha256, key, requestId, archiveContext } = record;
  return { signedUrl: url.href, name, size, sha256, key, requestId, archiveContext, format };
}

async function manualLink(service, auth, input, action) {
  if (!auth.admin) throw new PortalContractError(403, 'COMPANY_ACCESS_DENIED');
  const candidate = await manualContractMatch(service, auth.company, today());
  if (candidate.state !== 'ready') return { state: candidate.state, companyId: auth.company.id };
  const match = await bridge({ action: 'resolve', taxId: candidate.taxId });
  if (!match.matched || !isId(match.clientId) || typeof match.clientName !== 'string') {
    return { state: 'unlinked', companyId: auth.company.id };
  }
  if (action === 'link_candidate') {
    return { state: 'candidate', companyId: auth.company.id, clientId: match.clientId, name: match.clientName.slice(0, 240) };
  }
  if (!isId(input.clientId) || input.clientId !== match.clientId) throw new PortalContractError(409, 'LINK_CHANGED');
  await pinContractMatch(service, auth, candidate.taxId, match);
  return { state: 'matched', companyId: auth.company.id };
}

export default async function portalContractHistory(req) {
  if (req.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(reason => {
      if ([401, 403].includes(status(reason))) return null;
      throw reason;
    });
    if (!user?.id) throw new PortalContractError(401, 'AUTH_REQUIRED');
    const input = await safeRequest(req);
    const service = base44.asServiceRole;
    if (input.action === 'fixtureVerifyOwnerScope') {
      const owner = await service.entities.User.get(user.id);
      if (!['admin', 'super_admin'].includes(user.role) || owner?.id !== user.id || owner?.role !== user.role || owner?.is_verified !== true || user.is_verified !== true) {
        return respond({ code: 'COMPANY_ACCESS_DENIED' }, 403);
      }
      const taxId = 'M0000000L';
      const ownerEmailScope = await portalOwnerEmailScope(secrets.get('TAXEA_PORTAL_CONTRACT_BRIDGE_V1'), taxId, 'portal-proof@example.invalid');
      const result = await bridge({ action: 'list', taxId, ownerEmailScope });
      let deniedAbsent = false;
      try { await bridge({ action: 'download', taxId, ownerEmailScope, format: 'pdf', contractId: 'fixture-nonexistent-approval' }); }
      catch (error) { deniedAbsent = error?.status === 404; }
      return respond({ proof: true, accountVerified: true, acknowledged: result.ownerScopeEnforced === true,
        noContracts: Array.isArray(result.contracts) && result.contracts.length === 0, deniedAbsent });
    }
    const auth = await authorizeContracts(service, user, input.companyId);
    const { action } = input;
    if (['link_candidate', 'link_confirm'].includes(action)) return respond(await manualLink(service, auth, input, action));
    if (!['list', 'download'].includes(action)) throw new PortalContractError(400, 'INVALID_ACTION');

    const date = today();
    const identity = await findContractIdentity(service, auth.company, date);
    const companyId = auth.company.id;
    let scope;
    if (identity.state === 'matched') {
      scope = { taxId: identity.taxId, ...(identity.clientId ? { clientId: identity.clientId } : {}) };
    } else if (identity.state === 'unlinked' && auth.verifiedOwnerEmail) {
      const automatic = await findAutomaticContractIdentity(service, auth, date);
      if (automatic) {
        const ownerEmailScope = await portalOwnerEmailScope(secrets.get('TAXEA_PORTAL_CONTRACT_BRIDGE_V1'), automatic.taxId, automatic.ownerEmail);
        if (ownerEmailScope) scope = { taxId: automatic.taxId, ownerEmailScope };
      }
    }
    if (!scope) {
      if (action === 'download') throw new PortalContractError(404, 'CONTRACT_NOT_FOUND');
      return respond({ companyId, state: identity.state, canLink: auth.admin && identity.state === 'unlinked', contracts: [], nextCursor: null });
    }

    if (action === 'list') {
      const result = await bridge({ action, ...scope, cursor: cursor(input.cursor) });
      if (!Array.isArray(result.contracts) || result.contracts.length > 25) throw new Error('invalid list');
      return respond({
        companyId, state: 'matched', canLink: false,
        contracts: result.contracts.filter(row => isId(row?.id)).map(projection).filter(row => row.formats.length > 0),
        nextCursor: cursor(result.nextCursor) || null,
      });
    }
    const { contractId, format } = input;
    if (!isId(contractId) || typeof format !== 'string' || !Object.hasOwn(FORMAT, format)) throw new PortalContractError(400, 'INVALID_DOWNLOAD');
    const grant = await bridge({ action, ...scope, contractId, format });
    return respond({ companyId, ...downloadGrant(grant, format) });
  } catch (error) {
    if (error instanceof PortalContractError) return respond({ code: error.code }, error.status);
    return respond({ code: 'CONTRACTS_UNAVAILABLE' }, 503);
  }
}
