import { exactTaxIdPattern, normalizeContractTaxId } from './contractClientIdentity.mjs';

export const RECORD_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const DEACTIVATED = new Set(['eliminado', 'bloqueado', 'suspendido', 'deleted', 'disabled', 'blocked', 'suspended']);
const ADMIN = new Set(['admin', 'super_admin']);
const ADVISOR = new Set(['advisor', 'asesor']);
const EXTERNAL_LINK_SOURCE = 'administracion';
const normalizedText = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';

export class PortalContractError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const exactTaxId = normalizeContractTaxId;

function taxIdQuery(key) {
  return { $regex: exactTaxIdPattern(key) };
}

function enabled(user) {
  return !!user?.id && ![user, user.data].some(state => state && (
    state.isPortalActive === false || state.is_deleted === true ||
    DEACTIVATED.has(normalizedText(state.status)) || DEACTIVATED.has(normalizedText(state.accountAccessStatus))
  ));
}

async function getOrNull(entity, id) {
  return entity.get(id).catch(error => {
    if (Number(error?.status ?? error?.response?.status) === 404) return null;
    throw error;
  });
}

export async function authorizeContracts(service, user, companyId) {
  if (!user?.id) throw new PortalContractError(401, 'AUTH_REQUIRED');
  if (typeof companyId !== 'string' || !RECORD_ID.test(companyId)) throw new PortalContractError(400, 'INVALID_COMPANY');
  const [stored, company] = await Promise.all([
    getOrNull(service.entities.User, user.id), getOrNull(service.entities.Company, companyId),
  ]);
  const email = normalizedText(user.email);
  if (!enabled(user) || !enabled(stored) || stored.id !== user.id || !email || email !== normalizedText(stored.email) ||
      !company || company.id !== companyId || company.activa === false) {
    throw new PortalContractError(403, 'COMPANY_ACCESS_DENIED');
  }
  const role = normalizedText(stored.role);
  const admin = ADMIN.has(role) && ADMIN.has(normalizedText(user.role));
  const owner = normalizedText(company.owner_email) === email;
  const assigned = Array.isArray(company.usuarios_autorizados) && company.usuarios_autorizados.some(value => normalizedText(value) === email);
  const own = !ADVISOR.has(role) && (stored.data?.company_id || stored.company_id) === companyId;
  if (!admin && !owner && !assigned && !own) throw new PortalContractError(403, 'COMPANY_ACCESS_DENIED');
  const verifiedOwnerEmail = owner && role === 'user' && normalizedText(user.role) === 'user' &&
    user.is_verified === true && stored.is_verified === true &&
    user.is_service !== true && stored.is_service !== true && user.disabled !== true && stored.disabled !== true
    ? email : '';
  return { company, admin, userId: stored.id, verifiedOwnerEmail };
}

function currentProfile(profile, today) {
  return profile?.active === true && typeof profile.effectiveFrom === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/u.test(profile.effectiveFrom) && profile.effectiveFrom <= today;
}

function reviewedProfile(profile, today) {
  return currentProfile(profile, today) && profile.profileStatus === 'validado_asesor' &&
    Boolean(normalizedText(profile.reviewedBy)) && Number.isFinite(Date.parse(profile.reviewedAt));
}

function matchedLink(row) {
  return row?.source === EXTERNAL_LINK_SOURCE && row.active === true &&
    String(row.tax_id) === exactTaxId(row.tax_id) && RECORD_ID.test(row.crm_client_id || '');
}

async function withoutDuplicateIdentity(service, companyId, taxId, today) {
  const [profiles, links] = await Promise.all([
    service.entities.FiscalProfile.filter({ active: true, profileStatus: 'validado_asesor', taxId: taxIdQuery(taxId) }, 'id', 10),
    service.entities.PortalContractLink.filter({ active: true, tax_id: taxId }, 'id', 3),
  ]);
  if (profiles.length >= 10 || links.length >= 3) return false;
  return !profiles.some(row => row.company_id !== companyId && reviewedProfile(row, today) && exactTaxId(row.taxId) === taxId)
    && !links.some(row => row.company_id !== companyId && matchedLink(row));
}

export async function findContractIdentity(service, company, today) {
  const [profiles, links] = await Promise.all([
    service.entities.FiscalProfile.filter({ company_id: company.id, active: true }, 'id', 20),
    service.entities.PortalContractLink.filter({ company_id: company.id, active: true }, 'id', 2),
  ]);
  const current = profiles.filter(row => row.company_id === company.id && currentProfile(row, today));
  const link = links.length === 1 && matchedLink(links[0]) ? links[0] : null;
  if (profiles.length >= 20 || current.length > 1 || (links.length && !link)) return { state: 'review' };
  const authoritative = current.length === 1 && reviewedProfile(current[0], today) ? exactTaxId(current[0].taxId) : '';
  const taxId = link?.tax_id || authoritative;
  if (!taxId) return { state: 'unlinked' };
  if (taxId !== exactTaxId(company.nif_cif) || (authoritative && authoritative !== taxId)
      || !await withoutDuplicateIdentity(service, company.id, taxId, today)) return { state: 'review' };
  return { state: 'matched', taxId, ...(link ? { clientId: link.crm_client_id } : {}) };
}

export async function findAutomaticContractIdentity(service, auth, today) {
  const { company, verifiedOwnerEmail } = auth;
  const taxId = exactTaxId(company.nif_cif);
  if (!verifiedOwnerEmail || !taxId || company.activa !== true) return null;
  const escapedEmail = verifiedOwnerEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const companies = await service.entities.Company.filter({
    activa: true,
    owner_email: { $regex: `^\\s*${escapedEmail}\\s*$`, $options: 'i' },
    nif_cif: taxIdQuery(taxId),
  }, 'id', 3);
  if (companies.length !== 1 || companies[0].id !== company.id ||
      normalizedText(companies[0].owner_email) !== verifiedOwnerEmail ||
      exactTaxId(companies[0].nif_cif) !== taxId ||
      !await withoutDuplicateIdentity(service, company.id, taxId, today)) return null;
  return { taxId, ownerEmail: verifiedOwnerEmail };
}

export async function manualContractMatch(service, company, today) {
  const state = await findContractIdentity(service, company, today);
  const taxId = exactTaxId(company.nif_cif);
  if (state.state !== 'unlinked' || !taxId || !await withoutDuplicateIdentity(service, company.id, taxId, today)) {
    return { taxId: '', state: state.state === 'matched' ? 'matched' : 'review' };
  }
  return { taxId, state: 'ready' };
}

export async function pinContractMatch(service, auth, taxId, match) {
  const entity = service.entities.PortalContractLink;
  const now = new Date();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Atlantic/Canary' }).format(now);
  const current = await manualContractMatch(service, auth.company, today);
  if (current.state !== 'ready' || current.taxId !== taxId) throw new PortalContractError(409, 'LINK_CHANGED');
  const saved = await entity.create({
    company_id: auth.company.id, crm_client_id: match.clientId, tax_id: taxId,
    linked_by_user_id: auth.userId, linked_at: now.toISOString(),
    source: EXTERNAL_LINK_SOURCE, active: true,
  });
  const state = await findContractIdentity(service, auth.company, today);
  if (state.state !== 'matched' || state.clientId !== match.clientId) {
    if (saved?.id) await entity.update(saved.id, { active: false });
    throw new PortalContractError(409, 'LINK_CHANGED');
  }
}
