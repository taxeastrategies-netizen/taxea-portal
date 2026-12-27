import { buildExpenseGuide } from './catalog.mjs';
import { currentExpenseProfile } from './profile.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const actions = new Set(['overview', 'generate', 'set_manual_pdf']);
const administrators = new Set(['admin', 'super_admin']);
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });
const fail = (error, status) => json({ ok: false, error }, status);
const lower = value => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const isValidId = value => typeof value === 'string' && ID.test(value);
export const httpStatus = error => Number(error?.response?.status ?? error?.status ?? 0);

async function retryRead(operation) {
  const backoff = [350, 800, 1500];
  for (const delay of backoff) {
    try {
      return await operation();
    } catch (error) {
      if (httpStatus(error) !== 429) throw error;
      const wrapper = error?.response?.headers ?? error?.headers;
      const retryAfter = wrapper?.get?.('retry-after') ?? wrapper?.['retry-after'];
      const minimum = Number.isFinite(Number(retryAfter)) ? Math.min(Number(retryAfter) * 1000, 2500) : 0;
      const jitter = Math.floor(Math.random() * 150);
      await new Promise(resolve => setTimeout(resolve, Math.max(minimum, delay) + jitter));
    }
  }
  return operation();
}

const isDisabled = user => [user, user?.data].some(data => data && (
  data.is_deleted === true || data.isPortalActive === false ||
  ['eliminado', 'bloqueado', 'suspendido', 'deleted', 'blocked', 'disabled', 'suspended']
    .some(state => state === lower(data.status) || state === lower(data.accountAccessStatus))
));

function canOpenCompany(company, user, admin) {
  if (!company || company.activa === false) return false;
  const email = lower(user.email);
  const authorized = Array.isArray(company.usuarios_autorizados) ? company.usuarios_autorizados : [];
  return admin || Boolean(email && [company.owner_email, ...authorized].some(value => lower(value) === email));
}

function optionalRecord(entity, id) {
  return retryRead(() => entity.get(id)).catch(error => {
    if (httpStatus(error) === 404) return null;
    throw error;
  });
}

function isPrivatePdf(asset, companyId, assetId) {
  return asset?.id === assetId && asset.company_id === companyId && asset.status === 'ready' &&
    asset.mime_type === 'application/pdf' && asset.storage_provider === 'gcs' && Boolean(asset.generation) &&
    /^[a-f0-9]{64}$/.test(asset.sha256 || '') && Number.isInteger(asset.size) &&
    asset.size > 0 && asset.size <= 25 * 1024 * 1024 &&
    String(asset.object_name || '').startsWith(`companies/${companyId}/`);
}

function pdfSummary(asset, uploadedAt) {
  return {
    assetId: asset.id,
    name: String(asset.original_name || 'Guía de gastos deducibles.pdf').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 240),
    uploadedAt,
    url: `https://taxeaportal.com/private-document/${encodeURIComponent(asset.id)}`,
  };
}

async function loadProfile(entities, company, now, activityId) {
  const [profiles, activities, models] = await Promise.all([
    retryRead(() => entities.FiscalProfile.filter({ company_id: company.id, active: true }, '-effectiveFrom', 100)),
    retryRead(() => entities.FiscalActivity.filter({ company_id: company.id }, 'name', 200)),
    retryRead(() => entities.TaxModel.filter({ companyId: company.id, activo: true, codigo: { $in: ['130', '131', '200'] } }, 'codigo', 24)),
  ]);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Atlantic/Canary' }).format(now);
  return currentExpenseProfile({ company, profiles, activities, models, today, activityId });
}

export async function handleDeductibleExpenses({ request, makeClient, now = () => new Date() }) {
  if (request.method !== 'POST') return fail('Método no permitido.', 405);
  if (!/^Bearer \S{1,16000}$/.test(request.headers.get('Authorization') || '')) return fail('Inicia sesión.', 401);
  const client = makeClient(request);
  const user = await retryRead(() => client.auth.me()).catch(error => {
    if ([401, 403].includes(httpStatus(error))) return null;
    throw error;
  });
  if (!user?.id) return fail('Inicia sesión.', 401);
  if (isDisabled(user)) return fail('Acceso al portal no disponible.', 403);
  const body = await request.json().catch(() => null);
  if (!body || !actions.has(body.action) || !isValidId(body.companyId) ||
      (body.activityId !== undefined && body.activityId !== '' && !isValidId(body.activityId))) {
    return fail('Selecciona una empresa y una actividad válidas.', 400);
  }
  const { action, companyId, assetId } = body;
  const canManage = administrators.has(user.role);
  if (action === 'set_manual_pdf' && !canManage) return fail('El PDF del asesor solo puede adjuntarlo administración.', 403);
  if (action === 'set_manual_pdf' && !isValidId(assetId)) return fail('Selecciona un PDF privado válido.', 400);

  const { entities } = client.asServiceRole;
  const company = await optionalRecord(entities.Company, companyId);
  if (company?.id !== companyId || !canOpenCompany(company, user, canManage)) return fail('Empresa no disponible.', 404);
  const currentTime = now();
  const profile = await loadProfile(entities, company, currentTime, body.activityId);
  if (!profile) return fail('La actividad seleccionada no está disponible en esta empresa.', 400);
  const currentPdf = company.tax_expense_guide_pdf;
  const requestedAssetId = action === 'set_manual_pdf' ? assetId : currentPdf?.assetId;
  let manualPdf = null;
  if (isValidId(requestedAssetId)) {
    const asset = await optionalRecord(entities.DocumentAsset, requestedAssetId);
    if (isPrivatePdf(asset, company.id, requestedAssetId)) {
      if (action === 'set_manual_pdf' && requestedAssetId !== currentPdf?.assetId) {
        const uploadedAt = currentTime.toISOString();
        await entities.Company.update(company.id, {
          tax_expense_guide_pdf: { assetId: asset.id, uploadedAt, uploadedBy: user.id },
        });
        manualPdf = pdfSummary(asset, uploadedAt);
      } else {
        manualPdf = pdfSummary(asset, currentPdf?.uploadedAt || asset.created_date || null);
      }
    } else if (action === 'set_manual_pdf') {
      return fail('El PDF no está disponible en el almacenamiento privado de esta empresa.', 404);
    }
  }

  const generatedGuide = {
    ...buildExpenseGuide({
      activities: profile.selectedActivity ? [profile.selectedActivity] : [],
      activityHint: profile.selectedActivity?.name,
      taxType: profile.taxType,
      calculationMethod: profile.calculationMethod,
      territory: profile.territory,
      indirectTax: profile.indirectTax,
      confirmed: profile.confirmed,
    }),
    generatedAt: currentTime.toISOString(),
  };
  return json({
    ok: true,
    company: { id: company.id, name: company.razon_social || company.nombre_comercial || 'Empresa' },
    profile,
    generatedGuide,
    manualPdf,
    canManage,
  });
}
