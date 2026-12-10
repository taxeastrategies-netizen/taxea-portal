// Textos consolidados enlazados en las normas autonómicas de la AEAT.
// https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025-deducciones-autonomicas/normativa-autonomica-irpf.html
const statutes = {
  '01': 'BOE-A-2021-17915', '02': 'BOA-d-2005-90006', '03': 'BOE-A-2015-945',
  '04': 'BOE-A-2014-6925', '05': 'BOC-j-2009-90008', '06': 'BOCT-c-2008-90028',
  '07': 'BOCL-h-2013-90254', '08': 'BOE-A-2014-1368', '09': 'BOE-A-2024-6951',
  '10': 'BOE-A-1998-8202', '11': 'BOE-A-2018-8159', '12': 'BOE-A-2011-18161',
  '13': 'BOCM-m-2010-90068', '14': 'BOE-A-2011-10542', '17': 'BOE-A-2017-13750',
};

export function regionalIRPFLaw(region) {
  return Object.hasOwn(statutes, region) ? 'https://www.boe.es/buscar/act.php?id=' + statutes[region] : null;
}

// Comprobado el 10/12/2026 en la redacción consolidada y la DF 11 de la Ley 9/2025.
const verifiedCanaryIRPF = [
  ['alquiler', 'Vivienda', 'Alquiler de la vivienda habitual en Canarias', 'a15',
    'Revisa la residencia habitual, los límites de renta, el importe pagado, el contrato y los datos identificativos exigidos.'],
  ['guarderia', 'Familia', 'Gastos de guardería en Canarias', 'a12',
    'Comprueba la edad y la convivencia con el menor, la autorización del centro, la factura y los límites del ejercicio.'],
  ['salud', 'Salud', 'Gastos de enfermedad en Canarias', 'a1-5',
    'Revisa el tipo de asistencia sanitaria, las exclusiones, el medio de pago, la factura y los límites de renta y cuota.'],
].map(([key, category, title, block, summary]) => {
  const url = regionalIRPFLaw('05') + '#' + block;
  return {
    id: 'irpf-2026-canarias-' + key, exercise: 2026, tax: 'IRPF', region: '05', scope: 'autonomica',
    type: 'deduccion', status: 'review', title, category, summary, url, legalUrl: url,
  };
});

const canaryBusinessLaw = 'https://www.boe.es/buscar/act.php?id=BOE-A-1994-15794';
const verifiedCanaryIS = [
  ['ric', 'Reinversión', 'Reserva para Inversiones en Canarias (RIC)', 'a27', 'reduccion',
    'Comprueba el origen de los beneficios, la dotación, las inversiones aptas y los plazos de materialización y mantenimiento.'],
  ['produccion', 'Producción local', 'Bonificación por producción de bienes corporales en Canarias', 'a26', 'bonificacion',
    'Revisa la actividad de producción y la parte de la cuota atribuible a los rendimientos de esos bienes.'],
  ['zec', 'Régimen especial', 'Tributación en la Zona Especial Canaria (ZEC)', 'a42', 'tipo_especial',
    'Comprueba la inscripción de la entidad y la parte de la base atribuible a las operaciones realizadas material y efectivamente en la ZEC.'],
].map(([key, category, title, block, type, summary]) => {
  const url = canaryBusinessLaw + '#' + block;
  return {
    id: 'is-2026-canarias-' + key, exercise: 2026, tax: 'IS', region: '05', scope: 'autonomica',
    type, status: 'review', title, category, summary, url, legalUrl: url,
  };
});

export function verifiedRegionalMeasures({ tax, region }, year) {
  if (region !== '05' || year !== 2026) return [];
  return tax === 'IRPF' ? verifiedCanaryIRPF : tax === 'IS' ? verifiedCanaryIS : [];
}
