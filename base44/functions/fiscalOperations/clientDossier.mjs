import { getFiscalDetector } from './detectorFiscal/detectorFiscal.mjs';

const text = (value, limit = 250) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const normalize = value => text(value).toLowerCase();
const label = (labels, value) => Object.hasOwn(labels, normalize(value)) ? labels[normalize(value)] : '';
const day = value => /^\d{4}-\d{2}-\d{2}$/.test(text(value, 20)) ? text(value, 20) : '';
const isCurrent = (start, end, today) => (!day(start) || day(start) <= today) && (!day(end) || day(end) >= today);
const confirmedSources = new Set(['certificado_censal', 'criterio_asesor', 'alta_manual']);
const authorities = { aeat: 'AEAT', atc: 'Agencia Tributaria Canaria', ambas: 'AEAT y Agencia Tributaria Canaria', otra: 'Otra administración', otro: 'Otra administración' };
const territories = { peninsula_baleares: 'Península y Baleares', canarias: 'Canarias', ceuta_melilla: 'Ceuta y Melilla', ue: 'Unión Europea', no_ue: 'Fuera de la UE' };
const taxes = { iva: 'IVA', igic: 'IGIC', mixto: 'IVA e IGIC según la operación', exento: 'Exento', no_aplica: 'No aplica' };
const frequencies = { mensual: 'Mensual', trimestral: 'Trimestral', anual: 'Anual', ocasional: 'Ocasional', segun_modelo: 'Según el modelo', segun_regimen: 'Según régimen' };
const statuses = { validado_asesor: 'Validado', pendiente_revision: 'Pendiente de revisión', incompleto: 'Incompleto' };
const incomeRegimes = { directa_normal: 'Estimación directa normal', directa_simplificada: 'Estimación directa simplificada', objetiva_modulos: 'Estimación objetiva (módulos)', no_aplica: 'No aplica' };
const legalForms = {
  autonomo: 'Autónomo', profesional: 'Profesional', empresario_individual: 'Empresario individual',
  sociedad: 'Sociedad', sociedad_limitada: 'Sociedad limitada', sociedad_anonima: 'Sociedad anónima',
  comunidad_bienes: 'Comunidad de bienes', sociedad_civil: 'Sociedad civil', asociacion: 'Asociación',
  asociacion_fundacion: 'Asociación o fundación', entidad_publica: 'Entidad pública', otra: 'Otra forma jurídica', otro: 'Otra forma jurídica',
};
const kinds = {
  profesional: 'Profesional', empresarial: 'Empresarial', comercial_minorista: 'Comercio minorista',
  agricola_ganadera: 'Agricultura y ganadería', forestal: 'Forestal', inmobiliaria: 'Inmobiliaria',
  financiera_seguros: 'Finanzas y seguros', sanitaria: 'Sanitaria', educativa: 'Educativa',
  cultural_deportiva: 'Cultural y deportiva', hosteleria: 'Hostelería', ecommerce: 'Comercio electrónico',
  servicios_digitales: 'Servicios digitales', construccion_inmuebles: 'Construcción e inmuebles',
  transporte: 'Transporte', otra: 'Otra actividad',
};
const deductions = { pleno: 'Derecho pleno', limitado: 'Derecho limitado', sin_derecho: 'Sin derecho', prorrata_general: 'Prorrata general', prorrata_especial: 'Prorrata especial', sector_diferenciado: 'Sector diferenciado' };
const regimes = {
  general: 'Régimen general', exenta_limitada: 'Exenta sin derecho a deducción', exenta_plena: 'Exenta con derecho a deducción',
  no_sujeta: 'No sujeta', simplificado: 'Régimen simplificado', agricola_ganadera: 'Agricultura y ganadería',
  agricultura_ganaderia_pesca: 'Agricultura, ganadería y pesca', recargo_equivalencia: 'Recargo de equivalencia',
  criterio_caja: 'Criterio de caja', rebu: 'Bienes usados, arte y antigüedades (REBU)', agencias_viajes: 'Agencias de viajes',
  oro_inversion: 'Oro de inversión', oss_exterior_union: 'OSS exterior de la Unión', oss_union: 'OSS de la Unión',
  ioss_importacion: 'Ventanilla de importación (IOSS)', grupo_entidades: 'Grupo de entidades',
  comerciante_minorista_igic: 'Comerciante minorista IGIC', pequeno_empresario_igic: 'Pequeño empresario o profesional (REPEP)',
  mixto: 'Sectores o tratamientos mixtos',
};
const administrativeRoles = new Set(['admin', 'super_admin']);
const disabled = actor => !actor?.id || [actor, actor.data].some(state => state && (
  state.is_deleted === true || state.isPortalActive === false
  || ['eliminado','bloqueado','suspendido'].includes(normalize(state.status))
  || ['suspended','blocked','disabled','deleted'].includes(normalize(state.accountAccessStatus))
));
const safeNote = row => text(row?.text, 2500) ? { text: text(row.text, 2500), updatedAt: text(row.updated_date || row.created_date, 40) } : null;
const respond = (message, status) => Response.json({ ok: false, error: message }, { status });
const todayInCanary = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Atlantic/Canary' }).format(new Date());

export function projectClientDossier({ company, profiles, activities, models, note, today }) {
  const companyId = company.id;
  const profile = profiles
    .filter(row => row.company_id === companyId && row.active === true && isCurrent(row.effectiveFrom, null, today))
    .sort((left, right) => day(right.effectiveFrom).localeCompare(day(left.effectiveFrom)))[0];
  const currentActivities = activities.filter(row => row.company_id === companyId && row.active !== false
    && (!row.fiscalProfileId || row.fiscalProfileId === profile?.id) && isCurrent(row.startDate, row.endDate, today));
  const entries = currentActivities.map(row => ({
    id: row.id,
    name: text(row.name),
    iae: text(row.iaeCode || row.iaeActivityCode, 32),
    cnae: text(row.cnaeCode, 32),
    type: label(kinds, row.activityType),
    territory: label(territories, row.territory),
    indirectTax: label(taxes, row.indirectTax),
    regime: label(regimes, row.indirectTaxRegime),
    deduction: label(deductions, row.deductionRight),
    prorata: ['prorrata_general','prorrata_especial'].includes(row.deductionRight) && typeof row.proRataPercent === 'number'
      && row.proRataPercent >= 0 && row.proRataPercent <= 100 ? row.proRataPercent : null,
    startDate: day(row.startDate),
  }));
  if (!entries.length && (text(company.actividad) || text(company.epigrafe_iae))) {
    entries.push({
      id: 'actividad-declarada', name: text(company.actividad), iae: text(company.epigrafe_iae, 32), cnae: '',
      type: 'Dato declarado en Ajustes', territory: '', indirectTax: label(taxes, company.tipo_impuesto),
      regime: '', deduction: '', prorata: null, startDate: '',
    });
  }
  const activeModels = new Map();
  for (const row of models) {
    if (row.companyId !== companyId || row.activo !== true || !confirmedSources.has(row.fuenteValidacion)
      || !isCurrent(row.fechaAlta, row.fechaBaja, today)) continue;
    const code = text(row.codigo, 15);
    if (!/^[0-9][0-9A-Z-]{1,14}$/.test(code)) continue;
    const authority = label(authorities, row.administracion);
    const key = `${authority}:${code}`;
    if (!activeModels.has(key)) activeModels.set(key, { code, name: text(row.nombre), authority, frequency: label(frequencies, row.periodicidad) });
  }
  const specificCompanyType = normalize(profile?.entityType) === 'sociedad'
    && ['sociedad_limitada', 'sociedad_anonima'].includes(company.regimen_fiscal);
  return {
    ok: true, companyId,
    identity: {
      fiscalName: text(company.razon_social) || text(profile?.fiscalName),
      commercialName: text(company.nombre_comercial),
      taxId: text(company.nif_cif, 40) || text(profile?.taxId, 40),
      entityType: label(legalForms, specificCompanyType ? company.regimen_fiscal : profile?.entityType || company.regimen_fiscal),
      address: text(company.direccion_fiscal, 500),
      email: text(company.email, 254),
      phone: text(company.telefono, 50),
    },
    profile: profile ? {
      status: label(statuses, profile.profileStatus) || 'Pendiente de revisión',
      territory: label(territories, profile.mainTerritory),
      authority: label(authorities, profile.taxAuthority),
      indirectTax: label(taxes, profile.indirectTaxDefault),
      filingFrequency: label(frequencies, profile.filingFrequency),
      incomeTaxRegime: profile.subjectToIRPF === false ? 'No aplica' : label(incomeRegimes, profile.irpfEstimation),
      effectiveFrom: day(profile.effectiveFrom),
      updatedAt: text(profile.reviewedAt || profile.updated_date, 40),
    } : null,
    activities: entries,
    models: [...activeModels.values()],
    note: note?.company_id === companyId ? safeNote(note) : null,
  };
}

export async function handleClientDossier({ req, svc, user, companyId, action, body, authorize, today = todayInCanary() }) {
  if (req.method !== 'POST') return respond('Método no permitido.', 405);
  if (!user?.id) return respond('No autenticado.', 401);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(companyId)) return respond('Empresa no válida.', 400);
  const isAdmin = administrativeRoles.has(normalize(user.role));
  if (!['client_dossier', 'detector_fiscal'].includes(action) && !isAdmin) return respond('Solo el administrador puede editar anotaciones de la ficha.', 403);
  if (disabled(user)) return respond('Acceso al portal no disponible.', 403);

  const storedUser = await svc.entities.User.get(user.id).catch(error => {
    if (Number(error?.status || error?.response?.status) === 404) return null;
    throw error;
  });
  if (disabled(storedUser) || !normalize(user.email) || normalize(user.email) !== normalize(storedUser.email)) {
    return respond('Acceso al portal no disponible.', 403);
  }
  const company = await svc.entities.Company.get(companyId).catch(error => {
    if (Number(error?.status || error?.response?.status) === 404) return null;
    throw error;
  });
  if (!company || company.id !== companyId || company.activa === false) return respond('Empresa no disponible.', 403);
  await authorize(svc, user, companyId, company);
  if (action === 'detector_fiscal') return await getFiscalDetector({ svc, company, year: body.year, today });

  const notes = svc.entities.ClientDossierNote;
  if (action === 'client_dossier') {
    const [profiles, activities, models, rows] = await Promise.all([
      svc.entities.FiscalProfile.filter({ company_id: companyId, active: true }, '-updated_date', 20),
      svc.entities.FiscalActivity.filter({ company_id: companyId }, 'name', 5000),
      svc.entities.TaxModel.filter({ companyId }, 'codigo', 5000),
      notes.filter({ company_id: companyId }, '-updated_date', 1),
    ]);
    return Response.json(projectClientDossier({ company, profiles, activities, models, note: rows[0], today }));
  }
  if (action === 'client_dossier_save_note' && (typeof body.text !== 'string' || body.text.length > 2500)) {
    return respond('La anotación debe tener un máximo de 2.500 caracteres.', 422);
  }
  const rows = await notes.filter({ company_id: companyId }, '-updated_date', 1);
  const current = rows[0];
  if (action === 'client_dossier_note') return Response.json({ ok: true, companyId, note: safeNote(current) });
  const nextText = text(body.text, 2500);
  if (nextText === text(current?.text, 2500)) return Response.json({ ok: true, companyId, note: safeNote(current) });
  const saved = current
    ? await notes.update(current.id, { text: nextText })
    : await notes.create({ company_id: companyId, text: nextText });
  return Response.json({ ok: true, companyId, note: safeNote(saved) });
}
