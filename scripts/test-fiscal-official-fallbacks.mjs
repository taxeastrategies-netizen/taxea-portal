import assert from 'node:assert/strict';
import { fiscalFallbackCandidates } from '../base44/functions/asistenteFiscal/officialFallbackSources.mjs';
import { normalizeOfficialFiscalSource, verifyOfficialFiscalSources } from '../base44/functions/asistenteFiscal/officialFiscalEvidence.mjs';

const year = { currentYear: 2026 };
const cases = [
  ['¿Cuál es el tipo general del IVA en 2026?', {}, /BOE-A-1992-28740#a90$/, /21 por ciento/i],
  ['¿Cuál es el tipo general del IGIC en 2026?', {}, /BOC-j-2025-90249#a3-4$/, /7\s*%/i],
  ['¿Qué régimen REPEP tengo en 2026?', {}, /BOC-j-2025-90249#da-9$/, /julio de 2026/i],
  ['¿Tengo que presentar el modelo 130 si retengo en factura?', {}, /BOE-A-2007-6820#a109$/, /no estar[aá]n obligados.*(?:70|setenta)|70 por ciento/i],
  ['¿Qué requisitos tiene la deducción por alquiler de vivienda habitual en el IRPF?', { regionCode: '05', tax: 'IRPF' }, /BOC-j-2009-90008#a15$/, /alquiler de su vivienda habitual/i],
  ['¿Qué deducción autonómica de alquiler de vivienda puedo ver para 2025?', { regionCode: '05', tax: 'IRPF' }, /irpf-2025-deducciones-autonomicas\/comunidad-autonoma-canarias\/alquiler-vivienda-habitual\.html$/, /24 por 100|740 euros/i],
  ['¿Puedo aplicar la deducción autonómica por alquiler de vivienda en Madrid?', { regionCode: '05', tax: 'IRPF' }, /BOCM-m-2010-90068#a8$/, /vivienda habitual/i],
  ['¿Cuáles son los requisitos de la deducción por eficiencia energética de vivienda en IRPF?', {}, /BOE-A-2006-20764#da-4$/, /certificado|eficiencia energ[eé]tica/i],
  ['¿Qué contiene una factura simplificada?', {}, /BOE-A-2012-14696#a4$/, /factura simplificada/i],
  ['¿Qué deducción hay por I+D en Sociedades?', {}, /BOE-A-2014-12328#a35$/, /investigaci[oó]n/i],
  ['¿Cuándo se presenta el modelo 303 de IVA?', {}, /plazo-presentacion-modelo-303\.html$/, /abril|enero/i],
  ['¿Qué diferencia hay entre IVA e IGIC en Canarias?', {}, /5-impuesto-sobre-valor-anadido\.html$/, /canari[oa]s?|peninsul/i],
  ['¿Qué debe contener una factura correcta?', {}, /BOE-A-2012-14696#a6$/, /numeraci[oó]n|expedici[oó]n/i],
];

for (const [question, profile, expected] of cases) {
  const [first] = fiscalFallbackCandidates(question, { ...year, ...profile });
  assert.ok(first?.topicTerms && expected.test(first.url), question);
  assert.ok(normalizeOfficialFiscalSource(first.url), first.url);
}
assert.deepEqual(fiscalFallbackCandidates('¿Me gusta la fotografía?', year), []);
assert.deepEqual(fiscalFallbackCandidates('¿Qué dice el REPEP en 2025?', year), []);
assert.deepEqual(fiscalFallbackCandidates('¿Cuál era el IVA general de 2025 y 2026?', year), []);
assert.match(fiscalFallbackCandidates('¿Cuál era el tipo general del IVA en 2024?', year)[0].url, /&p=20241231#a90$/);
assert.deepEqual(fiscalFallbackCandidates('Qué deducción autonómica hay en Navarra por alquiler de vivienda', { ...year, regionCode: '05' }), []);
assert.ok(normalizeOfficialFiscalSource('https://sede.agenciatributaria.gob.es/Sede/Ayuda/25Manual/200.shtml'));
const atc = 'https://www3.gobiernodecanarias.org/tributos/atc/w/regimen-especial-peque%C3%B1o-empresario-o-profesional-repep';
assert.equal(normalizeOfficialFiscalSource(atc)?.url, atc);
assert.equal(normalizeOfficialFiscalSource(atc.replace('%C3%B1', '%2F')), null);

const question = '¿Cuál es el tipo general del IVA en 2026?';
const officialFallbacks = fiscalFallbackCandidates(question, year);
async function officialArticle(url) {
  assert.match(url, /BOE-A-1992-28740\/texto\/bloque\/a90$/);
  return new Response(`<response><status><code>200</code></status><data><bloque id="a90" tipo="precepto"><version fecha_publicacion="19921229" fecha_vigencia="19930101"><p>El Impuesto se exigirá al tipo del 21 por ciento, salvo lo dispuesto en el artículo siguiente.</p></version></bloque></data></response>`,
    { headers: { 'content-type': 'application/xml' } });
}
const recovered = await verifyOfficialFiscalSources([], { question, officialFallbacks, fetchImpl: officialArticle });
assert.equal(recovered[0].curated, true);
assert.match(recovered[0].extracto, /21 por ciento/);
const untrusted = await verifyOfficialFiscalSources([officialFallbacks[0]], {
  question: '¿Qué métodos de agricultura ecológica existen?',
  fetchImpl: officialArticle,
});
assert.deepEqual(untrusted, []);
console.log('Fuentes fiscales: ámbitos, artículos, vigencia, etiquetas oficiales y datos no confiables verificados.');

if (process.argv.includes('--live')) {
  const failures = [];
  for (const [query, profile, expected, excerpt] of cases) {
    const fallbacks = fiscalFallbackCandidates(query, { ...year, ...profile });
    const codes = [];
    const rows = await verifyOfficialFiscalSources([], { question: query, officialFallbacks: fallbacks,
      onDiagnostic: code => codes.push(code) });
    const row = rows.find(item => expected.test(item.url));
    const verified = row?.curated === true && excerpt.test(row.extracto);
    console.log(JSON.stringify({ query, verified, actual: rows.map(item => ({ url: item.url, extracto: item.extracto })), codes }));
    if (!verified) failures.push(query);
  }
  assert.deepEqual(failures, [], 'Las fuentes activas deben aportar un extracto relevante');
}
