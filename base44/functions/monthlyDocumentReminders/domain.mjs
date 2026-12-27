import { normalizeContractTaxId } from '../../shared/fiscalIdentity/taxId.mjs';

const companyForms = new Map([
  ['sociedad_limitada', 'B'],
  ['sociedad_anonima', 'A'],
]);
const corporatePrefixes = new Set(['A', 'B', 'C', 'D']);
const customerRole = 'user';
const disabledStatuses = new Set([
  'pendiente', 'suspendido', 'bloqueado', 'eliminado', 'inactivo',
  'pending', 'suspended', 'blocked', 'deleted', 'disabled', 'inactive',
]);
const months = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const canary = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Atlantic/Canary',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const civilDatePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const instantPattern = /^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i;

const lower = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const isId = value => typeof value === 'string' && idPattern.test(value);
const padMonth = value => String(value).padStart(2, '0');

function validCivilDate(iso) {
  if (!civilDatePattern.test(iso)) return false;
  const date = new Date(`${iso}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso;
}

export function canaryDate(value = new Date()) {
  if (typeof value === 'string') {
    if (civilDatePattern.test(value)) return validCivilDate(value) ? value : null;
    if (!instantPattern.test(value) || !validCivilDate(value.slice(0, 10))) return null;
  } else if (!(value instanceof Date)) {
    return null;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(canary.formatToParts(date).map(({ type, value: part }) => [type, part]));
  const iso = `${parts.year}-${parts.month}-${parts.day}`;
  return validCivilDate(iso) ? iso : null;
}

export function normalizeMailbox(value) {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) return '';
  const mailbox = value.trim().toLowerCase();
  if (mailbox.length > 254) return '';
  const [local, domain, extra] = mailbox.split('@');
  if (extra !== undefined || !local || !domain || local.length > 64 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) ||
      local.startsWith('.') || local.endsWith('.') || local.includes('..')) return '';
  const labels = domain.split('.');
  if (labels.length < 2 || !/^[a-z][a-z0-9-]+$/.test(labels.at(-1)) ||
      !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return '';
  return mailbox;
}

function activeCompany(company) {
  return isId(company?.id) && company.activa !== false;
}

function profileMatchesCompany(profile, companyId) {
  return profile?.company_id === companyId && profile.active === true &&
    profile.profileStatus === 'validado_asesor';
}

export function isMercantileCompany(company, profile) {
  if (!activeCompany(company)) return false;
  const taxId = normalizeContractTaxId(company.nif_cif);
  const prefix = taxId.at(0);
  if (!corporatePrefixes.has(prefix)) return false;

  const fiscalForm = lower(company.regimen_fiscal);
  const expectedPrefix = companyForms.get(fiscalForm);
  const reviewedProfile = profileMatchesCompany(profile, company.id);
  const profileTaxId = reviewedProfile ? normalizeContractTaxId(profile.taxId) : '';
  const verifiedSociety = reviewedProfile && profile.entityType === 'sociedad' && profileTaxId === taxId;

  // An explicit capital form must agree with the tax ID and any confirmed fiscal profile.
  if (expectedPrefix) return prefix === expectedPrefix && (!reviewedProfile || verifiedSociety);

  // The official NIF distinguishes general and limited partnerships from civil societies,
  // associations, communities and other legal entities. A reviewed matching profile is required
  // when the company selector does not record an exact capital-company form.
  return (!fiscalForm || fiscalForm === 'otro') && verifiedSociety;
}

function isActiveClient(user) {
  if (!isId(user?.id) || user.role !== customerRole || !normalizeMailbox(user.email)) return false;
  const states = [user, user.data].filter(Boolean);
  if (states.some(data => data.isPortalActive === false || data.is_deleted === true ||
      disabledStatuses.has(lower(data.status)) || disabledStatuses.has(lower(data.accountAccessStatus)))) return false;
  return states.some(data => data.isPortalActive === true || ['activo', 'active'].includes(lower(data.status)));
}

export function activeCompanyUsers(company, users) {
  if (!activeCompany(company) || !Array.isArray(users)) return [];
  const authorized = new Set([
    company.owner_email,
    ...(Array.isArray(company.usuarios_autorizados) ? company.usuarios_autorizados : []),
  ].map(normalizeMailbox).filter(Boolean));
  const clients = new Map();
  for (const user of users) {
    if (!isActiveClient(user) || !authorized.has(normalizeMailbox(user.email))) continue;
    const assigned = [user.company_id, user.data?.company_id].filter(Boolean);
    if (assigned.length && assigned.every(companyId => companyId === company.id)) clients.set(user.id, user);
  }
  return [...clients.values()];
}

export function getReminderRecipient(company) {
  return activeCompany(company) ? normalizeMailbox(company.email) : '';
}

export function getMonthlyReminder(today, company, profile) {
  const iso = canaryDate(today);
  if (!iso || !activeCompany(company)) return null;
  const [year, month, day] = iso.split('-').map(Number);
  if (day < 3) return null;

  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const currentMonth = `${year}-${padMonth(month)}`;
  const quarterClosure = previousMonth % 3 === 0;
  return {
    period: `${previousYear}-${padMonth(previousMonth)}`,
    monthLabel: `${months[previousMonth - 1]} de ${previousYear}`,
    quarterLabel: quarterClosure ? `${previousMonth / 3}T de ${previousYear}` : null,
    reviewCutoff: quarterClosure ? `${currentMonth}-08` : null,
    target: quarterClosure ? `${currentMonth}-15` : null,
    includeBank: isMercantileCompany(company, profile),
    cutoffPassed: quarterClosure && day > 8,
    targetReached: quarterClosure && day >= 15,
  };
}
