const aeat = 'https://sede.agenciatributaria.gob.es/Sede';
const manuals = aeat + '/ayuda/manuales-videos-folletos/manuales-practicos';
const canaryRegime = 'https://www3.gobiernodecanarias.org/tributos/atc/w/regimen-especial-peque%C3%B1o-empresario-o-profesional-repep';
const normalize = value => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

const iva = 'BOE-A-1992-28740';
const igic = 'BOE-A-1991-14463';
const irpf = 'BOE-A-2006-20764';
const irpfRules = 'BOE-A-2007-6820';
const companies = 'BOE-A-2014-12328';
const invoices = 'BOE-A-2012-14696';
const canaryRegional = 'BOC-j-2009-90008';
const canaryIndirect = 'BOC-j-2025-90249';
const canaryIncentives = 'BOE-A-1994-15794';

const source = (url, topicTerms) => ({ url, topicTerms });
function law(id, section, topicTerms, asOf) {
  const hash = /^\d/.test(String(section)) ? 'a' + section : section;
  const date = asOf ? '&p=' + asOf : '';
  return source('https://www.boe.es/buscar/act.php?id=' + id + date + '#' + hash, topicTerms);
}

const regions = [
  ['01', /\bandalucia\b/, 'comunidad-autonoma-andalucia'],
  ['02', /\baragon\b/, 'comunidad-autonoma-aragon'],
  ['03', /\basturias\b/, 'comunidad-autonoma-principado-asturias'],
  ['04', /\b(?:balears?|baleares)\b/, 'comunidad-autonoma-illes-balears'],
  ['05', /\b(?:canarias|tenerife|gran canaria|lanzarote|fuerteventura|la gomera|el hierro|la palma)\b/, 'comunidad-autonoma-canarias'],
  ['06', /\bcantabria\b/, 'comunidad-autonoma-cantabria'],
  ['07', /\bcastilla[ -]+y\s+leon\b/, 'comunidad-autonoma-castilla-leon'],
  ['08', /\bcastilla[ -]+(?:la\s+mancha|y\s+la\s+mancha)\b/, 'comunidad-autonoma-castilla-mancha'],
  ['09', /\b(?:cataluna|catalunya)\b/, 'comunidad-autonoma-cataluna'],
  ['10', /\b(?:comunidad valenciana|comunitat valenciana|valencia)\b/, 'comunitat-valenciana'],
  ['11', /\bextremadura\b/, 'comunidad-autonoma-extremadura'],
  ['12', /\b(?:galicia|galiza)\b/, 'comunidad-autonoma-galicia'],
  ['13', /\bmadrid\b/, 'comunidad-madrid'],
  ['14', /\bmurcia\b/, 'comunidad-autonoma-region-murcia'],
  ['15', /\b(?:navarra|nafarroa)\b/],
  ['16', /\b(?:pais vasco|euskadi|bizkaia|vizcaya|gipuzkoa|guipuzcoa|araba|alava)\b/],
  ['17', /\bla rioja\b/, 'comunidad-autonoma-rioja'],
  ['18', /\bceuta\b/],
  ['19', /\bmelilla\b/],
];

const fiscalYears = question => [...new Set(question.match(/\b20(?:1[0-9]|[2-9][0-9])\b/g) || [])].map(Number);
const regionalTopics = {
  '01': { rent: [ 'BOE-A-2021-17915', '10', 'cantidades-invertidas-alquiler-vivienda-habitual' ] },
  '05': {
    rent: [canaryRegional, '15', 'alquiler-vivienda-habitual'],
    birth: [canaryRegional, '10', 'nacimiento-adopcion-hijos'],
    education: [canaryRegional, '7', 'gastos-estudios-educacion-superior'],
  },
  '13': { rent: ['BOCM-m-2010-90068', '8', 'arrendamiento-vivienda-habitual'] },
};

function regionalDeductions(text, { year, currentYear, regionCode, regionName, tax }) {
  if (!/deducc|deducir|bonificac/.test(text)) return [];
  const mentioned = regions.filter(([, pattern]) => pattern.test(text));
  if (mentioned.length > 1 || /impuesto sobre sociedades|\bigic\b|\biva\b|\bmodelo\s+200\b/.test(text)) return [];
  const preference = mentioned[0] || regions.find(([code, pattern]) => code === String(regionCode).padStart(2, '0') ||
    (regionName && pattern.test(normalize(regionName))));
  const requested = /autonomicas?|\birpf\b|\brenta\b/.test(text);
  if (!preference?.[2] || (!requested && (!mentioned.length || String(tax).toUpperCase() === 'IS'))) return [];
  const [code, , slug] = preference;
  const topic = /\b(?:alquiler|arrendamiento)\s+(?:de\s+)?(?:la\s+)?(?:vivienda|casa|piso)\b|alquiler.*habitual/.test(text) ? 'rent'
    : /\b(?:nacimiento|adopcion)\b/.test(text) ? 'birth'
    : /\b(?:estudios|educacion)\s+superior\b/.test(text) ? 'education' : null;
  const matched = regionalTopics[code]?.[topic];
  if (matched && year === 2025 && matched[2]) {
    const url = manuals + '/irpf-2025-deducciones-autonomicas/' + slug + '/' + matched[2] + '.html';
    const terms = topic === 'rent' ? 'alquiler arrendamiento vivienda habitual contribuyentes requisitos' :
      topic === 'birth' ? 'nacimiento adopción hijos período impositivo' : 'estudios educación gastos hijos requisitos';
    return [source(url, terms)];
  }
  if (matched && (!year || year <= currentYear) && (year || currentYear)) {
    const [identifier, section] = matched;
    const terms = topic === 'rent' ? 'vivienda habitual arrendamiento alquiler contribuyentes requisitos' :
      topic === 'birth' ? 'nacimiento adopción hijos período impositivo' : 'estudios educación gastos hijos requisitos';
    return [law(identifier, section, terms, year && year < currentYear ? year + '1231' : null)];
  }
  if (/\b(?:residencia|comunidad competente|domicilio fiscal|cambio de comunidad)\b/.test(text)) {
    if (year === 2025) return [source(manuals + '/irpf-2025-deducciones-autonomicas/introduccion.html',
      'deducciones autonómicas residencia habitual territorios comunidades período ejercicio')];
    if (!year || year <= currentYear) return [law('BOE-A-2009-20375', 28,
      'residencia habitual personas físicas mayor número días período impositivo territorio centro intereses', year && year < currentYear ? year + '1231' : null)];
  }
  return [];
}

export function fiscalFallbackCandidates(question, { currentYear = new Date().getUTCFullYear(), regionCode, regionName, tax } = {}) {
  const text = normalize(question);
  const years = fiscalYears(text);
  if (!text || years.length > 1 || years[0] > currentYear) return [];
  const year = years[0];
  const historical = year && year < currentYear ? year + '1231' : null;
  const currentLaw = (identifier, section, terms) => law(identifier, section, terms, historical);
  const regional = regionalDeductions(text, { year, currentYear, regionCode, regionName, tax });
  if (regional.length) return regional;

  if (/\biva\b/.test(text) && /\bigic\b/.test(text) && /diferenc|compar|territor|canarias/.test(text)) return [
    historical ? currentLaw(iva, 3, 'España Canarias excluidos armonización volumen negocios') :
      source(manuals + '/folleto-actividades-economicas/5-impuesto-sobre-valor-anadido.html',
        'ámbito impuesto peninsular islas baleares excluyen archipiélago canario ceuta melilla'),
    currentLaw(igic, 3, 'Impuesto General Indirecto Canario Islas Canarias ámbito espacial mar territorial'),
  ];
  if (!historical && /\bmodelo\s+303\b/.test(text) && /cuando|plazo|presenta|venci/.test(text)) return [
    source(aeat + '/iva/presentar-declaracion-iva-modelo-303/plazo-presentacion-modelo-303.html',
      'autoliquidaciones trimestrales cuarto trimestre presentar abril julio octubre enero día hábil plazo'),
  ];
  if (/\brepep\b|regimen especial (?:del )?pequeno empresario/.test(text)) {
    if (year && year < 2026) return [];
    const guide = source(canaryRegime, 'REPEP exentas operaciones IGIC franquicia volumen empresario persona física');
    return (year ?? currentYear) === 2026
      ? [currentLaw(canaryIndirect, 'da-9', '2026 julio opción inclusión REPEP volumen operaciones 2025 50 régimen empresario'), guide]
      : [guide, currentLaw(canaryIndirect, 'a8-11', 'régimen pequeño empresario profesional personas físicas volumen operaciones renuncia')];
  }
  if (/\b(?:veri\s?factu|verifactu|sif)\b/.test(text) && !historical) {
    return [source(aeat + '/iva/sistemas-informaticos-facturacion-verifactu/preguntas-frecuentes/cuestiones-generales-ambitos-aplicacion.html',
      'sistemas informáticos facturación VeriFactu requisitos obligados reglamento QR entrada fechas')];
  }
  if (/\bfactura\b|\bfacturas\b|facturacion/.test(text)) {
    if (/rectific|abono/.test(text)) return [currentLaw(invoices, 15, 'factura rectificativa rectificación causa requisitos expedición factura original')];
    if (/simplific|\btique\b|\bticket\b/.test(text)) return [
      currentLaw(invoices, 4, 'factura simplificada importe euros expedición operación'),
      currentLaw(invoices, 7, 'contenido factura simplificada destinatario identificación numeración fecha IVA'),
    ];
    if (/\b(?:contenido|contener|numeracion|serie|requisitos|datos obligatorios)\b/.test(text)) return [
      currentLaw(invoices, 6, 'contenido factura numeración series fecha expedición identificación expedidor destinatario domicilio'),
    ];
  }
  if (/\b(?:igic|20\/1991)\b/.test(text)) {
    if (/tipo general/.test(text)) return year && year < 2026 ? [] :
      [currentLaw(canaryIndirect, 'a3-4', 'tipo general IGIC entregas importaciones bienes prestaciones')];
    if (/deducci|deducir|soportad/.test(text)) return [
      currentLaw(igic, 28, 'sujetos pasivos deducir cuotas devengadas soportadas entregas adquisiciones importaciones'),
      currentLaw(igic, 29, 'cuotas tributarias deducibles derecho deducción cuotas soportadas'),
    ];
    if (/territor|ambito|naturaleza|que es/.test(text)) {
      return [currentLaw(igic, /territor|ambito/.test(text) ? 3 : 2, 'Impuesto General Indirecto Canario tributo naturaleza indirecta Canarias territorio')];
    }
  }
  if (/\b(?:iva|37\/1992)\b/.test(text)) {
    if (/tipo general/.test(text)) return [currentLaw(iva, 90, 'tipo Impuesto exigirá por ciento devengo dispuesto')];
    if (/tipo (?:super)?reducido/.test(text)) return [currentLaw(iva, 91, 'tipos impositivos reducidos por ciento entregas importaciones')];
    if (/inversion.*sujeto pasivo/.test(text)) return [currentLaw(iva, 84, 'inversión sujetos pasivos empresarios profesionales destinatarios operaciones')];
    if (/exent|exenc/.test(text)) return [currentLaw(iva, 20, 'exenciones operaciones interiores prestaciones servicios entregas enseñanza sanitaria arrendamientos')];
    if (/prorrata/.test(text)) return [currentLaw(iva, 102, 'regla prorrata derecho deducción operaciones conjuntamente cuotas soportadas')];
    if (/deducci|deducir|soportad/.test(text)) {
      const vehicle = /vehicul|coche|automovil/.test(text);
      return [
        currentLaw(iva, vehicle ? 95 : 92, vehicle ? 'vehículos automóviles turismo presumen afectación actividad empresarial profesional' : 'cuotas tributarias deducibles soportadas adquisiciones deducir'),
        ...(!vehicle ? [currentLaw(iva, 97, 'requisitos formales derecho deducción documento justificativo factura')] : []),
      ];
    }
    if (/territor|ambito|naturaleza|que es/.test(text)) return [
      currentLaw(iva, /territor|ambito/.test(text) ? 3 : 1, 'Impuesto Valor Añadido territorio naturaleza entregas prestaciones Canarias'),
    ];
  }
  if (/\bmodelo\s+130\b|\b(?:irpf|renta)\b.*pago[s]? fraccionado|pago[s]? fraccionado.*\b(?:irpf|renta)\b/.test(text)) {
    const obligation = currentLaw(irpfRules, 109, 'obligados efectuar pago fraccionado actividades profesionales ingresos calendario retención ingreso cuenta 70 por ciento');
    const calculation = currentLaw(irpfRules, 110, 'importe pagos fraccionados veinte por ciento rendimiento neto trimestre retenciones actividades estimación directa');
    if (/reteng|retenc|obligad|tengo que|debo presentar|quien.*present/.test(text)) return [obligation, calculation];
    return historical ? [calculation, obligation] : [
      source(aeat + '/irpf/retenciones-ingresos-cuenta-pagos-fraccionados/pagos-fraccionados/cuando-tienes-que-realizar-pagos-fraccionados.html',
        'modelo 130 pago fraccionado estimación directa retención ingresos profesionales setenta por ciento'),
      calculation,
    ];
  }
  if (/\bmodelos?\s+(?:111|190)\b/.test(text) && !historical) return [
    source(manuals + '/folleto-actividades-economicas/7-otras-obligaciones-fiscales-retenciones/7_2-retenciones-ingresos-cuenta-rendimientos.html',
      'modelo 111 190 retenciones ingresos cuenta actividades económicas presentación resumen anual'),
  ];
  if (/retencion|retener/.test(text) && /\bprofesional|\bautonomo|rendimientos economicos/.test(text)) return [
    currentLaw(irpfRules, 95, 'retención rendimientos actividades profesionales tipo inicio 7 15 período impositivo'),
  ];
  if (/\b(?:deducci|deducir|deducible)|\bgastos?\b/.test(text) && /\b(?:autonomos?|irpf|estimacion directa)\b/.test(text)) {
    if (/maternidad|guarderia|custodia/.test(text)) return [currentLaw(irpf, 81, 'deducción maternidad hijos menores gastos custodia guarderías')];
    if (/familia numerosa|personas? con discapacidad.*cargo/.test(text)) return [
      currentLaw(irpf, '81bis', 'deducción familia numerosa ascendiente descendiente personas discapacidad contribuyentes'),
    ];
    if (/eficiencia energetica|obras.*energia/.test(text)) return [
      currentLaw(irpf, 'da-4', 'deducción obras reducción demanda consumo energía eficiencia energética vivienda certificado'),
    ];
    if (/\bgastos?\b|\bdeducir\b|deducible/.test(text)) return [
      currentLaw(irpf, 30, 'gastos deducibles estimación directa vivienda habitual suministros manutención actividad económica'),
      ...(/vehicul|coche|automovil/.test(text) ? [
        currentLaw(irpfRules, 22, 'elementos patrimoniales afectos actividad económica automóviles turismo utilización exclusiva'),
      ] : []),
    ];
  }
  if (/\b(?:ric|reserva (?:para )?inversiones (?:en )?canarias)\b/.test(text)) return [
    currentLaw(canaryIncentives, 27, 'reserva inversiones Canarias dotaciones materialización beneficios establecimientos'),
  ];
  if (/\bzona especial canaria\b|\bzec\b/.test(text)) return [
    currentLaw(canaryIncentives, 31, 'zona especial canaria requisitos entidades domicilio objeto social inversión empleo'),
  ];
  if (/\b(?:modelo\s+200|sociedades|lis)\b/.test(text)) {
    if (/\bi\s*\+\s*d\b|investigacion|innovacion/.test(text)) return [
      currentLaw(companies, 35, /innovacion/.test(text) && !/\bi\s*\+\s*d\b|investigacion/.test(text)
        ? 'deducción innovación tecnológica gastos proyectos diagnóstico tecnológico'
        : 'investigación desarrollo deducción porcentaje gastos período impositivo 25 42 investigadores personal'),
    ];
    if (/cine|produccion audiovisual|cinematografic|artes escenicas/.test(text)) return [
      currentLaw(companies, 36, 'deducción producciones cinematográficas audiovisuales inversiones base gastos'),
    ];
    if (/\b(?:tipo|gravamen)\b/.test(text)) return [
      currentLaw(companies, 29, 'tipo general gravamen cifra negocios entidades nueva creación período impositivo'),
    ];
    if (/\b(?:plazo|presentar|presentacion|declaracion)\b/.test(text)) return [
      currentLaw(companies, 124, 'declaración plazo presentación 25 días naturales seis meses conclusión período impositivo'),
    ];
  }
  return [];
}
