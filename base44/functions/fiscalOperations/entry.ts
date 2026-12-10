import {recurringScope,assertRecurringInvoice,RecurringDomainError} from './recurringIssuance.mjs';
import {PublicDomainError,publicServiceFailure} from './publicServiceError.mjs';
import {verifiedCompanyAssignment} from './verifiedCompanyAssignment.mjs';
import {handleClientDossier} from './clientDossier.mjs';
import { accountingFx, invoiceCurrency, reviewedFxQuotes, taxFx ,fxMoney,fxRatioMoney} from './reccCurrency.mjs';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.53';
import { guardIssuedQrInvoiceTaxChange } from './issuedInvoiceQrGuard.ts';
import { reccDate, reccMetadata, reccSchedule, reccCorrections, checkReccEligibility } from './reccRules.mjs';
import { reccAdvanceMetadata, validateReccAdvanceLinks, isZeroResidualReccFinal, acquireReccAdvanceLocks, recoverReccAdvanceLock } from './reccAdvances.mjs';
import { queuedAccountingClient } from './accountingRequestQueue.mjs';
import { calculateSpecialRegimePreview } from './specialRegimePreview.mjs';
import { fiscalReviewBatch } from './fiscalReviewBatch.mjs';
import { advisorDecision, selfAssessment, reviewFilter, commonReviewCriteria } from './advisorReview.mjs';
import { sourceDecision, assertSourceAmounts } from './sourceCheck.mjs';
import { C5_VERSION, c5InvoiceRules, c5SpecialPurchase, c5Metadata, validateRepepProfile, c5Deduction, repepAt } from './c5Rules.mjs';

const RULESET = 'taxea-fiscal-es-2026.11.02-c5';
// Los regímenes especiales necesitan cálculo, libro y modelo específicos antes del asiento.
const SPECIAL_POSTING_PENDING = new Set(['mixto', 'simplificado', 'agricola_ganadera', 'agricultura_ganaderia_pesca', 'recargo_equivalencia', 'criterio_caja', 'rebu', 'agencias_viajes', 'oro_inversion', 'oss_exterior_union', 'oss_union', 'ioss_importacion', 'grupo_entidades', 'comerciante_minorista_igic']);
const money = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100;

async function fiscalRowsByIds(entity:any,ids:any[],scope:any,field='id'){
 const keys=[...new Set(ids.map(id=>String(id||'').trim()).filter(Boolean))],rows=[];
 for(let at=0;at<keys.length;at+=100)rows.push(...await listFiscalRows(entity,{...scope,[field]:{$in:keys.slice(at,at+100)}}));
 return rows;
}
async function listFiscalRows(entity: any, filter: any, sort = '-created_date') {
  const rows: any[] = [];
  const pageSize = 500;
  for (let skip = 0; skip < 100000; skip += pageSize) {
    const page = await entity.filter(filter, sort, pageSize, skip);
    rows.push(...(page || []));
    if (!page || page.length < pageSize) return rows;
  }
  throw Object.assign(new PublicDomainError('El libro fiscal supera el límite seguro de consulta. Filtra o solicita una exportación segmentada.'), { status: 422 });
}
const clean = (value: unknown) => String(value ?? '').trim();
const clamp = (value: unknown, min = 0, max = 100) => Math.min(max, Math.max(min, Number(value) || 0));

const SOURCES = [
  { id: 'iva-regimes', title: 'AEAT - Regimenes de tributacion en el IVA', url: 'https://sede.agenciatributaria.gob.es/Sede/iva/regimenes-tributacion-iva.html' },
  { id: 'iva-law', title: 'Ley 37/1992 del IVA, texto consolidado', url: 'https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740' },
  { id: 'igic-law', title: 'Decreto Legislativo 1/2025, texto refundido IGIC', url: 'https://www.boe.es/buscar/act.php?id=BOC-j-2025-90249' },
  { id: 'repep', title: 'ATC - Regimen especial del pequeno empresario o profesional', url: 'https://www3.gobiernodecanarias.org/tributos/atc/w/regimen-especial-peque%C3%B1o-empresario-o-profesional-repep' },
  { id: 'igic-models', title: 'ATC - Modelos IGIC', url: 'https://www3.gobiernodecanarias.org/tributos/atc/es/modelos-presentacion-telematica' },
  { id: 'irpf-payments', title: 'AEAT - Pagos fraccionados de actividades economicas', url: 'https://sede.agenciatributaria.gob.es/Sede/irpf/retenciones-ingresos-cuenta-pagos-fraccionados/pagos-fraccionados.html' },
  { id: 'irpf-rates', title: 'AEAT - Retenciones 2026', url: 'https://sede.agenciatributaria.gob.es/Sede/Retenciones.shtml' },
  { id: 'iae', title: 'AEAT - Listado oficial de actividades economicas e IAE', url: 'https://sede.agenciatributaria.gob.es/Sede/iva/pre-303/nuevo-servicio-pre303-importacion-libros-electronico/listado-actividades-economicas.html' },
];

const REGIMES = {
  iva: [
    ['general', 'Regimen general'], ['simplificado', 'Regimen simplificado'],
    ['agricultura_ganaderia_pesca', 'Agricultura, ganaderia y pesca'], ['recargo_equivalencia', 'Recargo de equivalencia'],
    ['criterio_caja', 'Criterio de caja'], ['rebu', 'Bienes usados, arte, antiguedades y coleccion'],
    ['agencias_viajes', 'Agencias de viajes'], ['oro_inversion', 'Oro de inversion'],
    ['oss_exterior_union', 'Ventanilla unica - regimen exterior de la Union'], ['oss_union', 'Ventanilla unica - regimen de la Union'],
    ['ioss_importacion', 'Ventanilla unica - regimen de importacion'], ['grupo_entidades', 'Grupo de entidades'],
    ['exenta_limitada', 'Actividad con exencion limitada'], ['exenta_plena', 'Actividad con exencion plena'],
    ['no_sujeta', 'Actividad no sujeta'], ['mixto', 'Sectores o tratamientos mixtos'],
  ],
  igic: [
    ['general', 'Regimen general'], ['simplificado', 'Regimen simplificado'],
    ['agricultura_ganaderia_pesca', 'Agricultura, ganaderia y pesca'], ['rebu', 'Bienes usados, arte, antiguedades y coleccion'],
    ['agencias_viajes', 'Agencias de viajes'], ['comerciante_minorista_igic', 'Comerciante minorista'],
    ['oro_inversion', 'Oro de inversion'], ['grupo_entidades', 'Grupo de entidades'],
    ['criterio_caja', 'Criterio de caja'], ['pequeno_empresario_igic', 'REPEP - pequeno empresario o profesional'],
    ['exenta_limitada', 'Actividad con exencion limitada'], ['exenta_plena', 'Actividad con exencion plena'],
    ['no_sujeta', 'Actividad no sujeta'], ['mixto', 'Sectores o tratamientos mixtos'],
  ],
  no_aplica: [['no_sujeta', 'No sujeta · fundamento legal obligatorio']],
  mixto: [['mixto', 'Mixto · elegir impuesto y régimen por operación']],
};

const OPERATIONS = [
  ['subject_taxed', 'Sujeta y no exenta'], ['subject_zero', 'Sujeta a tipo cero'],
  ['exempt_limited', 'Sujeta y exenta sin derecho a deduccion'], ['exempt_full', 'Exenta con derecho a deduccion'],
  ['non_subject_article', 'No sujeta por supuesto legal'], ['non_subject_location', 'No sujeta por reglas de localizacion'],
  ['reverse_charge', 'Inversion del sujeto pasivo'], ['intra_eu_supply', 'Entrega intracomunitaria'],
  ['intra_eu_acquisition', 'Adquisicion intracomunitaria'], ['export', 'Exportacion'], ['import', 'Importacion'],
  ['canary_peninsula_goods', 'Bienes Canarias-Peninsula/Baleares'], ['canary_peninsula_service', 'Servicios Canarias-Peninsula/Baleares'],
  ['special_margin', 'Regimen especial de margen'], ['outside_scope', 'Fuera del ambito del impuesto'],
];

const EXEMPTION_KEYS = {
  iva: [
    ['IVA_ART_20_SANITARIA', 'Asistencia sanitaria - art. 20 LIVA', 'limitada'],
    ['IVA_ART_20_EDUCACION', 'Educacion y ensenanza - art. 20 LIVA', 'limitada'],
    ['IVA_ART_20_SOCIAL', 'Asistencia social - art. 20 LIVA', 'limitada'],
    ['IVA_ART_20_FINANCIERA', 'Operaciones financieras - art. 20 LIVA', 'limitada'],
    ['IVA_ART_20_SEGUROS', 'Seguros - art. 20 LIVA', 'limitada'],
    ['IVA_ART_20_VIVIENDA', 'Arrendamiento de vivienda - art. 20 LIVA', 'limitada'],
    ['IVA_ART_20_POSTAL', 'Servicios postales - art. 20 LIVA', 'limitada'],
    ['IVA_ART_20_CULTURAL_DEPORTIVA', 'Determinadas actividades culturales/deportivas - art. 20 LIVA', 'limitada'],
    ['IVA_ART_21_EXPORTACION', 'Exportaciones - art. 21 LIVA', 'plena'],
    ['IVA_ART_25_ENTREGA_UE', 'Entregas intracomunitarias - art. 25 LIVA', 'plena'],
    ['IVA_ART_7_NO_SUJETA', 'Operacion no sujeta - art. 7 LIVA', 'no_aplica'],
    ['IVA_LOCALIZACION', 'No sujeta por reglas de localizacion - arts. 68 a 72 LIVA', 'no_aplica'],
    ['IVA_OTRA_REVISADA', 'Otra causa revisada por asesor', 'revisar'],
  ],
  igic: [
    ['IGIC_SANITARIA', 'Asistencia sanitaria exenta - texto refundido IGIC', 'limitada'],
    ['IGIC_EDUCACION', 'Educacion y ensenanza exenta - texto refundido IGIC', 'limitada'],
    ['IGIC_SOCIAL', 'Asistencia social exenta - texto refundido IGIC', 'limitada'],
    ['IGIC_FINANCIERA_SEGUROS', 'Operaciones financieras y seguros exentas - texto refundido IGIC', 'limitada'],
    ['IGIC_VIVIENDA', 'Arrendamiento de vivienda exento - texto refundido IGIC', 'limitada'],
    ['IGIC_REPEP', 'REPEP - entregas y servicios exentos', 'limitada'],
    ['IGIC_COMERCIANTE_MINORISTA', 'Entregas del comerciante minorista - regimen especial', 'limitada'],
    ['IGIC_EXPORTACION', 'Exportacion exenta', 'plena'],
    ['IGIC_NO_SUJETA', 'Operacion no sujeta por supuesto legal', 'no_aplica'],
    ['IGIC_LOCALIZACION', 'No sujeta por reglas de localizacion', 'no_aplica'],
    ['IGIC_OTRA_REVISADA', 'Otra causa revisada por asesor', 'revisar'],
  ],
};

const MODEL_CATALOG = [
  ['036', 'Declaracion censal AEAT', 'AEAT', 'segun_modelo'], ['037', 'Declaracion censal simplificada AEAT', 'AEAT', 'segun_modelo'],
  ['303', 'Autoliquidacion IVA', 'AEAT', 'trimestral'], ['309', 'IVA - autoliquidacion no periodica', 'AEAT', 'ocasional'],
  ['322', 'IVA - grupo de entidades individual', 'AEAT', 'mensual'], ['353', 'IVA - grupo de entidades agregado', 'AEAT', 'mensual'],
  ['368', 'IVA servicios electronicos - regimenes anteriores', 'AEAT', 'segun_modelo'], ['369', 'IVA ventanilla unica OSS/IOSS', 'AEAT', 'segun_regimen'],
  ['390', 'Resumen anual IVA', 'AEAT', 'anual'], ['349', 'Operaciones intracomunitarias', 'AEAT', 'mensual'], ['347', 'Operaciones con terceros', 'AEAT', 'anual'],
  ['130', 'Pago fraccionado IRPF - estimacion directa', 'AEAT', 'trimestral'], ['131', 'Pago fraccionado IRPF - estimacion objetiva', 'AEAT', 'trimestral'],
  ['111', 'Retenciones trabajo y actividades economicas', 'AEAT', 'trimestral'], ['190', 'Resumen anual modelo 111', 'AEAT', 'anual'],
  ['115', 'Retenciones por alquiler urbano', 'AEAT', 'trimestral'], ['180', 'Resumen anual modelo 115', 'AEAT', 'anual'],
  ['123', 'Retenciones de capital mobiliario y otras rentas', 'AEAT', 'trimestral'], ['193', 'Resumen anual modelo 123', 'AEAT', 'anual'],
  ['200', 'Impuesto sobre Sociedades', 'AEAT', 'anual'], ['202', 'Pago fraccionado Impuesto sobre Sociedades', 'AEAT', 'segun_modelo'],
  ['232', 'Operaciones vinculadas y paraísos fiscales', 'AEAT', 'anual'],
  ['210', 'IRNR sin establecimiento permanente', 'AEAT', 'segun_modelo'], ['216', 'Retenciones IRNR', 'AEAT', 'trimestral'], ['296', 'Resumen anual modelo 216', 'AEAT', 'anual'],
  ['400', 'Declaracion censal IGIC', 'ATC', 'segun_modelo'], ['412', 'Autoliquidacion ocasional IGIC', 'ATC', 'ocasional'],
  ['414', 'Solicitud de devolucion IGIC a no establecidos', 'ATC', 'segun_modelo'],
  ['415', 'Operaciones economicas con terceras personas', 'ATC', 'anual'], ['416', 'Operaciones exentas art. 25 Ley 19/1994', 'ATC', 'anual'],
  ['417', 'Autoliquidacion IGIC SII', 'ATC', 'mensual'], ['418', 'IGIC grupo entidades individual', 'ATC', 'mensual'],
  ['419', 'IGIC grupo entidades agregado', 'ATC', 'mensual'], ['420', 'Autoliquidacion IGIC regimen general', 'ATC', 'trimestral'],
  ['421', 'Autoliquidacion IGIC regimen simplificado', 'ATC', 'trimestral'], ['422', 'IGIC agricultura y ganaderia - reintegro compensaciones', 'ATC', 'segun_modelo'],
  ['424', 'IGIC comerciantes minoristas', 'ATC', 'segun_modelo'], ['425', 'Resumen anual IGIC', 'ATC', 'anual'],
];

async function authorize(svc: any, user: any, companyId: string, company: any) {
  const role = clean(user?.role).toLowerCase();
  const own = await verifiedCompanyAssignment(svc,user,companyId);
  if (['admin', 'super_admin'].includes(role)) return;
  const email = clean(user?.email).toLowerCase();
  const owner = clean(company?.owner_email).toLowerCase();
  const authorized = Array.isArray(company?.usuarios_autorizados)
    ? company.usuarios_autorizados.map((value: unknown) => clean(value).toLowerCase())
    : [];
  if (['advisor', 'asesor'].includes(role)) {
    if ((email && owner === email) || (email && authorized.includes(email))) return;
    throw Object.assign(new PublicDomainError('El asesor no está asignado explícitamente a esta empresa.'), { status: 403 });
  }
  if (own || (email && owner === email) || (email && authorized.includes(email))) return;
  throw Object.assign(new PublicDomainError('No tienes permiso para operar en la empresa seleccionada.'), { status: 403 });
}

// Mirror schema defaults only for a stable content fingerprint; never overwrite profile fields.
const PROFILE_SNAPSHOT_DEFAULTS = {
  repepCensusConfirmed: false,
  "entityType": "autonomo",
  "mainTerritory": "peninsula_baleares",
  "taxAuthority": "aeat",
  "filingFrequency": "trimestral",
  "active": true,
  "isLargeCompany": false,
  "isREDEME": false,
  "usesSII": false,
  "usesVeriFactu": false,
  "verifactuObligation": "pendiente_confirmar",
  "indirectTaxDefault": "iva",
  "defaultVatRate": 21,
  "defaultIgicRate": 7,
  "subjectToIRPF": false,
  "irpfEstimation": "no_aplica",
  "irpfImputationMethod": "accrual",
  "irpfImputationMethodConfirmed": false,
  "defaultWithholdingRate": 0,
  "isProfessionalWithRetention": false,
  "isPropertyLessor": false,
  "retainedIncomePercent": 0,
  "model130ExemptionConfirmed": false,
  "model130TerritorialRelief": "none",
  "model130TerritorialReliefConfirmed": false,
  "repepStatus": "no_aplica",
  "paysEmploymentOrProfessionalIncome": false,
  "paysUrbanRent": false,
  "paysCapitalIncome": false,
  "hasNonResidentOperations": false,
  "hasThirdPartyReporting": false,
  "profileStatus": "pendiente_revision",
  "censusValidationSource": "pendiente_confirmar"
};

function stable(value: any): any {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
}

async function sha256(value: any) {
  const bytes = new TextEncoder().encode(JSON.stringify(stable(value)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

function canProfessionallyValidate(user: any) {
  const role = clean(user?.role).toLowerCase();
  return role === 'admin' || role === 'super_admin' || role === 'advisor' || role === 'asesor';
}

function recommendedObligations(profile: any, activities: any[]) {
  const result = new Map<string, any>();
  const add = (code: string, reason: string, certainty: 'recommended' | 'review' = 'recommended') => {
    const model = MODEL_CATALOG.find(item => item[0] === code);
    if (!model) return;
    const existing = result.get(code);
    result.set(code, { code, name: model[1], authority: model[2], frequency: model[3], certainty: existing?.certainty === 'recommended' ? 'recommended' : certainty, reasons: [...new Set([...(existing?.reasons || []), reason])] });
  };
  const today=new Date().toISOString().slice(0,10);
  const active = (activities || []).filter(item => item.active !== false && (!item.startDate||item.startDate<=today) && (!item.endDate||item.endDate>=today));
  const iva = active.filter(item => item.indirectTax === 'iva');
  const igic = active.filter(item => item.indirectTax === 'igic');
  const regimes = new Set(active.map(item => item.indirectTaxRegime));
  if (iva.length) {
    const ivaRegimes = new Set(iva.map(item => item.indirectTaxRegime));
    if (ivaRegimes.has('grupo_entidades')) {
      add('322', 'Autoliquidación individual mensual del grupo IVA');
      if (profile?.taxGroupId && profile?.taxGroupRole === 'dominante') add('353', 'Entidad dominante: agregado mensual después de las declaraciones individuales 322', 'review');
    } else {
      if (['oss_union', 'oss_exterior_union', 'ioss_importacion'].some(code => ivaRegimes.has(code))) add('369', 'Operaciones de ventanilla única OSS/IOSS; no mezclar con el 303');
      if (iva.some(item => !['recargo_equivalencia', 'agricultura_ganaderia_pesca', 'exenta_limitada', 'no_sujeta', 'oss_union', 'oss_exterior_union', 'ioss_importacion'].includes(item.indirectTaxRegime))) add('303', 'Operaciones nacionales liquidables; las OSS/IOSS mantienen su 369 separado');
    }
    if (['recargo_equivalencia', 'agricultura_ganaderia_pesca'].some(code => ivaRegimes.has(code))) add('309', 'Supuestos ocasionales de autoliquidación; revisar inversión del sujeto pasivo o adquisiciones intracomunitarias', 'review');
    if (iva.some(item => !['oss_union', 'oss_exterior_union', 'ioss_importacion', 'recargo_equivalencia', 'agricultura_ganaderia_pesca', 'exenta_limitada', 'no_sujeta', 'grupo_entidades'].includes(item.indirectTaxRegime))) add('390', 'Resumen anual IVA; confirmar exoneraciones aplicables', 'review');
  }
  if (igic.length) {
    const igicRegimes = new Set(igic.map(item => item.indirectTaxRegime));
    if (igicRegimes.has('grupo_entidades')) {
      add('418', 'Autoliquidación individual mensual del grupo IGIC');
      if (profile?.taxGroupId && profile?.taxGroupRole === 'dominante') add('419', 'Entidad dominante: agregado mensual del grupo IGIC después de los modelos 418 individuales', 'review');
    } else {
      if (igicRegimes.has('simplificado')) add('421', 'Actividad en régimen simplificado IGIC');
      if (igic.some(item => !['simplificado', 'pequeno_empresario_igic', 'agricultura_ganaderia_pesca', 'comerciante_minorista_igic','exenta_limitada','exenta_plena','no_sujeta'].includes(item.indirectTaxRegime))) add(profile?.usesSII ? '417' : '420', profile?.usesSII ? 'IGIC con SII' : 'Actividad IGIC liquidable fuera de los regímenes especiales separados');
    }
    if (igicRegimes.has('agricultura_ganaderia_pesca')) add('422', 'Reintegro de compensaciones cuando proceda', 'review');
    if (igicRegimes.has('comerciante_minorista_igic')) add('424', 'Solo inclusión/exclusión del régimen minorista: existencias y cuotas de transición; no es una autoliquidación de cada importación', 'review');
    if(igicRegimes.has('pequeno_empresario_igic') || ['incluido','transitorio_2026'].includes(profile?.repepStatus))add('425','REPEP: resumen anual del volumen de todas las actividades; revisar el primer semestre de 2026 cuando proceda');
    else if(igic.some(item=>!['comerciante_minorista_igic','exenta_limitada','exenta_plena','no_sujeta'].includes(item.indirectTaxRegime)))add('425','Resumen anual IGIC: comprobar exoneración por SII y demás supuestos','review');
    if(profile?.repepStatus==='transitorio_2026')add('420','Revisar exclusivamente el último periodo de 2026: prorrata/regularización del primer semestre o devolución; no activar trimestres del segundo semestre por defecto','review');
    if (igicRegimes.has('pequeno_empresario_igic')) add('412', 'Solo si existe devengo ocasional, por ejemplo inversión del sujeto pasivo', 'review');
  }
  if (active.some(item => ['intra_eu_supply', 'intra_eu_acquisition'].includes(item.incomeDefaultTreatment) || item.hasIntraCommunityOperations)) add('349', 'Operaciones intracomunitarias');
  if (profile?.subjectToIRPF) {
    if (profile.irpfEstimation === 'objetiva_modulos') add('131', 'Estimacion objetiva');
    else if (profile.irpfEstimation !== 'no_aplica') {
      const retained = clamp(profile.retainedIncomePercent);
      const eligible = active.length > 0 && active.every(item => ['profesional', 'agricola_ganadera', 'forestal'].includes(item.activityType));
      if (!(eligible && retained >= 70 && profile.model130ExemptionConfirmed === true)) add('130', retained >= 70 ? 'Exoneracion del 70% no confirmada por asesor' : 'Estimacion directa sin exoneracion del 70%', retained >= 70 ? 'review' : 'recommended');
    }
  }
  if (profile?.paysEmploymentOrProfessionalIncome) { add('111', 'Satisface rendimientos del trabajo o actividades economicas'); add('190', 'Resumen anual de retenciones del modelo 111'); }
  if (profile?.paysUrbanRent) { add('115', 'Satisface alquileres urbanos sujetos a retencion'); add('180', 'Resumen anual de retenciones del modelo 115'); }
  if (profile?.paysCapitalIncome) { add('123', 'Satisface determinadas rentas de capital'); add('193', 'Resumen anual de retenciones del modelo 123'); }
  if (profile?.hasNonResidentOperations) { add('216', 'Rentas a no residentes sujetas a retencion', 'review'); add('296', 'Resumen anual de retenciones a no residentes', 'review'); add('210', 'Solo cuando el propio supuesto de IRNR lo exija', 'review'); }
  if (profile?.hasThirdPartyReporting) add(profile.mainTerritory === 'canarias' ? '415' : '347', 'Operaciones con terceras personas; comprobar umbrales y exclusiones', 'review');
  if (profile?.entityType === 'sociedad') { add('200', 'Entidad sujeta al Impuesto sobre Sociedades'); add('202', 'Pago fraccionado si procede', 'review'); }
  return [...result.values()].sort((a, b) => Number(a.code) - Number(b.code));
}

function evaluate(profile: any, activities: any[], body: any, confirmedWithholding?: number, allowPendingPurchaseCensus = false) {
  body = { ...body, purchaseCensusReviewRequired: false };
  const activeActivities = (activities || []).filter(item => item.active !== false);
  const activity = body.activityId
    ? activeActivities.find(item => item.id === body.activityId)
    : body.requireExactActivity === true && activeActivities.length !== 1 ? null : activeActivities[0] || null;
  if (!profile || !activity) return { status: 'blocked', reviewRequired: true, confidence: 0, reasons: [activeActivities.length > 1 && body.requireExactActivity === true ? 'Selecciona expresamente la actividad fiscal de esta factura.' : 'Falta perfil fiscal o actividad económica para la factura.'], ruleSetVersion: RULESET };
  if (!body.manualOverride && body.requireValidatedProfile === true && profile.profileStatus !== 'validado_asesor') return { status: 'blocked', reviewRequired: true, confidence: 0, reasons: ['El perfil fiscal debe estar validado por el asesor antes de automatizar una factura nueva.'], ruleSetVersion: RULESET };
  const operationDate = clean(body.operationDate);
  if (!body.manualOverride && body.requireValidatedProfile === true && operationDate && ((profile.effectiveFrom && operationDate < profile.effectiveFrom) || (activity.startDate && operationDate < activity.startDate))) return { status: 'blocked', reviewRequired: true, confidence: 0, reasons: ['La operación es anterior a la vigencia del perfil o actividad seleccionada; requiere revisión histórica del asesor.'], ruleSetVersion: RULESET };
  if(body.requireValidatedProfile===true && operationDate && activity.endDate && operationDate>activity.endDate)return {status:'blocked',reviewRequired:true,reasons:['La fecha supera el fin de vigencia de la actividad.'],ruleSetVersion:RULESET};
  const direction = body.direction === 'gasto' ? 'gasto' : 'ingreso';
  const taxKind = body.taxKind || activity.indirectTax || profile.indirectTaxDefault || 'iva';
  const regime = body.regime || activity.indirectTaxRegime || 'general';
  if (taxKind === 'mixto') return { status: 'blocked', reviewRequired: true, confidence: 0, reasons: ['La actividad mixta exige elegir IVA, IGIC o no aplica para esta operación.'], ruleSetVersion: RULESET };
  if (taxKind !== 'no_aplica' && !REGIMES[taxKind]?.some(([code]) => code === regime)) return { status: 'blocked', reviewRequired: true, confidence: 0, reasons: ['El régimen elegido no corresponde al impuesto de esta operación.'], ruleSetVersion: RULESET };
  if (taxKind === 'no_aplica' && regime !== 'no_sujeta') return { status: 'blocked', reviewRequired: true, confidence: 0, reasons: ['Sin impuesto indirecto solo se admite una operación no sujeta, con fundamento legal.'], ruleSetVersion: RULESET };
  if (body.requireValidatedProfile === true && ((taxKind==='igic' && repepAt(profile,body.operationDate)) || ['pequeno_empresario_igic','comerciante_minorista_igic','exenta_limitada','exenta_plena','no_sujeta'].includes(regime) || ['prorrata_general','prorrata_especial','sector_diferenciado'].includes(activity.deductionRight))) {
    try { body = c5InvoiceRules(profile, activity, { ...body, operationType: body.operationType || activity[direction === 'ingreso' ? 'incomeDefaultTreatment' : 'expenseDefaultTreatment'] || 'subject_taxed' }, direction, { allowPendingPurchaseCensus }); }
    catch(error) { return { status:'blocked',reviewRequired:true,confidence:0,reasons:[error.message],ruleSetVersion:RULESET }; }
  }
  let operationType = body.operationType || activity[direction === 'ingreso' ? 'incomeDefaultTreatment' : 'expenseDefaultTreatment'] || 'subject_taxed';
  const manualOverride = body.manualOverride === true;
  const reasons: string[] = [];
  const alerts: string[] = [];
  let reviewRequired = activity.automationLevel !== 'automatico';
  let confidence = manualOverride ? 100 : 85;
  let taxRate = Number(body.taxRate ?? activity.defaultTaxRate ?? (taxKind === 'igic' ? profile.defaultIgicRate : profile.defaultVatRate) ?? 0);
  const base = money(body.base);
  let taxAmount = money(body.taxAmount ?? base * taxRate / 100);
  if (body.requireValidatedProfile === true && !manualOverride && direction === 'ingreso' && operationType === 'subject_taxed') {
    taxRate = Number(activity.defaultTaxRate ?? (taxKind === 'igic' ? profile.defaultIgicRate : profile.defaultVatRate) ?? 0);
  }
  if (body.requireValidatedProfile === true && !manualOverride && operationType === 'subject_taxed') taxAmount = money(base * taxRate / 100);
  let deductiblePercent = clamp(body.deductiblePercent ?? (activity.deductionRight === 'sin_derecho' ? 0 : activity.proRataPercent ?? 100));
  if (!manualOverride && direction === 'gasto' && activity.deductionRight === 'sin_derecho') deductiblePercent = 0;
  if (direction === 'gasto' && ['prorrata_general', 'limitado'].includes(activity.deductionRight) && body.deductiblePercent == null) deductiblePercent = clamp(activity.proRataPercent);
  let exemptionKey = clean(body.exemptionKey || activity.exemptionKey);
  let legalBasis = clean(body.legalBasis || activity.exemptionLegalBasis);

  if (regime === 'pequeno_empresario_igic') {
    if (direction === 'ingreso' && ['subject_taxed','subject_zero','exempt_limited'].includes(operationType)) { operationType = 'exempt_limited'; exemptionKey = exemptionKey || 'IGIC_REPEP'; taxRate = 0; taxAmount = 0; deductiblePercent = 0; }
    if (direction === 'gasto' && !(manualOverride && body.deductiblePercent != null)) deductiblePercent = 0;
    reasons.push('REPEP: operaciones propias exentas y cuotas soportadas sin derecho a deduccion.');
    if (operationType === 'reverse_charge' || operationType === 'import') alerts.push('Puede existir autoliquidacion ocasional IGIC modelo 412.');
  }
  if (['exenta_limitada', 'exenta_plena', 'no_sujeta'].includes(regime) && !manualOverride && direction === 'ingreso') {
    operationType = regime === 'exenta_limitada' ? 'exempt_limited' : regime === 'exenta_plena' ? 'exempt_full' : 'non_subject_article';
  }
  if (direction === 'gasto' && regime === 'exenta_limitada' && !(manualOverride && body.deductiblePercent != null)) {
    deductiblePercent = 0;
    reasons.push('Actividad exenta limitada: la cuota soportada se conserva, pero no se deduce y aumenta el coste o gasto.');
  }
  if (direction === 'gasto' && taxKind === 'iva' && ['recargo_equivalencia', 'agricultura_ganaderia_pesca'].includes(regime) && !(manualOverride && body.deductiblePercent != null)) {
    deductiblePercent = 0;
    reasons.push('En esta actividad especial el IVA soportado no se deduce en la autoliquidación periódica; integra el coste o gasto según la naturaleza de la adquisición.');
    if (regime === 'recargo_equivalencia') alerts.push('Comprueba el recargo repercutido por el proveedor: su cuota y el mayor coste requieren desglose específico antes de contabilizar.');
  }
  if (operationType === 'exempt_limited') { taxRate = 0; taxAmount = 0; deductiblePercent = direction === 'gasto' ? 0 : deductiblePercent; if (!exemptionKey || !legalBasis) { reviewRequired = true; reasons.push('La exencion exige clave y fundamento legal revisado.'); } }
  if (operationType === 'exempt_full' || operationType === 'export' || operationType === 'intra_eu_supply') { taxRate = 0; taxAmount = 0; }
  if (['non_subject_article', 'non_subject_location', 'outside_scope'].includes(operationType)) { taxRate = 0; taxAmount = 0; if (!legalBasis) { reviewRequired = true; reasons.push('La no sujecion exige motivo y fundamento legal.'); } }
  if (operationType === 'subject_zero') { taxRate = 0; taxAmount = 0; }
  if (direction === 'ingreso' && operationType === 'reverse_charge') { taxRate = 0; taxAmount = 0; }
  if (['reverse_charge', 'intra_eu_acquisition'].includes(operationType)) { reviewRequired = true; alerts.push(`Autorrepercusion de ${taxKind.toUpperCase()}: registrar cuota devengada y deducible solo en la proporcion permitida.`); }
  if (['canary_peninsula_goods', 'canary_peninsula_service'].includes(operationType)) { reviewRequired = true; confidence -= 20; alerts.push('Canarias no forma parte del territorio IVA: revisar localizacion, importacion/exportacion e inversion del sujeto pasivo.'); }
  if (['recargo_equivalencia', 'comerciante_minorista_igic', 'agricultura_ganaderia_pesca', 'simplificado', 'rebu', 'agencias_viajes', 'oro_inversion', 'grupo_entidades', 'criterio_caja', 'oss_union', 'oss_exterior_union', 'ioss_importacion'].includes(regime)) {
    reviewRequired = true;
    reasons.push('Regimen especial: la regla general no basta para validar esta operacion.');
  }
  if (taxKind === 'mixto' || (activity.deductionRight === 'sector_diferenciado' && !activity.sectorId)) { reviewRequired = true; reasons.push('Actividad mixta o sector diferenciado: seleccionar impuesto y sector en la operacion.'); }
  if (direction === 'gasto' && activity.deductionRight === 'prorrata_especial' && !(manualOverride && body.deductiblePercent != null && !body.deductionUse)) {
    const use = clean(body.deductionUse);
    if (!['exclusive_right', 'exclusive_no_right', 'shared'].includes(use)) return { status: 'blocked', reviewRequired: true, confidence: 0, reasons: ['Prorrata especial: clasifica el destino del gasto como exclusivo con derecho, exclusivo sin derecho o común.'], ruleSetVersion: RULESET };
    deductiblePercent = manualOverride && body.deductiblePercent != null ? clamp(body.deductiblePercent) : use === 'exclusive_right' ? 100 : use === 'exclusive_no_right' ? 0 : clamp(activity.proRataPercent);
    reviewRequired = true;
    reasons.push(`Prorrata especial: destino ${use}; deducción propuesta ${deductiblePercent}%, sujeta a revisión del asesor.`);
  }
  if (SPECIAL_POSTING_PENDING.has(regime)) { reviewRequired = true; alerts.push('Régimen especial pendiente de circuito específico de cálculo, libro y modelo.'); }
  let specialPreview = null;
  let specialPreviewError = '';
  if (body.specialInputs && typeof body.specialInputs === 'object') {
    try {
      specialPreview = calculateSpecialRegimePreview({ ...body.specialInputs, regime, direction, taxKind, taxRate, base, taxAmount, operationDate });
    } catch (error) {
      specialPreviewError = error?.message || 'No se pudo calcular la propuesta especial.';
      reviewRequired = true;
      alerts.push(specialPreviewError);
    }
  }
  const deductibleTax = direction === 'gasto' ? fxRatioMoney(taxAmount,deductiblePercent,100) : 0;
  const nonDeductibleTax = direction === 'gasto' ? money(taxAmount - deductibleTax) : 0;

  if (body.purchaseCensusReviewRequired) alerts.push('Gasto registrado sin deducir IGIC. Falta revisar qué régimen correspondía en la fecha de la factura.');
  if(body.legacyCensusReviewRequired) alerts.push(body.issuerCensusReviewRequired
    ? 'El emisor confirma su actividad REPEP. El resumen censal queda pendiente de completar; no se presume volumen ni confirmación censal y no se modifica el perfil.'
    : 'Se conserva el criterio REPEP ya validado por el asesor. Completa en configuración su vigencia, volumen y confirmación censal, sin modificar el histórico.');
  let withholdingRate = 0;
  if (direction === 'ingreso' && profile.subjectToIRPF && activity.activityType === 'profesional') {
    const startYear = Number(String(activity.startDate || profile.professionalActivityStartDate || '').slice(0, 4));
    const invoiceYear = Number(String(body.operationDate || new Date().toISOString()).slice(0, 4));
    const newProfessional = startYear && invoiceYear >= startYear && invoiceYear <= startYear + 2 && activity.newProfessionalRateConfirmed === true;
    withholdingRate = Number(body.withholdingRate ?? (Number(activity.defaultWithholdingRate) > 0 ? activity.defaultWithholdingRate : (newProfessional ? 7 : 15)));
    if (!body.counterpartyIsWithholdingAgent) { withholdingRate = 0; alerts.push('La retencion profesional solo se propone cuando el destinatario esta obligado a retener.'); }
  } else if (body.withholdingRate != null) withholdingRate = Number(body.withholdingRate);
  const withholdingAmount = confirmedWithholding ?? money(base * withholdingRate / 100);
  if (manualOverride && !clean(body.manualOverrideReason)) throw new PublicDomainError('Indica el motivo de la modificacion manual.');
  const bookImpact = operationType === 'outside_scope' ? [] : [direction === 'ingreso' ? 'facturas_emitidas' : 'facturas_recibidas'];
  const modelImpact: string[] = [];
  if (taxKind === 'iva') {
    if (['intra_eu_supply', 'intra_eu_acquisition'].includes(operationType)) modelImpact.push('349');
    if (['oss_union', 'oss_exterior_union', 'ioss_importacion'].includes(regime)) modelImpact.push('369');
    else if (regime === 'grupo_entidades') modelImpact.push('322');
    else if (['recargo_equivalencia', 'agricultura_ganaderia_pesca'].includes(regime)) {
      if (['reverse_charge', 'intra_eu_acquisition'].includes(operationType)) modelImpact.push('309');
    } else modelImpact.push('303');
  }
  if (taxKind === 'igic') {
    if (regime === 'pequeno_empresario_igic') modelImpact.push('425');
    else if (regime === 'simplificado') modelImpact.push('421', '425');
    else if (regime === 'grupo_entidades') modelImpact.push('418', '425');
    else if (regime === 'comerciante_minorista_igic') { if(repepAt(profile,body.operationDate))modelImpact.push('425'); if(operationType==='reverse_charge')modelImpact.push('412'); }
    else if(['exenta_limitada','exenta_plena','no_sujeta'].includes(regime)){if(repepAt(profile,body.operationDate))modelImpact.push('425');if(operationType==='reverse_charge')modelImpact.push('412');}
    else modelImpact.push(profile.usesSII ? '417' : '420', '425');
    if (regime === 'pequeno_empresario_igic' && operationType==='reverse_charge') modelImpact.push('412');
  }
  return {
    status: reviewRequired ? 'review_required' : 'ready', reviewRequired, postingBlocked: SPECIAL_POSTING_PENDING.has(regime) || (direction === 'gasto' && activity.deductionRight === 'sector_diferenciado' && (!activity.sectorId || !body.deductionUse)), confidence: Math.max(0, confidence),
    ruleSetVersion: RULESET, activityId: activity.id, taxKind, regime, operationType, exemptionKey, legalBasis,
    deductionCategory: clean(body.deductionCategory), deductionUse: clean(body.deductionUse),
    base, taxRate, taxAmount, deductiblePercent, deductibleTax, nonDeductibleTax,
    withholdingRate, withholdingAmount, total: money(base + taxAmount - withholdingAmount),
    manualOverride, manualOverrideReason: clean(body.manualOverrideReason), reasons, alerts, specialPreview, specialPreviewError, bookImpact, modelImpact: [...new Set(modelImpact)],
    legacyCensusReviewRequired:body.legacyCensusReviewRequired===true, issuerCensusReviewRequired:body.issuerCensusReviewRequired===true,
    purchaseCensusReviewRequired: body.purchaseCensusReviewRequired === true && allowPendingPurchaseCensus,
    accounting: {
      inputTaxAccount: taxKind === 'igic' ? '47270000' : '47200000', outputTaxAccount: taxKind === 'igic' ? '47770000' : '47700000',
      nonDeductibleTaxToExpense: nonDeductibleTax,
      reverseCharge: ['reverse_charge', 'intra_eu_acquisition'].includes(operationType),
    },
  };
}

async function saveInvoiceTaxLine(context: any, input: any) {
  const { svc, profile, profiles, activities, companyId, user } = context;
  let body = { ...input };
  let releaseAdvanceLocks: (() => Promise<void>) | null = null;
  let reviewToken = '';
  try {
      if (!context.sourceCheck && !canProfessionallyValidate(user)) return Response.json({ error: 'Solo el asesor o administrador puede confirmar la clasificación fiscal de una factura.' }, { status: 403 });
      if ((profiles || []).length !== 1) return Response.json({error:'Configura un único perfil fiscal activo para registrar las facturas de esta empresa.'},{status:422});
      const invoice = await svc.entities.Invoice.get(body.invoiceId).catch(() => null);
      if (!invoice || invoice.company_id !== companyId) throw new PublicDomainError('Factura no encontrada en esta empresa.');
      const activeForSource = activities.filter(item => item.active !== false);
      const selectedActivity = activeForSource.find(item => item.id === (body.activityId || invoice.fiscal_activity_id))
        || (context.sourceCheck && !body.activityId && !invoice.fiscal_activity_id && activeForSource.length === 1 ? activeForSource[0] : null);
      if(invoiceCurrency(invoice)!=='EUR'&&invoice.tipo!=='emitida'&&!canProfessionallyValidate(user)&&body.recc?.fxQuotes?.length)return Response.json({error:'El asesor debe confirmar los cambios fiscales de divisa.'},{status:403});
      if (context.sourceCheck) {
        if (invoice.estado_contable === 'contabilizada' || invoice.linked_journal_entry_id) return Response.json({ error: 'La factura ya está contabilizada; no se reclasifica desde el OCR.' }, { status: 409 });
        const previousLines=await svc.entities.InvoiceTaxLine.filter({companyId,invoiceId:invoice.id},'lineNumber',101);
        if(previousLines.length>1 && !(Array.isArray(body.taxBreakdown) && body.taxBreakdown.length===previousLines.length))
          return Response.json({error:'El documento tiene varias líneas fiscales. Conserva su desglose antes de confirmar; no se sustituirá por una única línea.'},{status:409});
        body = sourceDecision(invoice, body, selectedActivity, profile, canProfessionallyValidate(user));
      }
      body = advisorDecision(invoice, body, selectedActivity, user.email);
      if (!context.lockHeld && clean(invoice.fiscal_review_lock_token)) return Response.json({error:'Otra revisión está procesando la factura.'},{status:409});
      if (invoice.tipo === 'emitida' && body.operationType === 'intra_eu_acquisition') return Response.json({error:'Una factura emitida no es una adquisición intracomunitaria. Revisa el tipo de operación o separa el lote por tipo de factura.'},{status:422});
      if (invoice.anulada) return Response.json({error:'La factura está anulada.'},{status:409});
      const specialInputs = { ...(body.specialInputs && typeof body.specialInputs === 'object' ? body.specialInputs : {}) };
      if (clean(body.regime || selectedActivity?.indirectTaxRegime) === 'criterio_caja') {
        const payments = await svc.entities.InvoicePayment.filter({ company_id: companyId, invoice_id: invoice.id }, 'payment_date', 501);
        if (payments.length > 500) return Response.json({ error: 'La factura supera 500 cobros o pagos. No se valida criterio de caja con una lista truncada; el asesor debe revisar el histórico completo.' }, { status: 422 });
        specialInputs.invoiceGross = Number(invoice.total_factura || 0);
        specialInputs.withholdingAmount = Number(invoice.importe_retencion || 0);
        specialInputs.surchargeAmount = Number(invoice.cuota_recargo || 0);
        specialInputs.advanceConfirmed = body.recc?.advanceConfirmed === true || reccMetadata(invoice).advanceConfirmed === true;
        specialInputs.insolvencyDate = body.recc?.insolvencyDate || reccMetadata(invoice).insolvencyDate || '';
        specialInputs.payments = (payments || []).filter(item => !item.operation_status || item.operation_status === 'committed').map(item => ({ id: item.id, date: item.payment_date, amount: item.amount }));
      }
      if (clean(body.regime || selectedActivity?.indirectTaxRegime) === 'grupo_entidades') {
        specialInputs.groupId = profile.taxGroupId || '';
        specialInputs.groupRole = profile.taxGroupRole || '';
      }
      if (clean(body.regime || selectedActivity?.indirectTaxRegime) === 'recargo_equivalencia' && invoice.tipo === 'recibida') {
        specialInputs.surchargeRate = Number(invoice.tipo_recargo || 0);
      }
      const receivedSource = context.sourceCheck && invoice.tipo === 'recibida';
      const ordinaryOcrPurchase = receivedSource && Boolean(invoice.ocr_document_id || invoice.origin === 'ocr')
        && Number(invoice.cuota_recargo || 0) === 0
        && body.operationDate === (invoice.fecha_operacion || invoice.fecha_emision);
      const proposedEvaluation = evaluate(profile, activities, { ...body, specialInputs,
        requireValidatedProfile: true, requireExactActivity: true,
        activityId: body.activityId || invoice.fiscal_activity_id,
        direction: invoice.tipo === 'recibida' ? 'gasto' : 'ingreso',
        withholdingRate: body.withholdingRate ?? invoice.retencion_irpf ?? 0,
        counterpartyIsWithholdingAgent: body.counterpartyIsWithholdingAgent ?? Boolean(invoice.retencion_irpf || invoice.importe_retencion),
        base: body.base ?? invoice.base_imponible, taxRate: body.taxRate ?? invoice.tipo_iva,
        taxAmount: body.taxAmount ?? invoice.cuota_iva,
        operationDate: body.operationDate ?? invoice.fecha_operacion ?? invoice.fecha_emision,
      }, receivedSource ? money(invoice.importe_retencion) : undefined, ordinaryOcrPurchase);
      if (receivedSource && proposedEvaluation.status === 'blocked')
        return Response.json({ error: proposedEvaluation.reasons?.join(' ') || 'Revisa el tratamiento fiscal del gasto.' }, { status: 422 });
      const c5Details = c5SpecialPurchase(invoice, body, proposedEvaluation);
      if(c5Details?.kind==='implicit_igic') Object.assign(proposedEvaluation,{deductibleTax:c5Details.deductible,nonDeductibleTax:0,deductiblePercent:Number(body.deductiblePercent ?? 100)});
      const c5ImportPurchase = c5Details?.kind === 'minorista_import';
      const c5Snapshot = {version:C5_VERSION,censusStatus:proposedEvaluation.purchaseCensusReviewRequired?'purchase_pending_census':proposedEvaluation.issuerCensusReviewRequired?'issuer_choice_pending_census':'configured',deductionRight:selectedActivity.deductionRight || 'pleno',deductionUse:body.deductionUse || '',provisionalPercent:proposedEvaluation.deductiblePercent,sectorId:selectedActivity.sectorId || '',repepActive:!proposedEvaluation.purchaseCensusReviewRequired && (proposedEvaluation.regime==='pequeno_empresario_igic' || repepAt(profile,body.operationDate || invoice.fecha_operacion || invoice.fecha_emision)),repepBox:body.c5?.repepBox || '',repepEstablishment:body.c5?.repepEstablishment || '',volumeClass:body.c5?.volumeClass || '',eligiblePercent:Number(body.c5?.eligiblePercent ?? 100),effectiveAt:body.operationDate || invoice.fecha_operacion || invoice.fecha_emision,...(c5Details || {})};
      const selfAssessed = selfAssessment(invoice, body, proposedEvaluation);
      if (context.sourceCheck) assertSourceAmounts(invoice, proposedEvaluation, selfAssessed);
      if (proposedEvaluation.regime === 'comerciante_minorista_igic' && proposedEvaluation.taxKind === 'igic'
        && ((invoice.tipo === 'recibida' && ['subject_taxed','subject_zero','exempt_limited','non_subject_article','non_subject_location'].includes(proposedEvaluation.operationType)
          && proposedEvaluation.deductibleTax === 0) || (invoice.tipo === 'emitida' && proposedEvaluation.operationType === 'exempt_limited'
          && proposedEvaluation.exemptionKey === 'IGIC_COMERCIANTE_MINORISTA' && proposedEvaluation.legalBasis))
        && Math.abs(Number(invoice.cuota_recargo || 0)) < 0.001) {
        proposedEvaluation.postingBlocked = false;
        proposedEvaluation.alerts = (proposedEvaluation.alerts || []).filter(message => message !== 'Régimen especial pendiente de circuito específico de cálculo, libro y modelo.');
      }
      if (c5ImportPurchase) { proposedEvaluation.postingBlocked=false; proposedEvaluation.alerts=(proposedEvaluation.alerts || []).filter(message=>message!=='Régimen especial pendiente de circuito específico de cálculo, libro y modelo.'); }
      if (body.advisorDefaultDifference) proposedEvaluation.alerts = [...(proposedEvaluation.alerts || []),
        'El criterio confirmado para esta factura prevalece sobre el predeterminado de la actividad.'];
      if (proposedEvaluation.status === 'blocked') return Response.json({ error: proposedEvaluation.reasons?.join(' ') || 'Tratamiento fiscal bloqueado.', evaluation: proposedEvaluation }, { status: 422 });
      const recargoPurchase = invoice.tipo === 'recibida' && selectedActivity?.indirectTaxRegime === 'recargo_equivalencia'
        && proposedEvaluation.regime === 'recargo_equivalencia' && proposedEvaluation.taxKind === 'iva'
        && proposedEvaluation.operationType === 'subject_taxed' && Number(invoice.cuota_recargo || 0) > 0;
      if (recargoPurchase) {
        const expectedRate = ({ 21: 5.2, 10: 1.4, 4: 0.5 } as Record<number, number>)[Number(invoice.tipo_iva || 0)];
        const surcharge = money(Number(invoice.base_imponible || 0) * Number(invoice.tipo_recargo || 0) / 100);
        const expectedTotal = money(Number(invoice.base_imponible || 0) + Number(invoice.cuota_iva || 0) + Number(invoice.cuota_recargo || 0));
        const valid = expectedRate != null && Math.abs(expectedRate - Number(invoice.tipo_recargo || 0)) < 0.001
          && Math.abs(surcharge - Number(invoice.cuota_recargo || 0)) <= 0.01
          && Math.abs(expectedTotal - Number(invoice.total_factura || 0)) <= 0.02
          && Math.abs(Number(invoice.importe_retencion || 0)) <= 0.001
          && Math.abs(proposedEvaluation.base - Number(invoice.base_imponible || 0)) <= 0.02
          && Math.abs(proposedEvaluation.taxAmount - Number(invoice.cuota_iva || 0)) <= 0.02
          && Math.abs(proposedEvaluation.taxRate - Number(invoice.tipo_iva || 0)) < 0.001
          && proposedEvaluation.deductibleTax === 0
          && proposedEvaluation.specialPreview?.status === 'proposal_only';
        if (!valid) return Response.json({ error: 'La compra en recargo no cuadra con factura, IVA, tipo de recargo o total. Solo se admite compra nacional ordinaria a tipos vigentes, sin retención; el asesor debe corregir el documento antes de contabilizar.' }, { status: 422 });
        proposedEvaluation.postingBlocked = false;
        proposedEvaluation.modelImpact = [];
        proposedEvaluation.alerts = [...(proposedEvaluation.alerts || []), 'Compra del minorista: IVA y recargo íntegros como mayor coste, sin 472 ni deducción en 303. Asiento y libro separados tras confirmar el asesor.'];
      } else if (invoice.tipo === 'emitida' && selectedActivity?.indirectTaxRegime === 'recargo_equivalencia'
        && proposedEvaluation.regime === 'recargo_equivalencia' && proposedEvaluation.taxKind === 'iva'
        && proposedEvaluation.operationType === 'subject_taxed') {
        const base = Number(invoice.base_imponible || 0);
        const rate = Number(invoice.tipo_iva || 0);
        const quota = Number(invoice.cuota_iva || 0);
        const valid = clean(selectedActivity.activityType) === 'comercial_minorista'
          && [21, 10, 4].includes(rate) && base > 0
          && Math.abs(money(base * rate / 100) - quota) <= 0.01
          && Math.abs(Number(invoice.tipo_recargo || 0)) <= 0.001
          && Math.abs(Number(invoice.cuota_recargo || 0)) <= 0.001
          && Math.abs(Number(invoice.importe_retencion || 0)) <= 0.001
          && Math.abs(Number(invoice.total_factura || 0) - money(base + quota)) <= 0.02
          && Math.abs(proposedEvaluation.base - base) <= 0.02
          && Math.abs(proposedEvaluation.taxAmount - quota) <= 0.02
          && Math.abs(proposedEvaluation.taxRate - rate) < 0.001
          && proposedEvaluation.specialPreview?.status === 'proposal_only';
        if (!valid) return Response.json({ error: 'La venta minorista en recargo no cuadra con el IVA o la factura, o su actividad no está confirmada. Solo se admite venta nacional ordinaria sin retención ni recargo repercutido al cliente.' }, { status: 422 });
        proposedEvaluation.postingBlocked = false;
        proposedEvaluation.modelImpact = [];
        proposedEvaluation.alerts = [...(proposedEvaluation.alerts || []), 'Venta minorista ordinaria: el IVA repercutido forma parte del ingreso contable; no se usa 477 ni se liquida en 303. Confirmación del asesor obligatoria.'];
      } else if (proposedEvaluation.regime === 'criterio_caja' && ['iva','igic'].includes(proposedEvaluation.taxKind)
        && ['subject_taxed','subject_zero'].includes(proposedEvaluation.operationType)) {
        const base = Number(invoice.base_imponible || 0);
        const rate = Number(invoice.tipo_iva || 0);
        const quota = Number(invoice.cuota_iva || 0);
        const previousMetadata = reccMetadata(invoice);
        let advanceFields;
        try { advanceFields = reccAdvanceMetadata({ ...previousMetadata, ...body.recc }); }
        catch (error) { return Response.json({ error: error.message }, { status: 422 }); }
        const metadata = { ...advanceFields, version: 'recc-v4-c4', advanceConfirmed: body.recc?.advanceConfirmed ?? previousMetadata.advanceConfirmed ?? false,
          insolvencyDate: clean(body.recc?.insolvencyDate ?? previousMetadata.insolvencyDate),
          originalInvoiceId: clean(body.recc?.originalInvoiceId ?? previousMetadata.originalInvoiceId),
          adjustmentDate: clean(body.recc?.adjustmentDate ?? previousMetadata.adjustmentDate),
          adjustmentMode: clean(body.recc?.adjustmentMode ?? previousMetadata.adjustmentMode),
          adjustmentCause: clean(body.recc?.adjustmentCause ?? previousMetadata.adjustmentCause ?? 'other'),
          fxQuotes: reviewedFxQuotes(previousMetadata.fxQuotes, body.recc?.fxQuotes, user.email, new Date().toISOString()), refundCashAmount: body.recc?.refundCashAmount ?? previousMetadata.refundCashAmount, reason: clean(body.recc?.reason ?? previousMetadata.reason), eligibility: body.recc?.eligibility ?? previousMetadata.eligibility };
        // El abono hereda el circuito del anticipo desde su original, nunca desde una cuenta sugerida por IA.
        if (invoice.es_rectificativa && metadata.originalInvoiceId) {
          const originalForKind = await svc.entities.Invoice.get(metadata.originalInvoiceId);
          if (originalForKind?.company_id === companyId && reccAdvanceMetadata(reccMetadata(originalForKind)).documentKind === 'advance')
            metadata.documentKind = 'advance';
        }
        if (invoice.linked_journal_entry_id && JSON.stringify(reccAdvanceMetadata(previousMetadata)) !== JSON.stringify(reccAdvanceMetadata(metadata)))
          return Response.json({ error: 'No se cambia el tipo de anticipo ni sus aplicaciones después de contabilizar. Se requiere contraasiento y documento nuevo; el historial queda intacto.' }, { status: 409 });
        releaseAdvanceLocks = await acquireReccAdvanceLocks(svc, companyId, metadata, invoice.id);
        try { const links = await validateReccAdvanceLinks(svc, companyId, { ...invoice, fecha_operacion: body.operationDate || invoice.fecha_operacion || invoice.fecha_emision }, metadata); proposedEvaluation.advanceApplications = links.applications; proposedEvaluation.reccAdvanceCorrection = links.originalAdvanceId; proposedEvaluation.advanceCreditBook=links.creditBookValues; }
        catch (error) { return Response.json({ error: error.message }, { status: 422 }); }
        const breakdown = Array.isArray(body.taxBreakdown) && body.taxBreakdown.length ? body.taxBreakdown : [{ base, rate, quota }];
        const validBreakdown = breakdown.length <= 8 && new Set(breakdown.map((row: any) => Number(row.rate))).size === breakdown.length
          && breakdown.every((row: any) => (proposedEvaluation.taxKind==='igic'?[0,3,5,7,9.5,15,20,35]:[0,2,4,5,7.5,10,21]).includes(Number(row.rate)) && Math.sign(Number(row.base)) === Math.sign(base)
          && Number.isFinite(Number(row.base)) && Number.isFinite(Number(row.quota))
          && Math.abs(money(Number(row.base) * Number(row.rate) / 100) - Number(row.quota)) <= 0.01)
          && Math.abs(money(breakdown.reduce((sum: number, row: any) => sum + Number(row.base), 0)) - base) <= 0.01
          && Math.abs(money(breakdown.reduce((sum: number, row: any) => sum + Number(row.quota), 0)) - quota) <= 0.01;
        const reccSurcharge = Number(invoice.cuota_recargo || 0);
        const reccSurchargeRate = Number(invoice.tipo_recargo || 0);
        const expectedSurchargeRate = ({21:5.2,10:1.4,4:0.5})[rate];
        const validReccSurcharge = Math.abs(reccSurcharge) <= 0.001 || (invoice.tipo === 'emitida' && breakdown.length === 1
          && expectedSurchargeRate != null && Math.abs(reccSurchargeRate - expectedSurchargeRate) <= 0.001
          && Math.abs(money(base * reccSurchargeRate / 100) - reccSurcharge) <= 0.01);
        const zeroResidualFinal = isZeroResidualReccFinal(invoice, metadata);
        const validRecc = (invoice.tipo === 'recibida' || selectedActivity?.indirectTaxRegime === 'criterio_caja')
          && (invoice.tipo === 'emitida' || selectedActivity?.indirectTaxRegime === 'criterio_caja'
            || (proposedEvaluation.manualOverride && !!proposedEvaluation.manualOverrideReason))
          && selectedActivity?.indirectTax === proposedEvaluation.taxKind && validBreakdown && (Math.abs(base) > 0 || zeroResidualFinal)
          && Math.abs(Number(invoice.total_factura || 0) - money(base + quota + reccSurcharge - Number(invoice.importe_retencion || 0))) <= 0.02
          && validReccSurcharge
          && Number.isFinite(accountingFx(invoice))
          && Math.abs(proposedEvaluation.base - base) <= 0.02
          && Math.abs(proposedEvaluation.taxAmount - quota) <= 0.02
          && Math.abs(proposedEvaluation.deductibleTax) <= Math.abs(quota)
          && (zeroResidualFinal || invoice.es_rectificativa === true || (!proposedEvaluation.specialPreviewError
            && (!proposedEvaluation.specialPreview || proposedEvaluation.specialPreview.status === 'proposal_only')));
        if (!validRecc) return Response.json({ error: 'RECC: desglose, precio, retención o clasificación incoherentes. Corrige la factura antes de confirmar.', evaluation: proposedEvaluation }, { status: 422 });
        if (selectedActivity?.indirectTaxRegime === 'criterio_caja' && invoice.fiscal_review_status !== 'validado') {
          try { checkReccEligibility(metadata.eligibility, body.operationDate || invoice.fecha_operacion || invoice.fecha_emision); } catch (error) { return Response.json({ error: error.message }, { status: 422 }); }
        } else if (metadata.eligibility) try { checkReccEligibility(metadata.eligibility, body.operationDate || invoice.fecha_operacion || invoice.fecha_emision); } catch (error) { return Response.json({ error: error.message }, { status: 422 }); }
        if (metadata.insolvencyDate && !clean(metadata.reason)) return Response.json({ error: 'El auto de concurso requiere fecha y referencia documental confirmadas por asesor.' }, { status: 422 });
        if (invoice.es_rectificativa === true) {
          const original = await svc.entities.Invoice.get(metadata.originalInvoiceId).catch(() => null);
          if (!original || original.company_id !== companyId || original.tipo !== invoice.tipo || original.anulada
            || original.fiscal_review_status !== 'validado' || original.fiscal_regime !== 'criterio_caja'
            || !clean(metadata.reason) || !metadata.adjustmentDate
            || !['price_change','tax_adjustment'].includes(metadata.adjustmentMode)
            || clean(invoice.tipo === 'emitida' ? invoice.cliente_nif : (invoice.proveedor_nif || invoice.cliente_nif)).toUpperCase()
              !== clean(original.tipo === 'emitida' ? original.cliente_nif : (original.proveedor_nif || original.cliente_nif)).toUpperCase())
            return Response.json({ error: 'La rectificativa RECC exige original validado de la misma empresa, tipo y contraparte, fecha, tratamiento temporal y causa documentada por asesor.' }, { status: 422 });
          try { reccDate(metadata.adjustmentDate); } catch (error) { return Response.json({ error: error.message }, { status: 422 }); }
          const previousCorrections = await listFiscalRows(svc.entities.Invoice, { company_id: companyId, fiscal_regime: 'criterio_caja' });
          const proposed = { ...invoice, recc_metadata: JSON.stringify(metadata), fiscal_review_status: 'validado', fiscal_regime: 'criterio_caja' };
          const originalPayments = await listFiscalRows(svc.entities.InvoicePayment, { company_id: companyId, invoice_id: original.id }, 'payment_date');
          const allTaxLines = await listFiscalRows(svc.entities.InvoiceTaxLine, { companyId });
          const originalLines = allTaxLines.filter((row: any) => row.invoiceId === original.id && row.reviewStatus === 'validado');
          const proposedLines = breakdown.map((row: any) => ({ ...row, invoiceId: invoice.id }));
          if (metadata.adjustmentMode === 'price_change' && breakdown.some((row: any) => !originalLines.some((part: any) => Number(part.rate) === Number(row.rate))))
            return Response.json({ error: 'La variación de precio debe conservar los tipos de IVA originales; un cambio de cuota requiere ajuste fiscal revisado.' }, { status: 422 });
          try {
            if (metadata.adjustmentMode === 'price_change' && base < 0) for (const originalLine of originalLines) {
              const corrections = reccCorrections(original, [...previousCorrections.filter((row: any) => row.id !== invoice.id), proposed], originalLine,
                [...allTaxLines.filter((row: any) => row.invoiceId !== invoice.id), ...proposedLines]);
              reccSchedule({ invoiceNet: Math.abs(Number(original.total_factura)), operationDate: original.fecha_operacion || original.fecha_emision,
                ...reccMetadata(original), corrections, payments: originalPayments.map((row: any) => ({ id: row.id, date: row.payment_date, amount: row.amount, status: row.operation_status })) });
            }
          } catch (error) { return Response.json({ error: error.message }, { status: 422 }); }
          proposedEvaluation.specialPreview = { regime: 'criterio_caja', status: 'proposal_only',
            reason: metadata.adjustmentMode === 'tax_adjustment'
              ? 'Ajuste de cuotas en fecha fiscal confirmada por asesor (artículos 89 y 114); revisar autoliquidación rectificativa si corresponde. No se sobrescribe el historial.'
              : base < 0 ? 'Reducción vinculada por tipo de IVA: corrige lo reconocido y cancela el pendiente del original.' : 'Aumento de precio: cobros propios de la rectificativa y límite legal de la operación original.' };
          proposedEvaluation.specialPreviewError = '';
        }
        proposedEvaluation.postingBlocked = false;
        proposedEvaluation.alerts = [...(proposedEvaluation.alerts || []).filter((message: string) => message !== 'Régimen especial pendiente de circuito específico de cálculo, libro y modelo.'), 'RECC: devengo contable de la factura y liquidación del IVA/IGIC por cobros o pagos trazados, con límite del 31 de diciembre del año siguiente. El IRPF mantiene su criterio propio.'];
      } else if (Math.abs(Number(invoice.cuota_recargo || 0)) > 0.001 && !c5ImportPurchase) {
        proposedEvaluation.postingBlocked = true;
        proposedEvaluation.alerts = [...(proposedEvaluation.alerts || []), 'La factura con recargo no reúne el circuito validado de compra minorista; queda pendiente de asiento, libro y liquidación específicos.'];
      }
      if (proposedEvaluation.postingBlocked) {
        if (context.sourceCheck) return Response.json({ error: 'Esta operación necesita datos o un circuito contable específico. Se conserva en este mismo OCR; no se enviará a una segunda revisión fiscal.', evaluation: proposedEvaluation }, { status: 422 });
        if (body.confirmReviewed !== true) return Response.json({ success: true, mode: 'preview', evaluation: proposedEvaluation });
      if (body.confirmReviewed === true && !context.lockHeld) {
        const token = crypto.randomUUID();
        const acquired = await svc.entities.Invoice.updateMany({id:invoice.id,company_id:companyId,...(invoice.updated_date?{updated_date:invoice.updated_date}:{}),
          $or:[{fiscal_review_lock_token:{$exists:false}},{fiscal_review_lock_token:''},{fiscal_review_lock_token:null}]},
          {$set:{fiscal_review_lock_token:token,fiscal_review_lock_started_at:new Date().toISOString()}});
        if (Number(acquired?.updated || 0) !== 1) return Response.json({error:'Otra revisión está procesando esta factura. Espera o revisa el lote activo.'},{status:409});
        reviewToken = token;
      }

        const warning='Criterio del asesor guardado. El asiento queda pendiente del circuito contable específico; no se han aplicado reglas ordinarias.';
        await svc.entities.Invoice.update(invoice.id,{fiscal_advisor_decision:{criteria:commonReviewCriteria({...body,applyTaxRate:true,applyWithholding:true}),
          reviewedBy:user.email,reviewedAt:new Date().toISOString(),ruleSetVersion:RULESET,status:'pending_accounting'},
          ...(context.batchId?{fiscal_review_batch_id:context.batchId}:{})});
        return Response.json({success:true,mode:'classified_pending',warning,evaluation:proposedEvaluation});

      }
      if (invoice.tipo === 'emitida' && proposedEvaluation.regime === 'criterio_caja'
        && invoice.qr_pdf_url && clean(invoice.fiscal_regime) !== 'criterio_caja') {
        return Response.json({ error: 'La factura ya tiene un PDF emitido sin la mención del criterio de caja. No se reclasifica silenciosamente: revisa y rectifica el documento antes de confirmar el régimen.' }, { status: 409 });
      }
      const evaluation = guardIssuedQrInvoiceTaxChange(invoice, proposedEvaluation, body);
      if (body.confirmReviewed !== true) return Response.json({ success: true, mode: 'preview', evaluation });
      if (context.batchId && Math.abs(Number(invoice.total_factura) - money(evaluation.total + Number(invoice.cuota_recargo || 0))) > 0.02)
        return Response.json({error:'Este criterio alteraría el importe original. Revisa esta factura individualmente; el lote no cambia precios.'},{status:422});
      const phaseOnePending = ['FISCAL_ADVISOR_REVIEW_PHASE1', 'FISCAL_POSTING_ERROR'].includes(invoice.accounting_migration_hold_reason);
      if (Math.abs(Number(invoice.base_imponible || 0) - evaluation.base) > 0.02) return Response.json({ error: 'La base de la propuesta no coincide con la factura. Corrige primero el documento origen.' }, { status: 422 });
      if (phaseOnePending && Number(invoice.importe_pagado || 0) > 0) return Response.json({ error: 'La factura pendiente de revisión no puede tener cobros o pagos antes de su validación.' }, { status: 409 });
      if (invoice.linked_journal_entry_id && (
        Math.abs(Number(invoice.cuota_iva || 0) - evaluation.taxAmount) > 0.01 ||
        Math.abs(Number(invoice.deductible_tax_amount ?? (invoice.tipo === 'recibida' ? invoice.cuota_iva : 0)) - evaluation.deductibleTax) > 0.01 ||
        Math.abs(Number(invoice.importe_retencion || 0) - evaluation.withholdingAmount) > 0.01 ||
        clean(invoice.indirect_tax_kind || evaluation.taxKind) !== evaluation.taxKind ||
        (evaluation.accounting?.reverseCharge && Math.abs(Number(invoice.self_assessed_tax_amount || 0) - evaluation.taxAmount) > 0.01) ||
        clean(invoice.fiscal_treatment || evaluation.operationType) !== evaluation.operationType ||
        clean(invoice.fiscal_regime || evaluation.regime) !== evaluation.regime
      )) return Response.json({ error: 'La factura ya tiene un asiento. No se puede cambiar su cuota, deducción, retención o impuesto sin un ajuste contable trazado; la factura y el diario permanecen intactos.' }, { status: 409 });
      if (body.confirmReviewed === true && !context.lockHeld) {
        const token = crypto.randomUUID();
        const acquired = await svc.entities.Invoice.updateMany({id:invoice.id,company_id:companyId,...(invoice.updated_date?{updated_date:invoice.updated_date}:{}),
          $or:[{fiscal_review_lock_token:{$exists:false}},{fiscal_review_lock_token:''},{fiscal_review_lock_token:null}]},
          {$set:{fiscal_review_lock_token:token,fiscal_review_lock_started_at:new Date().toISOString()}});
        if (Number(acquired?.updated || 0) !== 1) return Response.json({error:'Otra revisión está procesando esta factura. Espera o revisa el lote activo.'},{status:409});
        reviewToken = token;
      }
      const existing = await svc.entities.InvoiceTaxLine.filter({ companyId, invoiceId: invoice.id, lineNumber: Number(body.lineNumber || 1) }, '-created_date', 20);
      if (existing.length > 1) return Response.json({error:'Hay varias líneas fiscales para este número de línea. Revisa la incidencia antes de sustituir o duplicar datos.'},{status:409});
      const payload = { companyId, invoiceId: invoice.id, c5Data:c5Snapshot, implicitTaxQuota:c5Details?.implicitQuota || 0, lineNumber: Number(body.lineNumber || 1), operationDate: body.operationDate || invoice.fecha_operacion || invoice.fecha_emision, receiptDate: invoice.tipo === 'recibida' ? (body.receiptDate || invoice.fecha_recepcion || invoice.created_date?.slice(0, 10)) : undefined, taxKind: evaluation.taxKind === 'mixto' ? 'no_aplica' : evaluation.taxKind, rate: evaluation.taxRate, base: evaluation.base, quota: evaluation.taxAmount, deductibleQuota: evaluation.deductibleTax, deductionCategory: clean(body.deductionCategory)||undefined, deductionUse: clean(body.deductionUse)||undefined, nonDeductibleQuota: evaluation.nonDeductibleTax, surchargeRate: recargoPurchase || c5ImportPurchase || evaluation.regime === 'criterio_caja' ? Number(invoice.tipo_recargo || 0) : 0, surchargeQuota: recargoPurchase || c5ImportPurchase || evaluation.regime === 'criterio_caja' ? Number(invoice.cuota_recargo || 0) : 0, regime: evaluation.regime, operationType: evaluation.operationType, exemptionKey: evaluation.exemptionKey, legalBasis: evaluation.legalBasis, deductible: invoice.tipo === 'recibida' && Math.abs(evaluation.nonDeductibleTax) <= 0.01, deductiblePercent: evaluation.deductiblePercent, activityId: evaluation.activityId, manualOverride: evaluation.manualOverride, manualOverrideReason: evaluation.manualOverrideReason, source: evaluation.manualOverride ? 'manual' : 'sistema', reviewStatus: 'validado', reviewedAt: new Date().toISOString(), reviewedBy: user.email, ruleSetVersion: RULESET, schemaVersion: 'pgc8-v1' };
      const proposedBreakdown = evaluation.regime === 'criterio_caja' && Array.isArray(body.taxBreakdown) && body.taxBreakdown.length ? body.taxBreakdown : null;
      let taxLine;
      if (proposedBreakdown) {
        const oldLines = await svc.entities.InvoiceTaxLine.filter({ companyId, invoiceId: invoice.id }, 'lineNumber', 100);
        if (invoice.linked_journal_entry_id || oldLines.length > proposedBreakdown.length) return Response.json({ error: 'El desglose de una factura ya contabilizada o con más líneas previas no se sustituye; requiere ajuste trazado.' }, { status: 409 });
        const savedLines = [];
        for (const [index, row] of proposedBreakdown.entries()) {
          const part = { ...payload, lineNumber: index + 1, base: money(row.base), rate: Number(row.rate), quota: money(row.quota),
            deductibleQuota: invoice.tipo === 'recibida' ? money(Number(row.quota) * evaluation.deductiblePercent / 100) : 0,
            nonDeductibleQuota: invoice.tipo === 'recibida' ? money(Number(row.quota) - money(Number(row.quota) * evaluation.deductiblePercent / 100)) : 0 };
          const previous = oldLines.find((line: any) => Number(line.lineNumber) === index + 1);
          savedLines.push(previous ? await svc.entities.InvoiceTaxLine.update(previous.id, part) : await svc.entities.InvoiceTaxLine.create(part));
        }
        taxLine = savedLines[0];
        evaluation.deductibleTax = money(savedLines.reduce((sum: number, line: any) => sum + Number(line.deductibleQuota || 0), 0));
        evaluation.nonDeductibleTax = money(savedLines.reduce((sum: number, line: any) => sum + Number(line.nonDeductibleQuota || 0), 0));
      } else taxLine = existing?.[0] ? await svc.entities.InvoiceTaxLine.update(existing[0].id, payload) : await svc.entities.InvoiceTaxLine.create(payload);
      const previousRecc = reccMetadata(invoice);
      const confirmedRecc = evaluation.regime === 'criterio_caja' ? {
        ...reccAdvanceMetadata({ ...previousRecc, ...body.recc, ...(proposedEvaluation.reccAdvanceCorrection ? {documentKind:'advance'} : {}) }),
        version: 'recc-v4-c4', advanceConfirmed: body.recc?.advanceConfirmed ?? previousRecc.advanceConfirmed ?? false,
        insolvencyDate: clean(body.recc?.insolvencyDate ?? previousRecc.insolvencyDate),
        originalInvoiceId: clean(body.recc?.originalInvoiceId ?? previousRecc.originalInvoiceId),
        adjustmentDate: clean(body.recc?.adjustmentDate ?? previousRecc.adjustmentDate),
        adjustmentMode: clean(body.recc?.adjustmentMode ?? previousRecc.adjustmentMode),
        adjustmentCause: clean(body.recc?.adjustmentCause ?? previousRecc.adjustmentCause ?? 'other'),
        fxQuotes: reviewedFxQuotes(previousRecc.fxQuotes, body.recc?.fxQuotes, user.email, new Date().toISOString()), refundCashAmount: body.recc?.refundCashAmount ?? previousRecc.refundCashAmount, reason: clean(body.recc?.reason ?? previousRecc.reason), eligibility: body.recc?.eligibility ?? previousRecc.eligibility,
        advanceCreditBook: proposedEvaluation.advanceCreditBook,
        advanceBookAllocations:(evaluation.advanceApplications||[]).map(row=>({invoiceId:row.invoiceId,base:row.base,amountEur:row.accountingAmountEur})),
        advanceReferences: (evaluation.advanceApplications || []).map((row: any) => ({ number: row.advanceNumber, base: row.base })),
        reviewedBy: user.email, reviewedAt: new Date().toISOString(),
      } : null;
      const reccLegend = 'Régimen especial del criterio de caja';
      const advanceLegend = confirmedRecc?.documentKind === 'advance' ? (invoice.es_rectificativa ? `Rectificativa de anticipo ${invoice.factura_rectificada || confirmedRecc.originalInvoiceId}; devolución trazada y ajuste 438/407 sin ingreso/gasto ordinario.` : 'Factura de anticipo: aplicación posterior mediante vínculo revisado por asesor.')
        : confirmedRecc?.documentKind === 'final' ? `Factura final por saldo nuevo. Anticipos ya facturados y descontados: ${(confirmedRecc.advanceReferences || []).map((row: any) => `${row.number} (base ${money(row.base).toFixed(2)} EUR)`).join('; ')}. Su aplicación no genera otra cuota de IVA.` : '';
      const previousLegend = String(invoice.coletilla_fiscal || '').trim();
      const existingLegend = advanceLegend && !previousLegend.includes(advanceLegend) ? [previousLegend, advanceLegend].filter(Boolean).join(' · ') : previousLegend;
      const issuedReccLegend = invoice.tipo === 'emitida' && ['iva','igic'].includes(payload.taxKind) && payload.regime === 'criterio_caja'
        ? { coletilla_fiscal: existingLegend.toLocaleLowerCase('es-ES').includes(reccLegend.toLocaleLowerCase('es-ES'))
          ? existingLegend : [reccLegend, existingLegend].filter(Boolean).join(' · ') }
        : {};
      const requiredLegend=invoice.tipo==='emitida'?(evaluation.regime==='pequeno_empresario_igic' && evaluation.exemptionKey==='IGIC_REPEP'?'exención franquicia fiscal':evaluation.regime==='comerciante_minorista_igic'?'comerciante minorista':''):'';
      const c5Legend=requiredLegend && !String(invoice.coletilla_fiscal||'').toLowerCase().includes(requiredLegend)?{coletilla_fiscal:[invoice.coletilla_fiscal,requiredLegend].filter(Boolean).join(' · ')}:{};
      await svc.entities.Invoice.update(invoice.id, { ...c5Legend, fiscal_c5_data:JSON.stringify(c5Snapshot), ...issuedReccLegend, ...(proposedBreakdown?{tax_breakdown:JSON.stringify(proposedBreakdown)}:{}), ...(confirmedRecc ? { recc_metadata: JSON.stringify(confirmedRecc), fecha_operacion: body.operationDate || invoice.fecha_operacion || invoice.fecha_emision } : {}), fiscal_advisor_decision:{status:'confirmed',approvalOrigin:context.sourceKind==='recurring'?'issuer_template':context.sourceCheck && invoice.tipo==='emitida'?'issuer':'document_review',...(context.sourceCheck && invoice.tipo==='emitida' ? {recommendations:body.issuerFiscalRecommendations || []} : {}),reviewedBy:user.email,reviewedAt:new Date().toISOString(),criteria:commonReviewCriteria({...body,applyTaxRate:true,applyWithholding:true})}, indirect_tax_kind: payload.taxKind, fiscal_treatment: payload.operationType, fiscal_regime: payload.regime, fiscal_exemption_key: payload.exemptionKey, fiscal_legal_basis: payload.legalBasis, deductible_tax_amount: evaluation.deductibleTax, non_deductible_tax_amount: evaluation.nonDeductibleTax, ...(selfAssessed ? { ...selfAssessed, tipo_iva: invoice.tipo_iva, cuota_iva: invoice.cuota_iva } : { self_assessed_tax_amount: 0, self_assessed_tax_rate: 0, self_assessed_tax_confirmed: false, tipo_iva: payload.rate, cuota_iva: payload.quota }), retencion_irpf: evaluation.withholdingRate, importe_retencion: evaluation.withholdingAmount, fiscal_activity_id: evaluation.activityId, fiscal_rule_set_version: RULESET, ...(context.batchId ? {fiscal_review_batch_id:context.batchId} : {}), fiscal_review_status: 'validado', fiscal_reviewed_at: new Date().toISOString(), fiscal_reviewed_by: user.email, fiscal_manual_override: evaluation.manualOverride, fiscal_manual_override_reason: evaluation.manualOverrideReason, ...(phaseOnePending && !receivedSource ? { total_factura: recargoPurchase || c5ImportPurchase || evaluation.regime === 'criterio_caja' ? money(evaluation.total + Number(invoice.cuota_recargo || 0)) : evaluation.total, importe_pendiente: Math.abs(recargoPurchase || c5ImportPurchase || evaluation.regime === 'criterio_caja' ? money(evaluation.total + Number(invoice.cuota_recargo || 0)) : evaluation.total) } : {}) });
      return Response.json({ success: true, mode: 'saved', taxLine, evaluation });
  } finally {
    if (releaseAdvanceLocks) await releaseAdvanceLocks();
    if (reviewToken) await svc.entities.Invoice.updateMany({id:body.invoiceId,company_id:companyId,fiscal_review_lock_token:reviewToken},
      {$set:{fiscal_review_lock_token:'',fiscal_review_lock_started_at:''}});
  }
}

Deno.serve(async (req) => {
  let releaseAdvanceLocks: (() => Promise<void>) | null = null;
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const action = clean(body.action || 'bundle');
    const companyId = clean(body.companyId || user.data?.company_id || user.company_id);
    if (!companyId) return Response.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    let svc = base44.asServiceRole;
    if (['client_dossier','client_dossier_note','client_dossier_save_note','detector_fiscal'].includes(action)) {
      return await handleClientDossier({ req, svc, user, companyId, action, body, authorize });
    }
    const company = await svc.entities.Company.get(companyId).catch(() => null);
    if (!company) return Response.json({ error: 'Empresa no encontrada.' }, { status: 404 });
    let recurringSourceScope=null;
    if(action==='confirm_recurring_invoice_source'){
      try{recurringSourceScope=await recurringScope(svc,user,clean(body.template_id),companyId,authorize);
        if(!body.generation_token||recurringSourceScope.template.generation_lock_token!==body.generation_token)throw new RecurringDomainError('La reserva de emisión cambió. Reintenta desde la plantilla.');
        assertRecurringInvoice(await svc.entities.Invoice.get(clean(body.invoiceId)),recurringSourceScope);
      }catch(error){if(error instanceof RecurringDomainError)throw new PublicDomainError(error.message,error.status);throw error;}
    }
    const internalServiceEvaluation = action === 'evaluate' && user.is_service === true
      && /^service\+[a-f0-9-]+@no-reply\.base44\.com$/i.test(clean(user.email));
    if (!internalServiceEvaluation && !recurringSourceScope) await authorize(svc,user, companyId, company);
    if ((['save_invoice_tax_line','recover_recc_advance_lock','review_context'].includes(action) || action.includes('review_batch')) && !canProfessionallyValidate(user)) return Response.json({ error: 'Solo el asesor o administrador puede confirmar la clasificación fiscal de una factura.' }, { status: 403 });
    if (['bundle', 'save_invoice_tax_line', 'recc_advance_candidates','recover_recc_advance_lock','recc_book'].includes(action)) svc = queuedAccountingClient(base44.asServiceRole);

    if(action==='confirm_recc_fx_quote'){
      if(!canProfessionallyValidate(user))return Response.json({error:'Solo el asesor o administrador confirma cambios fiscales.'},{status:403});
      const invoice=await svc.entities.Invoice.get(clean(body.invoiceId));
      if(!invoice||invoice.company_id!==companyId)return Response.json({error:'Factura no accesible.'},{status:403});
      if(invoice.fiscal_regime!=='criterio_caja'||invoice.fiscal_review_status!=='validado'||invoiceCurrency(invoice)==='EUR')return Response.json({error:'Selecciona una factura RECC en divisa validada.'},{status:422});
      const previous=reccMetadata(invoice),quotes=reviewedFxQuotes(previous.fxQuotes,[body.quote],user.email,new Date().toISOString());
      const result=await svc.entities.Invoice.updateMany({id:invoice.id,company_id:companyId,recc_metadata:invoice.recc_metadata},{$set:{recc_metadata:JSON.stringify({...previous,fxQuotes:quotes})}});
      if(Number(result?.updated)!==1)return Response.json({error:'La factura cambió durante la revisión. Actualiza antes de confirmar.'},{status:409});
      return Response.json({success:true,quotes});
    }
    if (action === 'recover_recc_advance_lock') return Response.json(await recoverReccAdvanceLock(svc,companyId,clean(body.invoiceId),body,user.email));

    if (action === 'catalog') return Response.json({ success: true, ruleSetVersion: RULESET, regimes: REGIMES, postingSupport: Object.fromEntries(Object.values(REGIMES).flat().map(([code]) => [code, code === 'criterio_caja' ? 'revision_asesor_recc_v2' : SPECIAL_POSTING_PENDING.has(code) || code === 'mixto' ? 'pendiente_circuito_especial' : 'revision_asesor'])), operations: OPERATIONS, exemptionKeys: EXEMPTION_KEYS, models: MODEL_CATALOG.map(([code, name, authority, frequency]) => ({ code, name, authority, frequency })), sources: SOURCES });

    if (action.includes('review_batch') && action !== 'process_review_batch') return Response.json(await fiscalReviewBatch({
      svc:base44.asServiceRole,base44,companyId,user,save:()=>{throw new Error('Acción de lote sin procesamiento.');}},body));
    if (action === 'recover_invoice_review_lock') {
      if (!canProfessionallyValidate(user)) return Response.json({error:'Solo asesor o administrador.'},{status:403});
      const invoice=await svc.entities.Invoice.get(clean(body.invoiceId));
      if(!invoice||invoice.company_id!==companyId) return Response.json({error:'Factura no accesible.'},{status:403});
      if(!body.processStopped||!clean(body.reason)||!body.expectedToken||body.expectedToken!==invoice.fiscal_review_lock_token
        || !Number.isFinite(Date.parse(invoice.fiscal_review_lock_started_at))
        || Date.now()-Date.parse(invoice.fiscal_review_lock_started_at)<600000)
        return Response.json({error:'Espera diez minutos, confirma que el proceso terminó e indica motivo.'},{status:422});
      const result=await svc.entities.Invoice.updateMany({id:invoice.id,company_id:companyId,fiscal_review_lock_token:body.expectedToken},
        {$set:{fiscal_review_lock_token:'',fiscal_review_lock_started_at:'',fiscal_review_lock_recovery:{by:user.email,at:new Date().toISOString(),reason:clean(body.reason)}}});
      return Response.json({success:Number(result?.updated||0)===1});
    }
    const [profiles, activities, models, profileVersions] = await Promise.all([
      svc.entities.FiscalProfile.filter({ company_id: companyId, active: true }, '-reviewedAt', 20),
      svc.entities.FiscalActivity.filter({ company_id: companyId }, 'name', 5000),
      (!['save_invoice_tax_line','review_context','source_context','confirm_invoice_source','confirm_recurring_invoice_source','evaluate'].includes(action) && !action.includes('review_batch')) ? svc.entities.TaxModel.filter({ companyId }, 'codigo', 5000) : Promise.resolve([]),
      ['bundle', 'save_profile'].includes(action) ? svc.entities.FiscalProfileVersion.filter({ company_id: companyId }, '-version', 100) : Promise.resolve([]),
    ]);
    const profile = profiles?.[0] || null;

    if (action.includes('review_batch')) return Response.json(await fiscalReviewBatch({svc:base44.asServiceRole,base44,companyId,user,
      save:(input: any,batchId: string)=>saveInvoiceTaxLine({svc,profile,profiles,activities,companyId,user,lockHeld:true,batchId},input)},body));
    if (action === 'confirm_invoice_source') return await saveInvoiceTaxLine({svc,profile,profiles,activities,companyId,user,sourceCheck:true},body);
    if(action==='confirm_recurring_invoice_source')return await saveInvoiceTaxLine({svc,profile,profiles,activities,companyId,user,sourceCheck:true,sourceKind:'recurring'},body);
    if (action === 'review_context' || action === 'source_context') {
      const invoiceTaxLines = body.invoiceId ? await svc.entities.InvoiceTaxLine.filter({companyId,invoiceId:body.invoiceId},'lineNumber',100) : [];
      const invoicePayments = body.includePayments && body.invoiceId ? await svc.entities.InvoicePayment.filter({company_id:companyId,invoice_id:body.invoiceId},'payment_date',501) : [];
      return Response.json({success:true,profile,activities,invoiceTaxLines,invoicePayments:invoicePayments.length>500?[]:invoicePayments,
        invoicePaymentsTruncated:invoicePayments.length>500,regimes:REGIMES,operations:OPERATIONS,exemptionKeys:EXEMPTION_KEYS});
    }
    if (action === 'recc_advance_candidates') {
      const target = await svc.entities.Invoice.get(clean(body.invoiceId));
      if (!target || target.company_id !== companyId) return Response.json({ error: 'Factura no accesible.' }, { status: 403 });
      const nif = clean(target.tipo === 'emitida' ? target.cliente_nif : (target.proveedor_nif || target.cliente_nif)).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const rows = await listFiscalRows(svc.entities.Invoice, { company_id: companyId, fiscal_regime: 'criterio_caja' });
      const candidates = rows.filter((row: any) => row.id !== target.id && !row.anulada && row.tipo === target.tipo
        && row.fiscal_review_status === 'validado' && !!row.linked_journal_entry_id
        && clean(row.tipo === 'emitida' ? row.cliente_nif : (row.proveedor_nif || row.cliente_nif)).toUpperCase().replace(/[^A-Z0-9]/g, '') === nif
        && reccAdvanceMetadata(reccMetadata(row)).documentKind === 'advance')
        .map((row: any) => ({ id: row.id, number: row.numero_factura, date: row.fecha_operacion || row.fecha_emision, base: row.base_imponible, locked: !!clean(row.recc_application_lock_token), lockStartedAt: clean(row.recc_application_lock_started_at), recoverable: !!clean(row.recc_application_lock_token) && Date.now()-Date.parse(row.recc_application_lock_started_at)>=3600000 }));
      return Response.json({ success: true, candidates });
    }
    if (action === 'bundle') {
      const invoiceTaxLines=body.invoiceId?await svc.entities.InvoiceTaxLine.filter({companyId,invoiceId:clean(body.invoiceId)},'lineNumber',100):[];
      const invoicePayments=body.invoiceId?await svc.entities.InvoicePayment.filter({company_id:companyId,invoice_id:clean(body.invoiceId)},'payment_date',501):[];
      const invoicePaymentsTruncated=invoicePayments.length>500;
      const issuerSetups = await svc.entities.VerifactuIssuerSetup.filter({ company_id: companyId }, '-registered_at', 20).catch(() => null);
      const activeSetup = (issuerSetups || []).find((item: any) => item.custody_status !== 'revocada') || null;
      const certificateStatus = issuerSetups === null ? 'estado_no_disponible' : activeSetup ? 'referencia_registrada_sin_verificar' : 'sin_certificado_verificado';
      return Response.json({ success: true, ruleSetVersion: RULESET, profile, profileVersions, activities, models, invoiceTaxLines, invoicePayments: invoicePaymentsTruncated ? [] : invoicePayments, invoicePaymentsTruncated, recommendations: recommendedObligations(profile, activities), verifactuReadiness: { requested: profile?.usesVeriFactu === true, obligation: profile?.verifactuObligation || 'pendiente_confirmar', authentication: 'certificado_individual_del_emisor', certificateStatus, custodyRegion: 'europe-southwest1', gatewayStatus: 'no_desplegado', aeatTestStatus: 'no_validado', transmissionStatus: 'desactivada', activationAllowed: false, secretResource: ['admin','super_admin'].includes(clean(user?.role).toLowerCase()) ? activeSetup?.secret_resource || '' : undefined }, sources: SOURCES });
    }
    if (action === 'recc_book') {
      const year = Number(body.year);
      if (!Number.isInteger(year) || year < 2014 || year > 2100) return Response.json({ error: 'Ejercicio no válido.' }, { status: 400 });
      const allInvoices = await listFiscalRows(svc.entities.Invoice, { company_id: companyId, fiscal_regime: 'criterio_caja' });
      const invoices = allInvoices.filter((invoice: any) => !invoice.anulada
        && ['iva','igic',''].includes(clean(invoice.indirect_tax_kind))
        && Number(clean(invoice.fecha_operacion || invoice.fecha_emision).slice(0, 4)) <= year);
      // Cobros posteriores al límite legal también deben permanecer trazables en el libro del año del cobro.
      if (!invoices.length) return Response.json({ success: true, year, invoices: [], payments: [], issues: [], source: 'Invoice + InvoiceTaxLine + InvoicePayment', generatedAt: new Date().toISOString() });
      const ids = new Set(invoices.map((invoice: any) => invoice.id));
      const [allLines, allPayments] = await Promise.all([
        fiscalRowsByIds(svc.entities.InvoiceTaxLine,[...ids],{companyId},'invoiceId'),
        fiscalRowsByIds(svc.entities.InvoicePayment,[...ids],{company_id:companyId},'invoice_id'),
      ]);
      const lines = allLines.filter((line: any) => ids.has(line.invoiceId));
      const payments = allPayments.filter((payment: any) => ids.has(payment.invoice_id)).sort((a,b)=>String(a.payment_date).localeCompare(String(b.payment_date))||String(a.id).localeCompare(String(b.id)));
      const linesByInvoice = new Map<string, any[]>();
      const paymentsByInvoice = new Map<string, any[]>();
      for (const line of lines) {
        if (!linesByInvoice.has(line.invoiceId)) linesByInvoice.set(line.invoiceId, []);
        linesByInvoice.get(line.invoiceId)!.push(line);
      }
      for (const payment of payments) {
        if (!paymentsByInvoice.has(payment.invoice_id)) paymentsByInvoice.set(payment.invoice_id, []);
        paymentsByInvoice.get(payment.invoice_id)!.push(payment);
      }
      const relevantInvoices = invoices.filter((invoice: any) => {
        const operationYear = Number(clean(invoice.fecha_operacion || invoice.fecha_emision).slice(0, 4));
        return operationYear === year || operationYear === year - 1
          || (paymentsByInvoice.get(invoice.id) || []).some((payment: any) => clean(payment.payment_date).slice(0, 4) === String(year));
      });
      const relevantIds = new Set(relevantInvoices.map((invoice: any) => invoice.id));
      const relevantPayments = payments.filter((payment: any) => relevantIds.has(payment.invoice_id));
      const operationIds = [...new Set(relevantPayments.map((payment: any) => clean(payment.accounting_operation_id)).filter(Boolean))];
      const operations=await fiscalRowsByIds(svc.entities.AccountingPostingOperation,operationIds,{companyId});
      const operationById = new Map(operations.filter((operation: any) => operation?.companyId === companyId).map((operation: any) => [operation.id, operation]));
      const transactionIds = [...new Set(relevantPayments.map((payment: any) => clean(payment.bank_transaction_id)).filter(Boolean))];
      const transactions=await fiscalRowsByIds(svc.entities.BankTransaction,transactionIds,{company_id:companyId});
      const transactionById = new Map(transactions.filter((transaction: any) => transaction?.company_id === companyId).map((transaction: any) => [transaction.id, transaction]));
      const bankIds = [...new Set([...transactionById.values()].map((transaction: any) => clean(transaction.bank_account_id)).filter(Boolean))];
      const banks=await fiscalRowsByIds(svc.entities.BankAccount,bankIds,{company_id:companyId});
      const bankById = new Map(banks.filter((bank: any) => bank?.company_id === companyId).map((bank: any) => [bank.id, bank]));
      const issues: any[] = [];
      const bookInvoices = relevantInvoices.map((invoice: any) => {
        const invoiceLines = linesByInvoice.get(invoice.id) || [];
        const taxBreakdown = invoiceLines.map((line: any) => ({ lineNumber: Number(line.lineNumber || 1), rate: Number(line.rate || 0),
          base: money(line.base), quota: money(line.quota), deductibleQuota: money(line.deductibleQuota) }));
        const lineTotalsMatch = Math.abs(money(taxBreakdown.reduce((sum: number, item: any) => sum + item.base + item.quota, 0)) - money(Number(invoice.total_factura) + Number(invoice.importe_retencion || 0) - Number(invoice.cuota_recargo || 0))) <= 0.02
          && Math.abs(money(taxBreakdown.reduce((sum: number, item: any) => sum + item.base, 0)) - money(invoice.base_imponible)) <= 0.02
          && Math.abs(money(taxBreakdown.reduce((sum: number, item: any) => sum + item.quota, 0)) - money(invoice.cuota_iva)) <= 0.02;
        const uniqueLineNumbers = new Set(taxBreakdown.map((item: any) => item.lineNumber)).size === taxBreakdown.length;
        const valid = clean(invoice.fiscal_review_status) === 'validado' && invoiceLines.length > 0 && uniqueLineNumbers
          && invoiceLines.every((line: any) => clean(line.reviewStatus) === 'validado'
            && clean(line.regime) === 'criterio_caja' && clean(line.taxKind) === clean(invoice.indirect_tax_kind || 'iva'))
          && (invoiceLines.length === 1 || (lineTotalsMatch
            && invoiceLines.every((line: any) => clean(line.operationType) === 'subject_taxed')));
        if (!valid) issues.push({ invoiceId: invoice.id, reason: 'Factura RECC sin desglose de impuesto completo, coherente y validado por asesor.' });
        if (invoice.tipo === 'emitida' && !clean(invoice.coletilla_fiscal).toLocaleLowerCase('es-ES').includes('régimen especial del criterio de caja')) {
          issues.push({ invoiceId: invoice.id, reason: 'Factura emitida RECC sin la mención obligatoria en el documento guardado; revisar el PDF existente sin sobrescribirlo.' });
        }
        if (invoice.tipo === 'recibida' && !clean(invoice.fecha_recepcion)) issues.push({ invoiceId: invoice.id, reason: 'Falta fecha de recepción de la factura recibida.' });
        const invoicePayments = paymentsByInvoice.get(invoice.id) || [];
        const totalPaid = money(invoicePayments.filter((payment: any) => !payment.operation_status || payment.operation_status === 'committed')
          .reduce((sum: number, payment: any) => sum + Math.abs(Number(payment.amount) || 0), 0));
        if (totalPaid > Math.abs(money(invoice.total_factura)) + 0.01) issues.push({ invoiceId: invoice.id, reason: 'Los pagos superan el total de la factura.' });
        if (!invoicePayments.length && ['cobrada', 'parcial'].includes(clean(invoice.estado_cobro)) && !isZeroResidualReccFinal(invoice)) issues.push({ invoiceId: invoice.id, reason: 'La factura figura cobrada/pagada sin detalle de movimientos trazables.' });
        let forcedAmount=0,forcedAmountEur=invoiceCurrency(invoice)==='EUR'?0:null;
        if(!invoice.es_rectificativa&&!isZeroResidualReccFinal(invoice))try{
          if(invoicePayments.some(p=>p.operation_status&&p.operation_status!=='committed'))throw new PublicDomainError('Pagos pendientes: no se estima el devengo legal.');
          const schedule=reccSchedule({invoiceId:invoice.id,invoiceNet:Math.abs(Number(invoice.total_factura)),operationDate:invoice.fecha_operacion||invoice.fecha_emision,...reccMetadata(invoice),payments:invoicePayments.map(p=>({id:p.id,date:p.payment_date,amount:p.amount,status:p.operation_status})),corrections:reccCorrections(invoice,allInvoices,invoiceLines[0],allLines)});
          const forced=schedule.events.find(event=>['forced_deadline','insolvency'].includes(event.kind));forcedAmount=money(forced?.amount||0);
          if(forced&&(invoiceCurrency(invoice)==='EUR'||Number(forced.date.slice(0,4))<=year))forcedAmountEur=fxMoney(forcedAmount,taxFx(invoice,forced.date));
        }catch(error){forcedAmount=null;forcedAmountEur=null;issues.push({invoiceId:invoice.id,reason:error.message});}
        return { id: invoice.id, type: invoice.tipo,forcedAmount,forcedAmountEur, taxKind:invoice.indirect_tax_kind||'iva', currency:invoice.moneda||'EUR', number: invoice.numero_factura, operationDate: invoice.fecha_operacion || invoice.fecha_emision,
          issueDate: invoice.fecha_emision, receiptDate: invoice.fecha_recepcion || '', counterpartyName: invoice.tipo === 'emitida' ? invoice.cliente_nombre : (invoice.proveedor_nombre || invoice.cliente_nombre),
          counterpartyNif: invoice.tipo === 'emitida' ? invoice.cliente_nif : (invoice.proveedor_nif || invoice.cliente_nif),
          base: money(invoice.base_imponible), quota: money(invoice.cuota_iva), surchargeQuota: money(invoice.cuota_recargo), deductibleQuota: money(invoice.deductible_tax_amount), total: money(invoice.total_factura), taxBreakdown,
          forcedRecognitionDate: (() => { const op = clean(invoice.fecha_operacion || invoice.fecha_emision).slice(0, 10), deadline = `${Number(op.slice(0, 4)) + 1}-12-31`, insolvency = clean(reccMetadata(invoice).insolvencyDate); return insolvency > op && insolvency < deadline ? insolvency : deadline; })(), reviewStatus: valid ? 'validado' : 'pendiente_revision' };
      });
      const paymentIds = new Set<string>();
      const invoiceById = new Map(relevantInvoices.map((invoice: any) => [invoice.id, invoice]));
      const bookPayments = relevantPayments.map((payment: any) => {
        const invoice = invoiceById.get(payment.invoice_id);
        const operationDate = clean(invoice?.fecha_operacion || invoice?.fecha_emision).slice(0, 10);
        const paymentDate = clean(payment.payment_date).slice(0, 10);
        if (!clean(payment.id) || paymentIds.has(payment.id)) issues.push({ invoiceId: payment.invoice_id, paymentId: payment.id, reason: 'Identificador de pago duplicado o vacío.' });
        paymentIds.add(payment.id);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) || Number.isNaN(Date.parse(paymentDate))
          || new Date(paymentDate).toISOString().slice(0, 10) !== paymentDate || (paymentDate < operationDate && reccMetadata(invoice).advanceConfirmed !== true)
          || !Number.isFinite(Number(payment.amount)) || Number(payment.amount) <= 0
          || clean(payment.currency||'EUR').toUpperCase() !== invoiceCurrency(invoice)
          || (invoiceCurrency(invoice)!=='EUR'&&(!Number.isFinite(Number(payment.amount_eur))||Number(payment.amount_eur)<=0))) {
          issues.push({ invoiceId: payment.invoice_id, paymentId: payment.id, reason: 'Fecha, importe o moneda del pago incompatible con RECC.' });
        }
        const operationId = clean(payment.accounting_operation_id);
        const operationConfirmed = !operationId || operationById.get(operationId)?.status === 'committed';
        const confirmed = (!payment.operation_status || payment.operation_status === 'committed') && operationConfirmed;
        const transaction = transactionById.get(clean(payment.bank_transaction_id));
        const bank = transaction ? bankById.get(clean(transaction.bank_account_id)) : null;
        if (!confirmed) issues.push({ invoiceId: payment.invoice_id, paymentId: payment.id, reason: 'Pago o asiento asociado no confirmado.' });
        if (payment.bank_transaction_id && !transaction) issues.push({ invoiceId: payment.invoice_id, paymentId: payment.id, reason: 'Movimiento bancario de origen no localizado.' });
        if (!clean(payment.method)) issues.push({ invoiceId: payment.invoice_id, paymentId: payment.id, reason: 'Falta el medio de cobro o pago.' });
        return { id: payment.id, invoiceId: payment.invoice_id, date: payment.payment_date, amount: money(payment.amount), currency:payment.currency||'EUR', amountEur:invoiceCurrency(invoice)==='EUR'?money(payment.amount):money(payment.amount_eur), exchangeRate:payment.exchange_rate||1, taxExchangeRate:payment.tax_exchange_rate||1, method: payment.method || '',
          reference: payment.reference || '', origin: payment.origin || '', bankTransactionId: payment.bank_transaction_id || '',
          bankAccount: bank?.iban || '', confirmed };
      });
      return Response.json({ success: true, year, invoices: bookInvoices, payments: bookPayments, issues,
        source: 'Invoice + InvoiceTaxLine + InvoicePayment + BankTransaction', generatedAt: new Date().toISOString() });
    }
    if (action === 'register_verifactu_vault_reference') {
      if (!['admin', 'super_admin'].includes(clean(user?.role).toLowerCase())) return Response.json({ error: 'Solo administración puede registrar la referencia de custodia.' }, { status: 403 });
      const secretResource = clean(body.secretResource);
      if (!/^projects\/plasma-minutia-510419-c4\/locations\/europe-southwest1\/secrets\/[A-Za-z0-9_-]{1,255}$/.test(secretResource)) {
        return Response.json({ error: 'Indica solo el identificador del secreto regional de Taxea en Madrid; nunca el certificado ni su contraseña.' }, { status: 400 });
      }
      const rows = await svc.entities.VerifactuIssuerSetup.filter({ company_id: companyId }, '-registered_at', 20);
      const current = (rows || []).find((item: any) => item.custody_status !== 'revocada');
      if (current?.secret_resource === secretResource) return Response.json({ success: true, duplicate: true, certificateStatus: 'referencia_registrada_sin_verificar' });
      if (current) return Response.json({ error: 'Ya existe una referencia activa. Revócala y verifica la rotación antes de asociar otra.' }, { status: 409 });
      await svc.entities.VerifactuIssuerSetup.create({ company_id: companyId, secret_resource: secretResource, custody_status: 'referencia_registrada_sin_verificar', registered_at: new Date().toISOString(), registered_by: user.email });
      return Response.json({ success: true, certificateStatus: 'referencia_registrada_sin_verificar', activationAllowed: false });
    }
    if (action === 'evaluate') {
      const evaluation = body.requireValidatedProfile === true && (profiles || []).length !== 1
        ? { status: 'blocked', reviewRequired: true, confidence: 0, reasons: ['Debe existir un único perfil fiscal activo y validado para esta empresa.'], ruleSetVersion: RULESET }
        : evaluate(profile, activities, body);
      return Response.json({ success: true, evaluation, ruleSetVersion: RULESET });
    }

    if (action === 'save_profile') {
      const data = body.profile || {};
      const allowed = ['fiscalName','taxId','entityType','mainTerritory','taxGroupId','taxGroupRole','taxAuthority','filingFrequency','fiscalYear','active','isLargeCompany','isREDEME','usesSII','usesVeriFactu','verifactuObligation','indirectTaxDefault','defaultVatRate','defaultIgicRate','subjectToIRPF','irpfEstimation','irpfImputationMethod','irpfImputationMethodConfirmed','irpfCashMethodEffectiveFrom','irpfCashMethodMinimumUntil','defaultWithholdingRate','professionalActivityStartDate','isProfessionalWithRetention','isPropertyLessor','retainedIncomePercent','model130ExemptionConfirmed','model130TerritorialRelief','model130TerritorialReliefConfirmed','repepStatus','repepEffectiveFrom','repepEffectiveUntil','repepCensusConfirmed','repepPreviousTurnover','repepOptionFiledOn','paysEmploymentOrProfessionalIncome','paysUrbanRent','paysCapitalIncome','hasNonResidentOperations','hasThirdPartyReporting','profileStatus','censusValidationSource','notes','effectiveFrom','lastChangeReason'];
      if (data.taxGroupRole && !['sin_grupo','dominante','dependiente'].includes(data.taxGroupRole)) throw new PublicDomainError('Rol del grupo fiscal no admitido.');
      if (['dominante','dependiente'].includes(data.taxGroupRole ?? profile?.taxGroupRole) && !clean(data.taxGroupId ?? profile?.taxGroupId)) throw new PublicDomainError('Indica el identificador del grupo fiscal antes de confirmar el rol.');
      if (data.verifactuObligation !== undefined && !['pendiente_confirmar','obligado','voluntario','excluido'].includes(data.verifactuObligation)) throw new PublicDomainError('Clasificación VERI*FACTU no admitida.');
      if ((data.usesVeriFactu ?? profile?.usesVeriFactu) === true && (data.verifactuObligation ?? profile?.verifactuObligation) === 'excluido') throw new PublicDomainError('No puede solicitarse VERI*FACTU para un perfil clasificado como excluido.');
      const now = new Date().toISOString();
      const effectiveFrom = clean(data.effectiveFrom || profile?.effectiveFrom || now.slice(0, 10));
      const changeSummary = clean(data.lastChangeReason || body.changeSummary || 'Actualización del perfil fiscal').slice(0, 1000);
      const payload: any = { company_id: companyId, active: data.active !== false, ruleSetVersion: RULESET, effectiveFrom, lastChangeReason: changeSummary, reviewedAt: now, reviewedBy: user.email };
      for (const key of allowed) if (data[key] !== undefined) payload[key] = data[key];
      if (!canProfessionallyValidate(user)) {
        payload.profileStatus = 'pendiente_revision';
        payload.reviewedBy = '';
        payload.reviewedAt = undefined;
      }
      if (!clean(payload.fiscalName || profile?.fiscalName) || !clean(payload.mainTerritory || profile?.mainTerritory)) throw new PublicDomainError('Nombre fiscal y territorio son obligatorios.');
      if(payload.profileStatus==='validado_asesor') validateRepepProfile({...profile,...payload});
      const snapshot = Object.fromEntries(allowed.filter(key => key !== 'lastChangeReason').map(key => [key, payload[key] !== undefined ? payload[key] : profile?.[key] !== undefined ? profile[key] : PROFILE_SNAPSHOT_DEFAULTS[key]]));
      snapshot.ruleSetVersion = RULESET;
      const contentHash = await sha256(snapshot);
      const latestVersion = [...(profileVersions || [])].sort((a: any, b: any) => Number(b.version || 0) - Number(a.version || 0))[0] || null;
      const version = latestVersion?.snapshot_hash === contentHash ? Number(latestVersion.version || 1) : Number(latestVersion?.version || 0) + 1;
      payload.version = version;
      payload.contentHash = contentHash;
      const saved = profile ? await svc.entities.FiscalProfile.update(profile.id, payload) : await svc.entities.FiscalProfile.create(payload);
      let versionRecord = latestVersion;
      let versionCreated = false;
      if (!latestVersion || latestVersion.snapshot_hash !== contentHash) {
        for (const row of (profileVersions || []).filter((item: any) => item.status === 'active')) {
          await svc.entities.FiscalProfileVersion.update(row.id, { status: 'superseded', effective_until: effectiveFrom, reviewed_at: now, reviewed_by: user.email });
        }
        versionRecord = await svc.entities.FiscalProfileVersion.create({
          company_id: companyId, fiscal_profile_id: saved.id, version, effective_from: effectiveFrom, status: 'active',
          snapshot, snapshot_hash: contentHash, change_summary: changeSummary, changed_by: user.email, changed_at: now,
          reviewed_by: payload.profileStatus === 'validado_asesor' ? user.email : '', reviewed_at: payload.profileStatus === 'validado_asesor' ? now : undefined,
          rule_set_version: RULESET,
        });
        versionCreated = true;
      }
      return Response.json({ success: true, profile: saved, profileVersion: versionRecord, versionCreated, recommendations: recommendedObligations(saved, activities), ruleSetVersion: RULESET });
    }

    if (action === 'save_activity') {
      const data = body.activity || {};
      const existing = data.id ? activities.find(item => item.id === data.id) : null;
      const allowed = ['fiscalProfileId','name','iaeCode','iaeActivityCode','cnaeCode','startDate','endDate','sectorId','territory','activityType','indirectTax','indirectTaxRegime','incomeDefaultTreatment','expenseDefaultTreatment','deductionRight','proRataPercent','defaultTaxRate','defaultWithholdingRate','exemptionKey','exemptionLegalBasis','newProfessionalRateConfirmed','retentionIncomePercent','model130Treatment','hasIntraCommunityOperations','accountingDefaults','expectedModels','automationLevel','active','notes'];
      const payload: any = { company_id: companyId, fiscalProfileId: profile?.id || data.fiscalProfileId || '', active: data.active !== false, ruleSetVersion: RULESET, reviewedAt: new Date().toISOString(), reviewedBy: user.email };
      for (const key of allowed) if (data[key] !== undefined) payload[key] = data[key];
      if (!clean(payload.name || existing?.name) || !clean(payload.activityType || existing?.activityType) || !clean(payload.indirectTax || existing?.indirectTax)) throw new PublicDomainError('Nombre, tipo de actividad e impuesto indirecto son obligatorios.');
      const selectedTax = clean(payload.indirectTax || existing?.indirectTax);
      const selectedRegime = clean(payload.indirectTaxRegime || existing?.indirectTaxRegime || 'general');
      if (!REGIMES[selectedTax]?.some(([code]) => code === selectedRegime)) throw Object.assign(new PublicDomainError('El régimen especial no corresponde al impuesto indirecto de la actividad.'), { status: 422 });
      if (selectedTax === 'mixto' && selectedRegime !== 'mixto') throw Object.assign(new PublicDomainError('La actividad mixta debe clasificarse por operación antes de contabilizar.'), { status: 422 });
      const proRata = payload.proRataPercent ?? existing?.proRataPercent;
      if (proRata != null && (!Number.isFinite(Number(proRata)) || Number(proRata) < 0 || Number(proRata) > 100)) throw Object.assign(new PublicDomainError('La prorrata debe estar entre 0 y 100 %.'), { status: 422 });
      if(payload.endDate && payload.startDate && payload.endDate < payload.startDate) throw new PublicDomainError('La fecha final de la actividad no puede preceder a su inicio.');
      if(['prorrata_general','prorrata_especial','sector_diferenciado'].includes(payload.deductionRight || existing?.deductionRight) && proRata != null) payload.proRataPercent=Math.ceil(Number(proRata));
      const saved = existing ? await svc.entities.FiscalActivity.update(existing.id, payload) : await svc.entities.FiscalActivity.create(payload);
      if (profile?.profileStatus === 'validado_asesor') await svc.entities.FiscalProfile.update(profile.id, { profileStatus: 'pendiente_revision', lastChangeReason: 'Actividad fiscal modificada; requiere nueva validación del asesor.' });
      const next = existing ? activities.map(item => item.id === saved.id ? saved : item) : [...activities, saved];
      return Response.json({ success: true, activity: saved, recommendations: recommendedObligations(profile, next), ruleSetVersion: RULESET });
    }

    if (action === 'deactivate_activity') {
      const existing = activities.find(item => item.id === body.activityId);
      if (!existing) throw new PublicDomainError('Actividad no encontrada.');
      const saved = await svc.entities.FiscalActivity.update(existing.id, { active: false, reviewedAt: new Date().toISOString(), reviewedBy: user.email, notes: `${existing.notes ? `${existing.notes}\n` : ''}Desactivada sin borrar historico.`.slice(0, 4000) });
      if (profile?.profileStatus === 'validado_asesor') await svc.entities.FiscalProfile.update(profile.id, { profileStatus: 'pendiente_revision', lastChangeReason: 'Actividad fiscal desactivada; requiere nueva validación del asesor.' });
      return Response.json({ success: true, activity: saved });
    }

    if (action === 'sync_obligations') {
      const recommendations = recommendedObligations(profile, activities);
      if (body.apply !== true) return Response.json({ success: true, mode: 'dry_run', recommendations });
      const existingByCode = new Map((models || []).map(item => [clean(item.codigo), item]));
      const created: string[] = [];
      const preserved: string[] = [];
      for (const item of recommendations) {
        const current = existingByCode.get(item.code);
        if (current) { preserved.push(current.id); continue; }
        const payload = { nombre: item.name, impuesto: ['303','309','322','353','369','390'].includes(item.code) ? 'IVA' : ['400','412','415','416','417','418','419','420','421','422','424','425'].includes(item.code) ? 'IGIC' : ['130','131','210','216','296'].includes(item.code) ? 'IRPF' : ['111','115','123','180','190','193'].includes(item.code) ? 'Retenciones' : 'Otro', administracion: item.authority, periodicidad: item.frequency, activo: false, fuenteValidacion: 'pendiente_confirmar', estadoImplementacion: 'propuesta', observaciones: `Propuesta ${RULESET}: ${item.reasons.join('; ')}` };
        const row = await svc.entities.TaxModel.create({ companyId, codigo: item.code, ...payload });
        created.push(row.id);
      }
      return Response.json({ success: true, mode: 'apply', created: created.length, preserved: preserved.length, recommendations });
    }

    if (action === 'save_manual_obligation') {
      if (!canProfessionallyValidate(user)) return Response.json({ error: 'Solo el asesor o administrador puede confirmar una obligación fiscal.' }, { status: 403 });
      if (!clean(body.reason)) return Response.json({ error: 'La confirmación o desactivación exige motivo trazable.' }, { status: 422 });
      const code = clean(body.code);
      const model = MODEL_CATALOG.find(item => item[0] === code);
      if (!model) throw new PublicDomainError('Modelo fiscal no incluido en el catalogo oficial configurado.');
      const current = (models || []).find(item => clean(item.codigo) === code);
      const tax = ['303','309','322','353','368','369','390'].includes(code) ? 'IVA' : ['400','412','414','415','416','417','418','419','420','421','422','424','425'].includes(code) ? 'IGIC' : ['130','131','210','216','296'].includes(code) ? 'IRPF' : ['111','115','123','180','190','193'].includes(code) ? 'Retenciones' : 'Otro';
      const payload = { nombre: model[1], impuesto: tax, administracion: model[2], periodicidad: model[3], activo: body.active !== false, fuenteValidacion: 'criterio_asesor', estadoImplementacion: 'configuracion', observaciones: `Seleccion manual trazada ${RULESET}: ${clean(body.reason) || 'obligacion confirmada por usuario o asesor'}` };
      const saved = current ? await svc.entities.TaxModel.update(current.id, payload) : await svc.entities.TaxModel.create({ companyId, codigo: code, ...payload });
      return Response.json({ success: true, model: saved, mode: current ? 'updated' : 'created' });
    }

    if (action === 'save_invoice_tax_line') return await saveInvoiceTaxLine({svc,profile,profiles,activities,companyId,user},body);

    return Response.json({ error: 'Accion fiscal no soportada.' }, { status: 400 });
  } catch (error) {
    return publicServiceFailure(error,'fiscalOperations');
  } finally {
    if (releaseAdvanceLocks) try { await releaseAdvanceLocks(); } catch (error) { console.error('[RECC lock release]', error.message); }
  }
});
