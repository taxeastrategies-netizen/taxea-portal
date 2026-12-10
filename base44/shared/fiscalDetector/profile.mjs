import { MUNICIPALITIES } from './municipalities.mjs';

export const REGIONS = {
  '01': 'Andalucía', '02': 'Aragón', '03': 'Principado de Asturias', '04': 'Illes Balears',
  '05': 'Canarias', '06': 'Cantabria', '07': 'Castilla y León', '08': 'Castilla-La Mancha',
  '09': 'Cataluña', '10': 'Comunitat Valenciana', '11': 'Extremadura', '12': 'Galicia',
  '13': 'Comunidad de Madrid', '14': 'Región de Murcia', '15': 'Comunidad Foral de Navarra',
  '16': 'País Vasco', '17': 'La Rioja', '18': 'Ceuta', '19': 'Melilla',
};

const provinces = {
  '01': ['16', 'Álava', 'Araba', 'Vitoria-Gasteiz'], '02': ['08', 'Albacete'],
  '03': ['10', 'Alicante', 'Alacant'], '04': ['01', 'Almería'], '05': ['07', 'Ávila'],
  '06': ['11', 'Badajoz'], '07': ['04', 'Baleares', 'Palma de Mallorca', 'Palma', 'Mallorca', 'Menorca', 'Ibiza', 'Eivissa', 'Formentera'],
  '08': ['09', 'Barcelona'], '09': ['07', 'Burgos'], '10': ['11', 'Cáceres'],
  '11': ['01', 'Cádiz'], '12': ['10', 'Castellón', 'Castelló'], '13': ['08', 'Ciudad Real'],
  '14': ['01', 'Córdoba'], '15': ['12', 'A Coruña', 'La Coruña', 'Coruña'], '16': ['08', 'Cuenca'],
  '17': ['09', 'Gerona', 'Girona'], '18': ['01', 'Granada'], '19': ['08', 'Guadalajara'],
  '20': ['16', 'Guipúzcoa', 'Gipuzkoa', 'Donostia', 'San Sebastián'], '21': ['01', 'Huelva'],
  '22': ['02', 'Huesca'], '23': ['01', 'Jaén'], '24': ['07', 'León'], '25': ['09', 'Lérida', 'Lleida'],
  '26': ['17', 'Logroño'], '27': ['12', 'Lugo'], '28': ['13', 'Madrid'], '29': ['01', 'Málaga'],
  '30': ['14', 'Murcia'], '31': ['15', 'Navarra', 'Nafarroa', 'Pamplona', 'Iruña'],
  '32': ['12', 'Orense', 'Ourense'], '33': ['03', 'Asturias', 'Oviedo', 'Gijón'],
  '34': ['07', 'Palencia'], '35': ['05', 'Las Palmas', 'Las Palmas de Gran Canaria', 'Gran Canaria', 'Lanzarote', 'Fuerteventura'],
  '36': ['12', 'Pontevedra', 'Vigo'], '37': ['07', 'Salamanca'],
  '38': ['05', 'Santa Cruz de Tenerife', 'Tenerife', 'La Palma', 'La Gomera', 'El Hierro'],
  '39': ['06', 'Santander'], '40': ['07', 'Segovia'], '41': ['01', 'Sevilla'], '42': ['07', 'Soria'],
  '43': ['09', 'Tarragona'], '44': ['02', 'Teruel'], '45': ['08', 'Toledo'],
  '46': ['10', 'Valencia', 'València'], '47': ['07', 'Valladolid'],
  '48': ['16', 'Vizcaya', 'Bizkaia', 'Bilbao'], '49': ['07', 'Zamora'], '50': ['02', 'Zaragoza'],
  '51': ['18'], '52': ['19'],
};

const normalized = value => String(value ?? '').normalize('NFD')
  .replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const administrativeNames = new Map([
  ...Object.entries(REGIONS).map(([code, name]) => [normalized(name), { region: code, province: null }]),
  ...Object.entries(provinces).flatMap(([province, [region, ...names]]) =>
    names.map(name => [normalized(name), { region, province }])),
  ...Object.entries({
    catalana: '09', catalunya: '09', 'comunidad valenciana': '10', 'castilla leon': '07',
    'castilla la mancha': '08', 'castilla y la mancha': '08', euskadi: '16', 'islas baleares': '04',
    'islas canarias': '05', 's c de tenerife': '05', 'sta cruz de tenerife': '05',
  }).map(([alias, region]) => [alias, { region, province: null }]),
]);

const municipalityNames = new Map();
for (const [province, towns] of Object.entries(MUNICIPALITIES)) {
  for (const town of towns) {
    for (const variant of town.split('/')) {
      const name = normalized(variant.replace(/^([^,]+),\s*(.+)$/u, '$2 $1'));
      if (!municipalityNames.has(name)) municipalityNames.set(name, new Set());
      municipalityNames.get(name).add(province);
    }
  }
}

const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const residentForms = new Set(['autonomo', 'profesional', 'empresario_individual']);
const companyForms = new Set(['sociedad', 'sociedad_limitada', 'sociedad_anonima']);
const confirmedModelSources = new Set(['certificado_censal', 'criterio_asesor', 'alta_manual']);
const profileIncomeTax = profile => companyForms.has(profile?.entityType) ? 'IS'
  : profile?.subjectToIRPF === true || residentForms.has(profile?.entityType) ? 'IRPF' : null;

const byProvince = province => ({ region: provinces[province][0], province });

function namedLocations(name) {
  const administrative = administrativeNames.get(name);
  if (administrative) return [administrative];
  return [...(municipalityNames.get(name) || [])].map(byProvince);
}

function localityGroups(part) {
  const raw = normalized(part).replace(/(?:^| )(?:c p |cp |codigo postal )?\d{5}(?= |$)/gu, ' ')
    .replace(/^(?:provincia|municipio|localidad)(?: de)? /u, '').replace(/\s+/gu, ' ').trim();
  const countryless = raw.replace(/(?:^| )(?:espana|esp|es|spain)$/u, '').trim();
  const road = /^(?:c|cl|calle|av|avda|avenida|plaza|paseo|pg|carretera|ctra|camino|rue|street)\b/u;
  const name = road.test(countryless)
    ? countryless.match(/\b\d{1,4}[a-z]? +([a-z].*)$/u)?.[1] || ''
    : countryless;
  const group = namedLocations(name);
  if (group.length > 0) return [group];
  const words = name.split(' ');
  for (let split = words.length - 1; split > 0; split--) {
    const first = namedLocations(words.slice(0, split).join(' '));
    const second = namedLocations(words.slice(split).join(' '));
    if (first.length && second.length) return [first, second];
  }
  return [];
}

export function inferAddress(address) {
  if (typeof address !== 'string') return { region: null, province: null, conflict: false };
  const value = address.slice(0, 1000);
  const postalProvinces = [...new Set([...value.matchAll(/(?:^|[^\p{L}\d])(\d{5})(?=$|[^\p{L}\d])/gu)]
    .map(match => match[1].slice(0, 2)).filter(code => Object.hasOwn(provinces, code)))];
  const groups = [
    ...postalProvinces.map(province => [byProvince(province)]),
    ...value.split(/[,;\n|()]+/u).flatMap(localityGroups),
  ];
  if (!groups.length) return { region: null, province: null, conflict: false };
  const regions = [...new Set(groups[0].map(candidate => candidate.region))]
    .filter(region => groups.every(group => group.some(candidate => candidate.region === region)));
  if (regions.length !== 1) return { region: null, province: null, conflict: true };
  const [region] = regions;
  const narrowed = groups.map(group => group.filter(candidate => candidate.region === region));
  const provinceCodes = [...new Set(narrowed.flat().map(candidate => candidate.province).filter(Boolean))]
    .filter(code => narrowed.every(group => group.some(candidate => !candidate.province || candidate.province === code)));
  if (region === '16' && !provinceCodes.length && narrowed.some(group => group.some(candidate => candidate.province))) {
    return { region: null, province: null, conflict: true };
  }
  return { region, province: provinceCodes.length === 1 ? provinceCodes[0] : null, conflict: false };
}

function scopedProfile(profiles, companyId, asOf) {
  return profiles.filter(row => row?.company_id === companyId && row.active === true &&
    validDate(row.effectiveFrom) && row.effectiveFrom <= asOf)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] || null;
}

function confirmedTaxes(models, companyId, asOf) {
  const taxes = new Set();
  for (const model of models) {
    const recorded = typeof model?.created_date === 'string' ? model.created_date.slice(0, 10) : '';
    const start = validDate(model?.fechaAlta) ? model.fechaAlta : recorded;
    if (model?.companyId !== companyId || !confirmedModelSources.has(model.fuenteValidacion) ||
        !validDate(start) || start > asOf ||
        (validDate(model.fechaBaja) && model.fechaBaja < asOf) || (model.activo === false && !validDate(model.fechaBaja))) continue;
    const code = String(model.codigo || '').trim();
    if (['100','130','131'].includes(code)) taxes.add('IRPF');
    if (['200','202','220','222'].includes(code)) taxes.add('IS');
  }
  return taxes;
}

export function deriveDetectorProfile({ company, profiles = [], models = [], year, today }) {
  const asOf = [today, year + '-12-31'].sort()[0];
  const profile = scopedProfile(profiles, company.id, asOf);
  const validated = profile?.profileStatus === 'validado_asesor';
  const declared = company.regimen_fiscal;
  const declaredTax = residentForms.has(declared) ? 'IRPF' : companyForms.has(declared) ? 'IS' : null;
  const profileTax = profileIncomeTax(profile);
  const laterProfile = !profile && Number(today.slice(0, 4)) > year ? scopedProfile(profiles, company.id, today) : null;
  const laterTax = laterProfile?.profileStatus === 'validado_asesor' ? profileIncomeTax(laterProfile) : null;
  const taxMatches = confirmedTaxes(models, company.id, asOf);
  const warnings = [];
  let tax = null;
  let classification = 'missing';
  let historicalLegalFormReference = false;
  if (taxMatches.size > 1 || (validated && profileTax && taxMatches.size && !taxMatches.has(profileTax)) ||
      (validated && profileTax === 'IS' && profile?.subjectToIRPF === true)) {
    warnings.push('Los modelos y el perfil fiscal requieren revisión para confirmar el impuesto del ejercicio.');
  } else if (taxMatches.size === 1) {
    tax = [...taxMatches][0];
    classification = 'confirmed';
  } else if (validated && profileTax) {
    tax = profileTax;
    classification = 'confirmed';
  } else if (declaredTax || profileTax === 'IS' || profile?.subjectToIRPF === true || laterTax) {
    tax = declaredTax || profileTax || laterTax;
    classification = 'declared';
    historicalLegalFormReference = !declaredTax && !profileTax && Boolean(laterTax);
    warnings.push(historicalLegalFormReference
      ? 'El perfil fiscal validado es posterior a este ejercicio. El catálogo anterior se muestra como referencia según la forma jurídica actual.'
      : 'Impuesto orientativo según los datos de Ajustes. Confirma su aplicación en el ejercicio seleccionado.');
  } else {
    warnings.push('Confirma el encuadramiento del perfil en Ajustes o con Taxea para ver el catálogo de su impuesto.');
  }

  const detected = inferAddress(company.direccion_fiscal);
  let region = detected.region;
  let province = detected.province;
  let territoryStatus = region ? 'inferred' : 'missing';
  const validatedTerritory = validated ? profile.mainTerritory : null;
  const foreign = ['ue','no_ue'].includes(validatedTerritory);
  const portableTerritory = {
    '05': 'canarias', '18': 'ceuta_melilla', '19': 'ceuta_melilla',
  };
  const disagreement = region && validatedTerritory && !foreign &&
    (portableTerritory[region] || 'peninsula_baleares') !== validatedTerritory;
  if (detected.conflict || disagreement || foreign) {
    region = null;
    province = null;
    territoryStatus = 'conflict';
    warnings.push(foreign
      ? 'El perfil validado indica un territorio exterior. Confirma la residencia y la normativa aplicable con Taxea.'
      : 'El domicilio y el encuadramiento territorial requieren confirmación para ese ejercicio.');
  } else if (!region && profile?.mainTerritory === 'canarias') {
    region = '05';
    territoryStatus = validatedTerritory === 'canarias' ? 'inferred' : 'declared';
  }
  const isForal = ['15','16'].includes(region) || (!region && validated && profile.taxAuthority === 'otra' && !foreign);
  if (!region && !foreign && territoryStatus === 'missing') {
    warnings.push('Completa el código postal y la provincia del domicilio fiscal para mostrar las oportunidades territoriales.');
  }
  if (region) {
    warnings.push(tax === 'IS'
      ? 'La ubicación orienta el catálogo. Comprueba los requisitos de actividad, operaciones y domicilio del incentivo.'
      : 'La comunidad se estima con los datos del perfil. Confirma dónde residiste fiscalmente durante el ejercicio.');
  }
  if (isForal) warnings.push('Confirma la Hacienda y la normativa foral competente antes de aplicar beneficios del régimen común.');
  return { tax, classification, region, province, regionName: REGIONS[region] ?? null, territoryStatus, isForal, foreign,
    historicalLegalFormReference, warnings };
}
