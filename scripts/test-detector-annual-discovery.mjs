import assert from 'node:assert/strict';
import { readPublishedAnnualGuide } from '../base44/functions/fiscalOperations/detectorFiscal/liveAnnual.mjs';

const origin = 'https://sede.agenciatributaria.gob.es';
const index = '/Sede/manuales-practicos.html';
const legacyIndex = '/Sede/manuales/sociedades_.html';
const paths = '/Sede/ayuda/manuales-videos-folletos/manuales-practicos';
const irpfRoot = `${paths}/guia-renta-2026-v2`;
const regionalRoot = `${paths}/guia-irpf-2026-territorios`;
const isRoot = `${paths}/sociedades/ejercicio-2026/guia-anual`;
const pdf = '/static_files/Sede/Biblioteca/Manual/Practicos/Sociedades/ManualSociedades2026.pdf';
const liveProfiles = { region: '05', regionalSlug: 'comunidad-autonoma-canarias' };

const link = (href, title) => `<li><a href="${href}">${title}</a></li>`;
const html = (...entries) => `<!doctype html><html lang="es"><main><ol>${entries.join('')}</ol></main></html>`;
const knownIrpf = link('/Sede/Ayuda/25Manual/100.html', 'Manual práctico de Renta 2025. Parte 1.');
const knownIs = link('/Sede/Ayuda/25Manual/200.shtml', 'Manual práctico de Sociedades 2025.');

function fixture(routes) {
  const reads = [];
  const fetchImpl = async (target, options) => {
    const url = new URL(target);
    assert.equal(url.origin, origin);
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Accept, 'text/html');
    reads.push(url.pathname);
    const page = routes[url.pathname];
    return typeof page === 'string'
      ? new Response(page, { headers: { 'content-type': 'text/html; charset=UTF-8' } })
      : new Response('', { status: page ?? 404, headers: { 'content-type': 'text/html' } });
  };
  return { reads, fetchImpl };
}

const changed = fixture({
  [index]: html(knownIrpf, knownIs,
    link(`${irpfRoot}/indice.shtml`, 'Manual pr&aacute;ctico de Renta 2026. Parte 1.'),
    link(`${regionalRoot}/indice.html`, 'Manual práctico de Renta 2026. Parte 2. Deducciones autonómicas'),
    link(`${isRoot}/sumario.shtml`, 'Manual práctico de Sociedades 2026.'),
    link('https://example.com/manual-renta-2026.html', 'Manual práctico de Renta 2026'),
    link(`${paths}/manual-sociedades-2025.html`, 'Manual práctico de Sociedades 2026.'),
    link(`${paths}/manual-iva-2026.html`, 'Manual práctico IVA 2026.'),
  ),
  [`${irpfRoot}/indice.shtml`]: html(
    link('./nuevas-deducciones/inversion-empresarial.shtml', 'Deducci&oacute;n por inversión empresarial'),
    link('./nuevas-deducciones/ejemplo.html', 'Ejemplo. Deducción por inversión empresarial'),
    link(`${paths}/irpf-2025/capitulo-1/donativos.html`, 'Deducción por donativos del ejercicio anterior'),
    link('https://example.com/irpf-2026/deduccion.html', 'Deducción externa'),
  ),
  [`${regionalRoot}/indice.html`]: html(
    link('./canarias/estudios.html', 'Por gastos de estudios de educación superior'),
    link('./comunidad-autonoma-cataluna/estudios.html', 'Por gastos de estudios en Cataluña'),
  ),
  [`${isRoot}/sumario.shtml`]: html(
    link('./cuota/bonificaciones/servicios-publicos.html', 'Bonificación por prestación de servicios públicos locales'),
    link('./capitulo-14-especialidades-canarias/ric.html', 'Reserva para inversiones en Canarias'),
    link('./capitulo-15-illes-balears/rib.html', 'Reserva para inversiones en las Illes Balears'),
  ),
});

const read = (tax, routes, profile = liveProfiles, year = 2026) =>
  readPublishedAnnualGuide({ tax, year, ...profile, fetchImpl: routes.fetchImpl });
const irpf = await read('IRPF', changed);
assert.equal(irpf.publication, 'published');
assert.deepEqual(irpf.items.map(({ title, scope }) => [title, scope]), [
  ['Deducción por inversión empresarial', 'estatal'],
  ['Por gastos de estudios de educación superior', 'autonomica'],
]);
assert.equal(irpf.manuals.length, 2);

const corporate = await read('IS', changed);
assert.equal(corporate.publication, 'published');
assert.deepEqual(corporate.items.map(({ title, scope }) => [title, scope]), [
  ['Bonificación por prestación de servicios públicos locales', 'estatal'],
  ['Reserva para inversiones en Canarias', 'autonomica'],
]);
assert.equal(corporate.manuals.length, 1);

const pdfOnly = fixture({ [index]: html(knownIrpf, knownIs,
  link(pdf, 'Manual práctico de Sociedades 2026 (5058 KB - pdf (Archivo pdf))')) });
assert.deepEqual(await read('IS', pdfOnly), {
  publication: 'published', items: [], manuals: [{ name: 'Manual práctico de Sociedades 2026', url: `${origin}${pdf}` }],
});
assert.deepEqual(pdfOnly.reads, [index]);
assert.equal((await read('IRPF', pdfOnly)).publication, 'pending');

const old = fixture({ [index]: html(knownIrpf, knownIs,
  link(`${paths}/manual-iva-2026.html`, 'Manual práctico IVA 2026.'),
  link(`${paths}/manual-sociedades-2025.html`, 'Manual práctico de Sociedades 2026.')) });
assert.equal((await read('IRPF', old)).publication, 'pending');
assert.equal((await read('IS', old)).publication, 'pending');

const unavailable = fixture({ [index]: 503, [legacyIndex]: html(knownIs) });
assert.equal((await read('IRPF', unavailable)).publication, 'unavailable');
assert.equal((await read('IS', unavailable)).publication, 'pending');

const regionalFirst = fixture({ [index]: html(knownIrpf, knownIs,
  link(`${regionalRoot}/indice.html`, 'Manual práctico de Renta 2026. Parte 2. Deducciones autonómicas')) });
assert.equal((await read('IRPF', regionalFirst)).publication, 'published');
assert.equal((await read('IS', regionalFirst)).publication, 'pending');

const canonical = fixture({
  [index]: html(knownIrpf, knownIs, link('/Sede/Ayuda/26Manual/200.shtml', 'Manual práctico de Sociedades 2026.')),
  '/Sede/Ayuda/26Manual/200.shtml': html(),
  [`${paths}/manual-sociedades-2026/capitulo-06-liquidacion-is-determinacion-tributaria/cuota-liquida-casilla-00592.html`]: html(
    link('./cuota-liquida-casilla-00592/deduccion-investigacion.html', 'Deducción por actividades de investigación y desarrollo'),
  ),
});
assert.equal((await read('IS', canonical)).items.length, 1);
console.log('Publicación simulada: IRPF, Sociedades, PDF, índices sin edición, indisponibilidad, separación territorial y respaldo canónico OK');

if (process.argv.includes('--live')) {
  const checkPublic = await Promise.all(['IRPF', 'IS'].flatMap(tax => [2025, 2026].map(async year => {
    const observed = await readPublishedAnnualGuide({ tax, year, ...liveProfiles });
    return { tax, year, publication: observed.publication, items: observed.items.length,
      territorial: observed.items.filter(item => item.scope === 'autonomica').length,
      paths: observed.manuals.map(manual => new URL(manual.url).pathname) };
  })));
  assert(checkPublic.filter(entry => entry.year === 2025).every(entry =>
    entry.publication === 'published' && entry.items > 0 && entry.territorial > 0), JSON.stringify(checkPublic));
  assert(checkPublic.filter(entry => entry.year === 2026).every(entry =>
    entry.publication !== 'unavailable'), JSON.stringify(checkPublic));
  console.log(JSON.stringify(checkPublic, null, 2));
}

