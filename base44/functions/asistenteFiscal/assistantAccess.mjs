import { PublicDomainError } from './publicServiceError.mjs';

const isSuspended = data => data?.is_deleted === true || data?.isPortalActive === false ||
  ['eliminado', 'bloqueado', 'suspendido'].includes(String(data?.status || '').trim().toLowerCase()) ||
  ['disabled', 'deleted', 'blocked', 'suspended'].includes(String(data?.accountAccessStatus || '').trim().toLowerCase());
const emailKey = value => String(value || '').trim().toLowerCase();
export const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export async function fiscalActor(base44) {
  const user = await base44.auth.me().catch(() => null);
  if (!validId(user?.id)) throw new PublicDomainError('Inicia sesión para consultar al asistente.', 401);
  if ([user, user.data].some(isSuspended)) throw new PublicDomainError('Acceso suspendido.', 403);
  return { user, admin: ['admin', 'super_admin'].includes(user.role), entities: base44.asServiceRole.entities };
}

async function hasPersistedCompanyAssignment(actor, companyId) {
  if (actor.user.role !== 'user' || typeof actor.entities.User?.get !== 'function') return false;
  const stored = await actor.entities.User.get(actor.user.id).catch(() => null);
  if (stored?.id !== actor.user.id || (stored.role && stored.role !== 'user') ||
      !emailKey(stored.email) || emailKey(stored.email) !== emailKey(actor.user.email) ||
      [stored, stored.data].some(isSuspended)) return false;
  return (stored.data?.company_id || stored.company_id) === companyId;
}

export async function requireCompany(actor, companyId, { fromDetector = false } = {}) {
  if (!validId(companyId)) throw new PublicDomainError('Selecciona una empresa.', 400);
  const company = await actor.entities.Company.get(companyId).catch(() => null);
  if (!company || (company.activa === false && (fromDetector || !actor.admin))) {
    throw new PublicDomainError('Empresa no disponible.', 404);
  }
  if (actor.admin) return company;
  const email = emailKey(actor.user.email);
  const authorized = Array.isArray(company.usuarios_autorizados) ? company.usuarios_autorizados : [];
  const member = email && (email === emailKey(company.owner_email) || authorized.some(value => email === emailKey(value)));
  if (member || (fromDetector && company.id === companyId && await hasPersistedCompanyAssignment(actor, companyId))) return company;
  throw new PublicDomainError('Empresa no disponible.', 404);
}

export async function recordForActor(actor, consultationId, companyId) {
  if (!validId(consultationId)) throw new PublicDomainError('Consulta no disponible.', 404);
  const record = await actor.entities.AIConsulta.get(consultationId).catch(() => null);
  if (!record || record.company_id !== companyId || record.solicitante_id !== actor.user.id) {
    throw new PublicDomainError('Consulta no disponible.', 404);
  }
  return record;
}
