const text = (value, limit = 180) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(text(value, 16)) ? value : '';
const inPeriod = (from, until, today) => (!date(from) || from <= today) && (!date(until) || until >= today);
const territories = ['peninsula_baleares', 'canarias', 'ceuta_melilla', 'ue', 'no_ue'];
const recognizedTaxes = ['iva', 'igic', 'exento', 'mixto', 'no_aplica'];
const indirectRegimesWithoutDeduction = new Set(['exenta_limitada', 'pequeno_empresario_igic', 'comerciante_minorista_igic']);
const verifiedModelSources = new Set(['certificado_censal', 'criterio_asesor']);

export function currentExpenseProfile({ company, profiles, activities, models = [], today, activityId }) {
  const year = Number(today.slice(0, 4));
  const current = profiles
    .filter(row => row.company_id === company.id && row.active === true &&
      (!row.fiscalYear || Number(row.fiscalYear) === year) && inPeriod(row.effectiveFrom, null, today))
    .sort((a, b) => text(b.effectiveFrom, 10).localeCompare(text(a.effectiveFrom, 10)) ||
      Number(b.profileStatus === 'validado_asesor') - Number(a.profileStatus === 'validado_asesor'))[0];
  const confirmed = current?.profileStatus === 'validado_asesor';
  const currentActivities = activities
    .filter(row => row.company_id === company.id && row.active !== false &&
      (!row.fiscalProfileId || row.fiscalProfileId === current?.id) && inPeriod(row.startDate, row.endDate, today))
    .map(row => ({
      id: text(row.id, 128),
      name: text(row.name),
      code: text(row.iaeCode || row.iaeActivityCode, 32),
      cnae: text(row.cnaeCode, 32),
      type: text(row.activityType, 32),
      territory: text(row.territory, 32),
      indirectTax: text(row.indirectTax, 24),
      indirectRegime: text(row.indirectTaxRegime, 48),
      deductionRight: text(row.deductionRight, 32),
      deductionPercent: Number.isFinite(row.proRataPercent) && row.proRataPercent >= 0 && row.proRataPercent <= 100
        ? row.proRataPercent : null,
    }))
    .filter(row => row.id && (row.name || row.code || row.cnae));
  if (!currentActivities.length && (text(company.actividad) || text(company.epigrafe_iae))) {
    currentActivities.push({ id: 'actividad-declarada', name: text(company.actividad), code: text(company.epigrafe_iae, 32), cnae: '', type: '' });
  }
  const selected = activityId ? currentActivities.find(row => row.id === activityId) : currentActivities[0];
  if (activityId && !selected) return null;

  const legalForm = text(company.regimen_fiscal, 32);
  const isOrdinaryCompany = ['sociedad_limitada', 'sociedad_anonima'].includes(legalForm);
  const isIndividual = ['autonomo', 'profesional', 'empresario_individual'].includes(legalForm);
  const classification = current?.entityType;
  const obligations = new Set(models.filter(model => model.companyId === company.id && model.activo === true &&
    verifiedModelSources.has(model.fuenteValidacion) && inPeriod(model.fechaAlta, model.fechaBaja, today)).map(model => model.codigo));
  const hasDirect = obligations.has('130');
  const hasModules = obligations.has('131');
  const hasCorporate = obligations.has('200');
  const explicitMethod = current?.subjectToIRPF === true && current.irpfEstimation !== 'no_aplica' ? text(current.irpfEstimation, 32) : '';
  const conflicting = (isOrdinaryCompany && (current?.subjectToIRPF === true || classification === 'autonomo')) ||
    (isIndividual && classification === 'sociedad') ||
    (hasCorporate && (hasDirect || hasModules || isIndividual || current?.subjectToIRPF === true)) ||
    ((isOrdinaryCompany || classification === 'sociedad') && (hasDirect || hasModules));
  const taxType = conflicting ? 'unknown' :
    current?.subjectToIRPF === true || hasDirect || hasModules ? 'IRPF' :
    (confirmed && classification === 'sociedad') || (isOrdinaryCompany && !classification) || hasCorporate ? 'IS' :
    isIndividual || classification === 'autonomo' ? 'IRPF' : 'unknown';
  const methodConflict = (hasDirect && hasModules) || (hasDirect && explicitMethod === 'objetiva_modulos') ||
    (hasModules && explicitMethod.startsWith('directa'));
  const calculationMethod = taxType === 'IRPF' && !methodConflict
    ? explicitMethod || (hasDirect ? 'directa' : hasModules ? 'objetiva_modulos' : '') : '';
  const territoryValue = selected?.territory || current?.mainTerritory;
  const fiscalAddress = text(company.direccion_fiscal, 500);
  const foralAddress = /\b(?:01|20|31|48)\d{3}\b/.test(fiscalAddress);
  const territory = foralAddress ? 'foral' : territories.includes(territoryValue) ? territoryValue : '';
  const rawTax = selected?.indirectTax || current?.indirectTaxDefault || company.tipo_impuesto;
  const indirectTax = {
    kind: recognizedTaxes.includes(rawTax) ? rawTax : '',
    regime: selected?.indirectRegime || '',
    deductionRight: selected?.deductionRight || '',
    deductionPercent: null,
  };
  const repepCurrent = confirmed && current.repepStatus === 'incluido' && Boolean(date(current.repepEffectiveFrom)) &&
    inPeriod(current.repepEffectiveFrom, current.repepEffectiveUntil, today);
  if (indirectTax.kind === 'igic' && repepCurrent && !indirectTax.regime) {
    indirectTax.regime = 'pequeno_empresario_igic';
  }
  if (indirectRegimesWithoutDeduction.has(indirectTax.regime) || indirectTax.deductionRight === 'sin_derecho') {
    indirectTax.deductionPercent = 0;
  } else if (['prorrata_general', 'prorrata_especial'].includes(indirectTax.deductionRight)) {
    indirectTax.deductionPercent = selected?.deductionPercent ?? null;
  }

  return {
    activities: currentActivities.map(({ id, name, code, cnae, type }) => ({ id, name, code, cnae, type })),
    selectedActivityId: selected?.id || '',
    selectedActivity: selected ? { name: selected.name, code: selected.code, cnae: selected.cnae, type: selected.type } : null,
    profileStatus: text(current?.profileStatus, 32),
    confirmed,
    taxType,
    calculationMethod,
    territory,
    indirectTax,
    modelEvidence: confirmed ? 'perfil_asesor' : hasDirect || hasModules || hasCorporate ? 'obligacion_validada' : '',
  };
}
