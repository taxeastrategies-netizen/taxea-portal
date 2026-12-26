import { contractTaxIdKind, exactTaxIdPattern, normalizeContractTaxId } from '../../shared/fiscalIdentity/taxId.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/u;
const SHA = /^[a-f0-9]{64}$/u;
const PRIVATE_ORIGIN = 'https://taxeaportal.com/private-document/';
const STAGING_COMPANY = '__admin_staging__';
const LEASE_MS = 180_000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_IDENTITY_MATCHES = 10;
const MAX_STAGED_VERSIONS = 25;

const MODEL_GROUPS = Object.freeze({
  fiscal_declaraciones: ['036', '037', '210', '232', '347'],
  fiscal_irpf: ['100', '130', '131'],
  fiscal_retenciones: ['111', '115', '123', '180', '190', '193', '216', '296'],
  fiscal_is: ['200', '202', '220', '222'],
  fiscal_iva: ['303', '309', '322', '353', '368', '369', '390'],
  fiscal_intracomunitarias: ['349'],
  fiscal_igic: ['400', '412', '414', '415', '416', '417', '418', '419', '420', '421', '422', '424', '425'],
});
const MODEL_FOLDERS = new Map(Object.entries(MODEL_GROUPS)
  .flatMap(([folder, models]) => models.map(model => [model, folder])));
const UNLINKED_CALENDAR_MODELS = new Set(['100', '220', '222', '232']);
const ANNUAL_MODELS = new Set(['100', '180', '190', '193', '200', '220', '232', '296', '347', '390', '415', '416', '425']);
const NON_PERIODIC = new Set(['036', '037', '309', '400', '412', '414']);
const DISABLED = new Set(['eliminado', 'bloqueado', 'suspendido', 'deleted', 'disabled', 'blocked', 'suspended']);
const compact = input => typeof input === 'string' ? input.trim() : '';

export class TaxDeliveryArchiveError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function assertAdministrator(actor) {
  if (!actor?.id || !['admin', 'super_admin'].includes(actor.role) || [actor, actor.data].some(data => data &&
      (data.isPortalActive === false || data.is_deleted === true || DISABLED.has(compact(data.status).toLowerCase()) ||
        DISABLED.has(compact(data.accountAccessStatus).toLowerCase())))) {
    throw new TaxDeliveryArchiveError('ADMIN_REQUIRED', 403);
  }
}

function nameCanonical(name) {
  return compact(name).normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/gu, ' ');
}

function businessName(name) {
  return name.replace(/ (?:SOCIEDAD LIMITADA(?: UNIPERSONAL)?|SOCIEDAD ANONIMA(?: UNIPERSONAL)?|S ?L ?U|S ?A ?U|S ?L|S ?A)$/u, '');
}

function matchesName(company, providedName, nif) {
  if (typeof providedName !== 'string' || providedName.length > 240) return false;
  const expected = nameCanonical(company.razon_social);
  const extracted = nameCanonical(providedName);
  if (!expected || !extracted) return false;
  if (expected === extracted) return true;
  if (contractTaxIdKind(nif) === 'company') return businessName(expected) === businessName(extracted);
  const tokens = value => value.split(' ').sort().join(' ');
  return tokens(expected) === tokens(extracted);
}

export function normalizeFilingModel(value) {
  const raw = compact(value).normalize('NFKC').toUpperCase().replace(/\s+/gu, ' ');
  if (/^(?:DECLARACION DE )?(?:IRPF|RENTA)$/u.test(raw)) return '100';
  return raw.match(/^(?:MODELO[ _-]+)?(\d{3})(?:[ _-]+IGIC)?$/u)?.[1] || '';
}

export function normalizeFilingPeriod(value) {
  const text = compact(value).normalize('NFKC').toUpperCase().replace(/\s+/gu, '');
  if (['ANUAL', 'A', '0A', 'OA'].includes(text)) return 'ANUAL';
  if (['EVENTO', 'NO_PERIODICO', 'NOPERIODICO', 'OCASIONAL'].includes(text)) return 'EVENTO';
  const quarter = text.match(/^(?:[TQ]([1-4])|([1-4])[TQ])$/u);
  if (quarter) return (quarter[1] || quarter[2]) + 'T';
  const month = text.match(/^M?(0[1-9]|1[0-2])$/u);
  if (month) return month[1];
  const payment = text.match(/^(?:P([1-3])|([1-3])P)$/u);
  if (payment) return 'P' + (payment[1] || payment[2]);
  return '';
}

function filingDate(raw, now) {
  const value = compact(raw);
  const localFormat = value.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/u);
  const iso = localFormat ? `${localFormat[3]}-${localFormat[2]}-${localFormat[1]}` : value;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return '';
  const date = new Date(iso + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso ||
      iso > new Date(now()).toISOString().slice(0, 10)) return '';
  return iso;
}

function normalizeReceipt(value, pattern) {
  if (typeof value !== 'string' || value.length > 80) return '';
  const cleaned = value.normalize('NFKC').toUpperCase().replace(/[\s-]/gu, '');
  return pattern.test(cleaned) ? cleaned : '';
}

function inspectFiling(extracted, now) {
  if (extracted?.esJustificante !== true && extracted?.justificante !== true) return { reason: 'JUSTIFICANTE_REQUIRED' };
  const modelCode = normalizeFilingModel(extracted.modelo);
  const folder = MODEL_FOLDERS.get(modelCode);
  if (!folder) return { reason: 'MODEL_REQUIRED' };
  const year = Number(extracted.anio);
  const currentYear = new Date(now()).getUTCFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > currentYear) return { reason: 'YEAR_REQUIRED' };
  const period = normalizeFilingPeriod(extracted.periodo);
  if (!period || (ANNUAL_MODELS.has(modelCode) && period !== 'ANUAL') ||
      (!ANNUAL_MODELS.has(modelCode) && period === 'ANUAL') ||
      (period === 'EVENTO' && !NON_PERIODIC.has(modelCode)) ||
      ((modelCode === '202' || modelCode === '222') && !/^P[1-3]$/u.test(period))) return { reason: 'PERIOD_REQUIRED' };
  const presented = filingDate(extracted.fechaPresentacion, now);
  if (!presented || Number(presented.slice(0, 4)) < year) return { reason: 'FILING_DATE_REQUIRED' };
  const csv = normalizeReceipt(extracted.csv, /^(?=[A-Z0-9]*\d)[A-Z0-9]{8,40}$/u);
  const receipt = normalizeReceipt(extracted.numeroJustificante ?? extracted.justificante, /^\d{10,30}$/u);
  if (!csv && !receipt) return { reason: 'RECEIPT_NUMBER_REQUIRED' };
  const authority = folder === 'fiscal_igic' ? 'ATC' : 'AEAT';
  return { filing: { modelCode, year, period, filingDate: presented, folder, authority, csv, receipt } };
}

async function getOrNull(entity, id) {
  return entity.get(id).catch(error => {
    if (Number(error?.status ?? error?.response?.status) === 404) return null;
    throw error;
  });
}

function readyPrivatePdf(asset, companyId) {
  return asset?.company_id === companyId && ID.test(asset.id || '') && asset.status === 'ready' &&
    asset.mime_type === 'application/pdf' && SHA.test(asset.sha256 || '') &&
    Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= MAX_FILE_BYTES &&
    asset.storage_provider === 'gcs' && Boolean(asset.generation) &&
    compact(asset.object_name).startsWith('companies/' + companyId + '/');
}

async function inspect({ svc, actor, stagedAssetId, extracted, now }) {
  assertAdministrator(actor);
  if (!ID.test(stagedAssetId || '')) throw new TaxDeliveryArchiveError('STAGED_PDF_UNAVAILABLE', 404);
  const source = await getOrNull(svc.entities.DocumentAsset, stagedAssetId);
  if (!readyPrivatePdf(source, STAGING_COMPANY) || source.id !== stagedAssetId) {
    throw new TaxDeliveryArchiveError('STAGED_PDF_UNAVAILABLE', 404);
  }
  const nif = normalizeContractTaxId(extracted?.nif);
  if (!nif) return { reason: 'INVALID_NIF' };
  const matches = await svc.entities.Company.filter({ nif_cif: { $regex: exactTaxIdPattern(nif) } }, 'id', MAX_IDENTITY_MATCHES);
  if (matches.length >= MAX_IDENTITY_MATCHES) return { reason: 'DUPLICATE_NIF' };
  const candidates = matches.filter(row => row?.activa !== false && ID.test(row.id || '') && normalizeContractTaxId(row.nif_cif) === nif);
  if (candidates.length > 1) return { reason: 'DUPLICATE_NIF' };
  if (!candidates.length) return { reason: 'NO_COMPANY' };
  const [company] = candidates;
  if (!matchesName(company, extracted.nombre, nif)) return { company, reason: 'NAME_MISMATCH' };
  const data = inspectFiling(extracted, now);
  return { company, source, ...data };
}

export async function inspectTaxModelDelivery({ now = Date.now, ...options }) {
  const result = await inspect({ ...options, now });
  const company = result.company ? { id: result.company.id, name: result.company.razon_social || 'Empresa' } : null;
  const summary = result.filing ? summaryOf(result.filing) : undefined;
  return { company, eligible: Boolean(result.filing), reason: result.reason || null, ...(summary ? { summary } : {}) };
}

export async function withTaxDeliveryLock(svc, companyId, callback, { now = Date.now } = {}) {
  if (!ID.test(companyId || '') || companyId === STAGING_COMPANY) throw new TaxDeliveryArchiveError('INVALID_COMPANY');
  const company = svc.entities.Company;
  const token = crypto.randomUUID();
  const acquired = await company.updateMany({
    id: companyId, $or: [
      { tax_model_delivery_lock_token: { $in: ['', null] } },
      { tax_model_delivery_lock_expires_at: { $lte: now() } },
    ],
  }, { $set: { tax_model_delivery_lock_token: token, tax_model_delivery_lock_expires_at: now() + LEASE_MS } });
  if (Number(acquired?.updated) !== 1) throw new TaxDeliveryArchiveError('DELIVERY_BUSY', 409);

  const renew = async () => {
    const updated = await company.updateMany({
      id: companyId, tax_model_delivery_lock_token: token, tax_model_delivery_lock_expires_at: { $gt: now() },
    }, { $set: { tax_model_delivery_lock_expires_at: now() + LEASE_MS } });
    if (Number(updated?.updated) !== 1) throw new TaxDeliveryArchiveError('DELIVERY_BUSY', 409);
  };
  try {
    return await callback(renew);
  } finally {
    await company.updateMany({ id: companyId, tax_model_delivery_lock_token: token }, {
      $set: { tax_model_delivery_lock_token: '', tax_model_delivery_lock_expires_at: 0 },
    }).catch(() => {});
  }
}

const privateReference = assetId => PRIVATE_ORIGIN + assetId;
const summaryOf = ({ modelCode, year, period, filingDate }) => ({ modelCode, year, period, filingDate });

async function digest(text) {
  const binary = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(binary), value => value.toString(16).padStart(2, '0')).join('');
}

async function receiptKeys(filing) {
  const identities = [filing.csv && 'csv:' + filing.csv, filing.receipt && 'receipt:' + filing.receipt].filter(Boolean);
  return Promise.all(identities.map(value => digest(filing.authority + ':' + value)));
}

function sameFiling(document, companyId, filing) {
  return document.company_id === companyId && document.fiscal_document_kind === 'justificante_presentacion' &&
    normalizeFilingModel(document.fiscal_model_code) === filing.modelCode &&
    Number(document.fiscal_year) === filing.year && normalizeFilingPeriod(document.fiscal_period) === filing.period &&
    typeof document.archivo_url === 'string' && document.archivo_url.startsWith(PRIVATE_ORIGIN) &&
    ID.test(document.archivo_url.slice(PRIVATE_ORIGIN.length));
}

async function validateArchivedPdf(svc, companyId, document, expectedHash) {
  const assetId = document.archivo_url.slice(PRIVATE_ORIGIN.length);
  const asset = await getOrNull(svc.entities.DocumentAsset, assetId);
  if (!readyPrivatePdf(asset, companyId) || asset.id !== assetId ||
      (expectedHash && expectedHash !== asset.sha256)) {
    throw new TaxDeliveryArchiveError('PRIVATE_COPY_UNVERIFIED', 409);
  }
  return document;
}

async function findStoredArchive(svc, companyId, source, filing, keys) {
  const documents = svc.entities.Document;
  const rows = await documents.filter({
    $or: [
      { tax_delivery_pdf_sha256: source.sha256 },
      { tax_delivery_receipt_key: { $in: keys } },
      { tax_delivery_receipt_alias: { $in: keys } },
    ],
  }, 'id', 3);
  if (rows.length > 1 || (rows.length === 1 && !sameFiling(rows[0], companyId, filing))) {
    throw new TaxDeliveryArchiveError('DOCUMENT_IDENTITY_CONFLICT', 409);
  }
  if (rows.length === 1) return validateArchivedPdf(svc, companyId, rows[0], rows[0].tax_delivery_pdf_sha256);

  // Earlier versions stored protected PDF references without an archive digest.
  const assets = await svc.entities.DocumentAsset.filter({
    company_id: companyId, sha256: source.sha256, status: 'ready',
  }, 'id', 10);
  if (assets.length >= 10) throw new TaxDeliveryArchiveError('DOCUMENT_IDENTITY_CONFLICT', 409);
  const references = assets.filter(asset => readyPrivatePdf(asset, companyId)).map(asset => privateReference(asset.id));
  if (!references.length) return null;
  const legacy = await documents.filter({ company_id: companyId, archivo_url: { $in: references } }, 'id', 3);
  if (legacy.length > 1 || (legacy.length === 1 && !sameFiling(legacy[0], companyId, filing))) {
    throw new TaxDeliveryArchiveError('DOCUMENT_IDENTITY_CONFLICT', 409);
  }
  return legacy[0] ? validateArchivedPdf(svc, companyId, legacy[0], source.sha256) : null;
}

async function claimStagedTaxPdf(svc, source, companyId, renew) {
  const assets = svc.entities.DocumentAsset;
  const versions = await assets.filter({ company_id: STAGING_COMPANY, sha256: source.sha256 }, 'created_date', MAX_STAGED_VERSIONS);
  if (versions.length >= MAX_STAGED_VERSIONS || !versions.some(version => version.id === source.id)) {
    throw new TaxDeliveryArchiveError('STAGED_PDF_UNAVAILABLE', 409);
  }
  const boundCompanies = versions.map(row => row.tax_delivery_company_id).filter(Boolean);
  if (boundCompanies.some(boundCompany => boundCompany !== companyId)) {
    throw new TaxDeliveryArchiveError('DOCUMENT_IDENTITY_CONFLICT', 409);
  }
  if (boundCompanies.length) return;

  // Idle copies with the same digest share one existing row as their claim.
  // Include older in-progress uploads, so a ready retry cannot steal that row.
  const canonical = versions.filter(row => ['ready', 'uploading'].includes(row.status))
    .sort((a, b) => compact(a.created_date).localeCompare(compact(b.created_date)) || a.id.localeCompare(b.id))[0];
  if (!readyPrivatePdf(canonical, STAGING_COMPANY)) throw new TaxDeliveryArchiveError('DELIVERY_BUSY', 409);
  await renew();
  const claim = await assets.updateMany({
    id: canonical.id, company_id: STAGING_COMPANY, sha256: source.sha256, status: 'ready',
    tax_delivery_company_id: { $in: ['', null, companyId] },
  }, { $set: { tax_delivery_company_id: companyId } });
  if (Number(claim?.updated) !== 1) throw new TaxDeliveryArchiveError('DOCUMENT_IDENTITY_CONFLICT', 409);
}

async function storeArchive({ svc, actor, company, source, filing, batchId, keys, copyStagedAsset, renew }) {
  await claimStagedTaxPdf(svc, source, company.id, renew);
  await renew();
  const copied = await copyStagedAsset(source.id, company.id);
  if (copied?.ok !== true || !ID.test(copied.assetId || '') || copied.file_url !== privateReference(copied.assetId)) {
    throw new TaxDeliveryArchiveError('PRIVATE_COPY_UNVERIFIED', 502);
  }
  const destination = await getOrNull(svc.entities.DocumentAsset, copied.assetId);
  if (!readyPrivatePdf(destination, company.id) || destination.id !== copied.assetId ||
      destination.sha256 !== source.sha256 || destination.size !== source.size) {
    throw new TaxDeliveryArchiveError('PRIVATE_COPY_UNVERIFIED', 502);
  }
  await renew();
  const already = await findStoredArchive(svc, company.id, source, filing, keys);
  if (already) return { document: already, reused: true };
  const { modelCode, year, period, filingDate, folder, authority } = filing;
  let document;
  try {
    document = await svc.entities.Document.create({
      company_id: company.id,
      nombre: `Modelo ${modelCode} - ${period} ${year}.pdf`,
      carpeta: folder,
      archivo_url: copied.file_url,
      tipo_archivo: 'application/pdf',
      anio: year,
      ...(/^[1-4]T$/u.test(period) ? { trimestre: period } : {}),
      estado: 'aprobado',
      etiquetas: ['modelo_' + modelCode, 'presentado', 'taxea'],
      subido_por: actor.email,
      fiscal_model_code: modelCode,
      fiscal_period: period,
      fiscal_year: year,
      fiscal_document_kind: 'justificante_presentacion',
      administracion: authority,
      fiscal_link_status: 'detectado',
      tax_delivery_batch_id: batchId,
      tax_delivery_pdf_sha256: source.sha256,
      tax_delivery_receipt_key: keys[0],
      ...(keys[1] ? { tax_delivery_receipt_alias: keys[1] } : {}),
      tax_delivery_filed_date: filingDate,
    });
  } catch (error) {
    const recovered = await findStoredArchive(svc, company.id, source, filing, keys);
    if (!recovered) throw error;
    return { document: recovered, reused: true };
  }
  if (!document || !ID.test(document.id || '') || !sameFiling(document, company.id, filing)) {
    throw new TaxDeliveryArchiveError('DOCUMENT_SAVE_UNVERIFIED', 502);
  }
  return { document, reused: false };
}

async function linkFiscalDocument({ linked, document, filing, linkDocument, renew }) {
  if (!linkDocument || linked || UNLINKED_CALENDAR_MODELS.has(filing.modelCode)) return null;
  try {
    await renew();
    const result = await linkDocument({
      documentId: document.id, companyId: document.company_id,
      modelCode: filing.modelCode, year: filing.year, period: filing.period, documentKind: 'justificante_presentacion',
    });
    return result?.success === true && result.document?.id === document.id ? null : 'CALENDAR_LINK_PENDING';
  } catch {
    return 'CALENDAR_LINK_PENDING';
  }
}

export async function archiveTaxModelDelivery({
  svc, actor, companyId, stagedAssetId, extracted, confirmed, batchId, copyStagedAsset, linkDocument, renew, now = Date.now,
}) {
  assertAdministrator(actor);
  if (confirmed !== true || !ID.test(batchId || '') || typeof copyStagedAsset !== 'function') {
    throw new TaxDeliveryArchiveError('CONFIRMATION_REQUIRED');
  }
  const execute = async refresh => {
    const current = await inspect({ svc, actor, stagedAssetId, extracted, now });
    if (!current.filing || current.company.id !== companyId) {
      throw new TaxDeliveryArchiveError(current.reason || 'COMPANY_MISMATCH', 409);
    }
    const { company, source, filing } = current;
    const keys = await receiptKeys(filing);
    const existing = await findStoredArchive(svc, companyId, source, filing, keys);
    const { document, reused } = existing ? { document: existing, reused: true } :
      await storeArchive({ svc, actor, company, source, filing, batchId, keys, copyStagedAsset, renew: refresh });
    const warning = await linkFiscalDocument({
      linked: document.fiscal_link_status === 'vinculado',
      document, filing, linkDocument, renew: refresh,
    });
    return { document, reused, warning, summary: { ...summaryOf(filing), documentId: document.id } };
  };
  return typeof renew === 'function' ? execute(renew) : withTaxDeliveryLock(svc, companyId, execute, { now });
}
