const site = 'https://sede.agenciatributaria.gob.es/Sede';
const manual2025 = site + '/ayuda/manuales-videos-folletos/manuales-practicos/manual-sociedades-2025/';
const chapter6 = manual2025 + 'capitulo-06-liquidacion-is-determinacion-tributaria/';
const grossTax = chapter6 + 'cuota-integra-ajustada-positiva-casilla-00582/';
const netTax = chapter6 + 'cuota-liquida-casilla-00592/';
const credits = netTax + 'deducc-incentiv-determ-activ-sujetas-lis/deducc-incent-determinadas-actividades-periodo-impositivo/';
const bonuses = grossTax + 'bonificaciones-sobre-cuota-integra/';
const canary = manual2025 + 'capitulo-12-regimen-fiscal-canarias/';
const canaryInvest = canary + 'deduccion-inversiones-canarias/';
const balearic = manual2025 + 'capitulo-13-regimen-fiscal-illes-balears/';
const updates2026 = site + '/impuesto-sobre-sociedades/novedades-impuesto-sobre-sociedades/novedades-normativa-2026';
const lis2025 = 'https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328&p=20251224&tn=1';
const lawCeuta2026 = 'https://www.boe.es/buscar/act.php?id=BOE-A-2026-18429#a3';
const lawTechnology2026 = 'https://www.boe.es/buscar/act.php?id=BOE-A-2026-24437#a3-5';

function row(id, title, url, summary, category, details = {}) {
  const { exercise = 2025, region, type = 'deduccion', legalUrl, coverage } = details;
  return {
    id: `is-${exercise}-${id}`, tax: 'IS', exercise, type, scope: region ? 'autonomica' : 'estatal',
    ...(region ? { region } : {}),
    title, url, summary, category,
    source: exercise === 2025 ? 'AEAT · Manual práctico de Sociedades 2025' : 'AEAT · Novedades de normativa 2026',
    ...(legalUrl ? { legalUrl } : {}),
    ...(coverage ? { coverage } : {}),
  };
}

const rdInnovation = credits + 'deducc-activ-investigac-desarr-innovac-35_2.html';
const canaryTable = canaryInvest + 'cuadro-resumen-modalidades-deducc-inversiones-canarias.html';
const ceutaMelilla2025 = bonuses + 'bonificaciones-rentas-obtenidas-ceuta-melilla.html';
const ceutaMelilla2026 = updates2026 + '/principales-novedades-tributarias-introducidas-real-septiembre.html';

export const isCatalogue = [
  row('investigacion-desarrollo', 'Investigación y desarrollo (I+D)', rdInnovation,
    'Revisar si los proyectos y gastos encajan en el artículo 35.1 de la LIS. Identificar los gastos e inversiones afectos, la documentación técnica y las subvenciones asociadas.',
    'Innovación', { legalUrl: lis2025 + '#a35' }),
  row('innovacion-tecnologica', 'Innovación tecnológica', rdInnovation,
    'Para proyectos que cumplan la definición de innovación tecnológica del artículo 35.2. Conviene documentar el avance técnico y separar los gastos elegibles de los ordinarios.',
    'Innovación', { legalUrl: lis2025 + '#a35' }),
  row('audiovisual-espanol', 'Producciones cinematográficas y audiovisuales españolas', credits + 'deducc-invers-producc-cinematograficas-espanolas-lis.html',
    'Para inversiones en producciones que cumplan el artículo 36.1. Comprobar certificados, costes admitidos, depósito y límites de ayudas.',
    'Cultura', { legalUrl: lis2025 + '#a36' }),
  row('audiovisual-extranjero', 'Ejecución de producciones audiovisuales extranjeras', netTax + 'deducc-producciones-cinematograficas-extranjeras-art-lis.html',
    'Para productores inscritos cuando ejecuten producciones extranjeras y realicen gastos admisibles en territorio español. Verificar los requisitos del proyecto y las condiciones específicas de los efectos visuales.',
    'Cultura', { legalUrl: lis2025 + '#a36' }),
  row('artes-en-vivo', 'Espectáculos en vivo de artes escénicas y musicales', credits + 'deducc-invers-espectaculos-vivo-artes-lis.html',
    'Para costes elegibles de producción y exhibición de espectáculos. Revisar la certificación y las obligaciones relativas al destino de beneficios.',
    'Cultura', { legalUrl: lis2025 + '#a36' }),
  row('financiacion-producciones', 'Financiación de producciones audiovisuales y espectáculos en vivo', credits + 'deducc-contribuy-participa-financ-producc-vivo.html',
    'Puede interesar a contribuyentes que financien proyectos de terceros. Verificar contrato de financiación, certificaciones, comunicación y límite del financiador.',
    'Cultura', { legalUrl: lis2025 + '#a39' }),
  row('empleo-discapacidad', 'Creación de empleo para trabajadores con discapacidad', credits + 'deducc-creacion-empleo-trabajadores-discapacidad-lis.html',
    'Comprobar el aumento de plantilla media de trabajadores con discapacidad respecto del período anterior y los grados acreditados. El alta de una persona por sí sola no acredita el incremento.',
    'Empleo', { legalUrl: lis2025 + '#a38' }),
  row('prevision-social', 'Contribuciones empresariales a sistemas de previsión social empresarial', credits + 'deducc-contribuc-empres-sistemas-previs-lis.html',
    'Revisar las aportaciones empresariales imputadas a trabajadores y las condiciones de retribución e instrumento previstas en el artículo 38 ter.',
    'Empleo', { legalUrl: lis2025 + '#a38ter' }),
  row('donaciones', 'Donaciones a entidades beneficiarias del mecenazgo', netTax + 'deducc-donac-entid-sin-fines-2002.html',
    'Para donaciones y aportaciones que cumplan la Ley 49/2002. Revisar la entidad receptora, el certificado, la base y, en su caso, la reiteración a la misma entidad.',
    'Mecenazgo', { legalUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-2002-25039#a20' }),
  row('acontecimientos-interes-publico', 'Acontecimientos de excepcional interés público', credits + 'deducc-relativas-acontec-excepc-interes-2002.html',
    'Verificar que el acontecimiento y su programa están aprobados para el período. Revisar gastos de promoción o publicidad, certificación y límites del programa.',
    'Mecenazgo', { legalUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-2002-25039#a27' }),
  row('autoridades-portuarias', 'Inversiones y gastos de autoridades portuarias', netTax + 'deduccion-invers-realizadas-autorid-portuarias-lis.html',
    'Opción sectorial para autoridades portuarias. Revisar la categoría de la inversión o gasto y su tratamiento fiscal en el artículo 38 bis.',
    'Inversión', { legalUrl: lis2025 + '#a38bis' }),
  row('sociedades-forestales', 'Gastos e inversiones de sociedades forestales', credits + 'deduccion-gastos-invers-soc-forestales-2003.html',
    'Incentivo para sociedades forestales en los términos de la Ley de Montes. Verificar el instrumento de gestión forestal y los gastos e inversiones elegibles.',
    'Inversión'),
  row('doble-imposicion-internacional', 'Doble imposición internacional', grossTax + 'deducciones-doble-imposicion-sobre-cuota-integra.html',
    'Revisar rentas extranjeras integradas en la base, impuestos satisfechos y dividendos que puedan cumplir los artículos 31 y 32. Conviene separar importes del ejercicio y saldos pendientes anteriores.',
    'Internacional', { legalUrl: lis2025 + '#a31' }),
  row('doble-imposicion-interna', 'Doble imposición interna y saldos en régimen transitorio', grossTax + 'deducciones-doble-imposicion-sobre-cuota-integra.html',
    'Revisar importes pendientes o supuestos que cumplan la disposición transitoria 23.ª. La mera percepción de dividendos no determina el derecho a esta deducción.',
    'Régimen transitorio'),
  row('prestacion-servicios-locales', 'Prestación de determinados servicios públicos locales', bonuses + 'bonificacion-prestacion-servicios-publicos-locales.html',
    'Para rentas de los servicios locales previstos por la ley cuando la entidad y la forma de gestión cumplan las condiciones del artículo 34.',
    'Servicios públicos', { type: 'bonificacion', legalUrl: lis2025 + '#a34' }),
  row('cooperativas', 'Sociedades cooperativas fiscalmente protegidas', bonuses + 'bonificaciones-aplicables-sociedades-cooperativas.html',
    'Comprobar la clase de cooperativa, su condición fiscal y la cuota a la que corresponde la bonificación según la Ley 20/1990.',
    'Cooperativas', { type: 'bonificacion' }),
  row('arrendamiento-viviendas', 'Entidades en el régimen de arrendamiento de viviendas', bonuses + 'bonificaciones-aplic-entid-arrendadoras-viviendas.html',
    'Revisar si la entidad aplica el régimen especial y si las rentas corresponden a viviendas que cumplan sus requisitos de arrendamiento, permanencia y contabilidad.',
    'Vivienda', { type: 'bonificacion', legalUrl: lis2025 + '#a49' }),
  row('empleo-contratos-historicos', 'Saldos de deducción por contratos de apoyo a emprendedores', credits + 'deducciones-creacion-empleo-art-37-lis.html',
    'Solo interesa revisar saldos pendientes por contratos antiguos válidos. La AEAT indica que desde el ejercicio 2020 ya no se genera este derecho.',
    'Régimen transitorio', { legalUrl: lis2025 + '#a37' }),
  row('inversion-beneficios-historica', 'Inversión de beneficios en régimen transitorio', credits + 'deduccion-inversion-beneficios-art-37-2004.html',
    'Revisar únicamente inversiones o saldos que conserven el derecho conforme a la normativa anterior y las disposiciones transitorias aplicables.',
    'Régimen transitorio'),
  row('reinversion-extraordinaria-historica', 'Reinversión de beneficios extraordinarios en régimen transitorio', netTax + 'deducc-reinvers-benef-extraord-dt-2004.html',
    'Revisar derechos consolidados bajo la disposición transitoria 24.ª. El manual explica los saldos y requisitos para su aplicación.',
    'Régimen transitorio'),
  row('inversiones-historicas-activofijo', 'Inversiones históricas en activos fijos materiales nuevos', netTax + 'deducc-invers-activos-fijos-materiales-lis.html',
    'Revisar saldos pendientes amparados en la disposición transitoria 24.ª.1 de la LIS y sus plazos de aplicación.',
    'Régimen transitorio'),
  row('reversion-amortizacion', 'Reversión de la limitación temporal de amortizaciones', netTax + 'deduccion-reversion-medidas-tempor-dt-lis.html',
    'Comprobar el supuesto de la disposición transitoria 37.ª.1 de la LIS y los importes de amortización afectados por la limitación inicial.',
    'Régimen transitorio'),
  row('reversion-actualizacion-balances', 'Reversión de ajustes vinculados a la actualización de balances', netTax + 'deduccion-reversion-medidas-tempora-dt-lis.html',
    'Comprobar el supuesto de la disposición transitoria 37.ª.2 de la LIS en entidades que se acogieron a la actualización de balances y el saldo deducible.',
    'Régimen transitorio'),
  row('otras-bonificaciones', 'Bonificaciones de regímenes específicos', bonuses + 'otras-bonificaciones.html',
    'Referencia para sociedades con una bonificación reconocida por su propia normativa, por ejemplo, ciertos préstamos o empréstitos antiguos.',
    'Régimen transitorio', { type: 'bonificacion' }),
  row('canarias-id', 'I+D e innovación tecnológica en Canarias', canaryTable,
    'Revisar dónde se ejecuta el proyecto, la localización y permanencia de la inversión y los requisitos de las especialidades canarias del artículo 94 de la Ley 20/1991.',
    'Innovación', { region: '05', legalUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-1991-14463#a94' }),
  row('canarias-cultura', 'Producciones españolas y espectáculos en vivo en Canarias', canaryTable,
    'Verificar inversión o gastos realizados en Canarias, certificación de la actividad cultural y límites específicos antes de apreciar una especialidad sobre la deducción estatal.',
    'Cultura', { region: '05' }),
  row('canarias-audiovisual-extranjero', 'Producciones audiovisuales extranjeras en Canarias', netTax + 'deducc-producc-cinematogr-extranj-canarias-94.html',
    'Comprobar si la productora reúne los requisitos estatales del artículo 36.2 y si los gastos admitidos corresponden al trabajo realizado en Canarias.',
    'Cultura', { region: '05' }),
  row('canarias-discapacidad', 'Creación de empleo de trabajadores con discapacidad en Canarias', canaryTable,
    'Revisar el incremento de plantilla y las condiciones para aplicar la especialidad territorial sobre la deducción estatal del artículo 38.',
    'Empleo', { region: '05' }),
  row('canarias-inversiones-activos', 'Adquisición de activos fijos en Canarias', canaryInvest + 'deduccion-adquisicion-activos-fijos.html',
    'Comprobar los activos adquiridos, su afectación y permanencia en Canarias. La AEAT distingue entre activos nuevos y determinados activos usados.',
    'Inversión', { region: '05' }),
  row('canarias-africa-occidental', 'Inversiones en África Occidental y promoción exterior desde Canarias', canaryInvest + 'deducc-invers-terr-africa-occidental-publicidad.html',
    'Valorar los requisitos de domicilio fiscal, tamaño y plantilla, los países y gastos admitidos y el mantenimiento de las inversiones. Los requisitos difieren entre inversión y promoción.',
    'Internacional', { region: '05', legalUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-1994-15794#a27bis' }),
  row('canarias-bienes-corporales', 'Venta de bienes corporales producidos en Canarias', canary + 'bonificaciones-cuota-integra/bonificacion-rdtos-deriv-venta-bienes-canarias.html',
    'Bonificación de la cuota vinculada a rendimientos de producción propia en actividades comprendidas en el REF. Revisar dónde y por quién se producen los bienes.',
    'Producción local', { region: '05', type: 'bonificacion', legalUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-1994-15794#a26' }),
  row('canarias-navieras', 'Empresas navieras en Canarias', canary + 'regimen-especial-buques-empresas-navieras-canarias.html',
    'Revisar inscripción, actividad, buques y rentas vinculadas a la explotación que cumplan el régimen especial. No se aplica por el domicilio fiscal por sí solo.',
    'Transporte marítimo', { region: '05', type: 'bonificacion' }),
  row('canarias-ric', 'Reserva para Inversiones en Canarias (RIC)', canary + 'reserva-inversiones-canarias.html',
    'Reducción en base imponible ligada a beneficios de establecimientos canarios destinados a la reserva. Comprobar dotación, materialización, mantenimiento e incompatibilidades.',
    'Reinversión', { region: '05', type: 'reduccion', legalUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-1994-15794#a27' }),
  row('canarias-zec', 'Zona Especial Canaria (ZEC)', canary + 'entidades-zona-especial-canaria-zec.html',
    'Régimen de tributación propio para entidades ZEC. Revisar autorización e inscripción, actividad permitida, inversión, empleo y base imputable al régimen.',
    'Régimen especial', { region: '05', type: 'regimen-especial' }),
  row('baleares-bienes-corporales', 'Venta de bienes corporales producidos en Illes Balears', balearic + 'regimen-especial-empresas-industriales-agricolas-pesqueras.html',
    'Bonificación sobre rendimientos de producción propia industrial, agrícola, ganadera o pesquera que cumpla el régimen. Comprobar actividad, producción y condiciones de empleo.',
    'Producción local', { region: '04', type: 'bonificacion' }),
  row('baleares-reserva', 'Reserva para inversiones en Illes Balears', balearic + 'reserva-inversiones-illes-balears.html',
    'Reducción fiscal ligada a la dotación y materialización de beneficios de establecimientos situados en las Islas. Revisar plazo, activos, mantenimiento y límites del régimen.',
    'Reinversión', { region: '04', type: 'reduccion' }),
  row('ceuta-rentas', 'Rentas obtenidas en Ceuta', ceutaMelilla2025,
    'Revisar la parte de cuota atribuible a rentas que se consideren obtenidas en Ceuta y la actividad efectiva en el territorio. El domicilio no basta para determinar las rentas bonificadas.',
    'Rentas territoriales', { region: '18', type: 'bonificacion', legalUrl: lis2025 + '#a33' }),
  row('melilla-rentas', 'Rentas obtenidas en Melilla', ceutaMelilla2025,
    'Revisar la parte de cuota atribuible a rentas que se consideren obtenidas en Melilla y la actividad efectiva en el territorio. El domicilio no basta para determinar las rentas bonificadas.',
    'Rentas territoriales', { region: '19', type: 'bonificacion', legalUrl: lis2025 + '#a33' }),
];

export const isCatalogueUpdates = [
  row('innovacion-tecnologica', 'Innovación tecnológica: cambios del artículo 35', updates2026 + '.html',
    'El Real Decreto-ley 40/2026 modifica las actividades de innovación tecnológica y contempla un tipo incrementado en determinados casos desde su publicación. Revisar vigencia, gastos y los requisitos de la nueva redacción.',
    'Innovación', { exercise: 2026, legalUrl: lawTechnology2026, coverage: 'novedad' }),
  row('monetizacion-id', 'I+D+i: abono o aplicación de deducciones con insuficiencia de cuota', updates2026 + '.html',
    'La modificación del artículo 39.2 afecta a los límites y a la reinversión exigida en los supuestos de monetización. Comprobar el período, las condiciones de la opción y los requisitos de documentación.',
    'Innovación', { exercise: 2026, legalUrl: lawTechnology2026, coverage: 'novedad' }),
  row('socimi-alquiler-asequible', 'SOCIMI: reducción del gravamen especial por alquiler asequible', updates2026 + '/real-decreto-ley-29-2026-octubre.html',
    'Revisar el nuevo tratamiento de beneficios sin distribuir para SOCIMI dedicadas al alquiler residencial y la transición de 2026. La reducción depende del parque de alquiler asequible y, para su nivel máximo, de la reinversión.',
    'Vivienda', { exercise: 2026, type: 'reduccion', coverage: 'novedad',
      legalUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-2009-17000#a9' }),
  row('ceuta-rentas', 'Rentas obtenidas en Ceuta: modificación de la bonificación', ceutaMelilla2026,
    'El Real Decreto-ley 22/2026 modifica la bonificación, el cómputo de rentas y determinados pagos fraccionados. Revisar si el período se inició en 2026, seguía abierto al entrar en vigor la norma y reúne los demás requisitos.',
    'Rentas territoriales', { exercise: 2026, region: '18', type: 'bonificacion', legalUrl: lawCeuta2026, coverage: 'novedad' }),
  row('melilla-rentas', 'Rentas obtenidas en Melilla: modificación de la bonificación', ceutaMelilla2026,
    'El Real Decreto-ley 22/2026 modifica la bonificación, el cómputo de rentas y determinados pagos fraccionados. Revisar si el período se inició en 2026, seguía abierto al entrar en vigor la norma y reúne los demás requisitos.',
    'Rentas territoriales', { exercise: 2026, region: '19', type: 'bonificacion', legalUrl: lawCeuta2026, coverage: 'novedad' }),
];

// The competent tax authority must be confirmed before treating a regional reference as applicable.
export const isForalSources = {
  '01': { region: '16', tax: 'IS', title: 'Hacienda Foral de Álava · Sociedades', url: 'https://web.araba.eus/es/hacienda/sociedades/preguntas-frecuentes' },
  '20': { region: '16', tax: 'IS', title: 'Hacienda Foral de Gipuzkoa · Sociedades', url: 'https://egoitza.gipuzkoa.eus/es/atencion/cartas/impuestos' },
  '31': { region: '15', tax: 'IS', title: 'Hacienda Foral de Navarra · Normativa y autoliquidación', url: 'https://www.navarra.es/es/web/normativa-hacienda/normativa' },
  '48': { region: '16', tax: 'IS', title: 'Hacienda Foral de Bizkaia · Norma Foral de Sociedades', url: 'https://www.bizkaia.eus/documents/880307/15187815/ca_11_2013.pdf?idioma=CA' },
};

export const isCatalogueMetadata = {
  tax: 'IS',
  reviewedOn: '2026-12-10',
  latestAnnualManualExercise: 2025,
  annualIndexUrl: site + '/manuales/sociedades_.html',
  manual2025Url: chapter6.slice(0, -1) + '.html',
  updates2026Url: updates2026 + '.html',
  coverageByYear: { 2025: 'seleccion-manual-oficial', 2026: 'novedades-verificadas-sin-manual-anual' },
};
