import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  normalizeOfficialFiscalSource,
  verifyOfficialFiscalSources,
} from '../base44/functions/asistenteFiscal/officialFiscalEvidence.mjs';

const boe = 'https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740';
const aeat = 'https://sede.agenciatributaria.gob.es/Sede/ayuda/26manual/IVA.html';
const atc = 'https://www3.gobiernodecanarias.org/tributos/atc/w/modificacion-del-reglamento-de-gestion-de-los-tributos-derivados-del-ref';
const dgt = 'https://petete.tributos.hacienda.gob.es/consultas/?num_consulta=V0420-23';
const teac = 'https://serviciostelematicosext.hacienda.gob.es/TEAC/DYCTEA/criterio.aspx?id=00/00234/2021/00/0/1';
const eurLex = 'https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=CELEX%3A62024CJ0164';
const curia = 'https://juris.curia.europa.eu/juris/document/document.jsf?docid=309864&doclang=ES';
const excerpt = 'La aplicación de este régimen requiere confirmar todos los requisitos legales.';
const candidate = (url, extracto = excerpt) => ({ url, referencia: 'Artículo 20', extracto });
const html = (body, options = {}) => new Response(body, {
  ...options,
  headers: { 'content-type': 'text/html; charset=utf-8', ...options.headers },
});

test('allows exact official document paths and normalizes identifiers', () => {
  assert.deepEqual(normalizeOfficialFiscalSource(boe), { url: boe, tipo: 'normativa', reference: 'BOE-A-1992-28740' });
  assert.equal(normalizeOfficialFiscalSource(aeat).tipo, 'ayuda_oficial');
  assert.equal(normalizeOfficialFiscalSource(atc).tipo, 'ayuda_oficial');
  assert.equal(normalizeOfficialFiscalSource(dgt).reference, 'V0420-23');
  assert.equal(normalizeOfficialFiscalSource(teac).reference, '00/00234/2021');
  assert.equal(normalizeOfficialFiscalSource(eurLex).tipo, 'jurisprudencia_ue');
  assert.equal(normalizeOfficialFiscalSource(curia).tipo, 'jurisprudencia_ue');
  assert.equal(normalizeOfficialFiscalSource(boe + '&utm_source=testing#a42').url, boe);
  assert.equal(normalizeOfficialFiscalSource(curia.replace('juris.curia.europa.eu', 'curia.europa.eu') + '&text=testing').url, curia);
});

test('rejects generic pages, aliases that are not public documents, and unsafe URL forms', () => {
  for (const url of [
    'https://sede.agenciatributaria.gob.es/Sede/iva.html',
    'https://sede.agenciatributaria.gob.es/Sede/ayuda/buscador.pdf',
    'https://www.boe.es/buscar/act.php',
    'https://www.boe.es/buscar/act.php?id=tracker',
    boe + '&id=BOE-A-1992-28740',
    'http://www.boe.es/buscar/act.php?id=BOE-A-1992-28740',
    boe.replace('www.boe.es', 'www.boe.es.example.com'),
    boe.replace('www.boe.es', 'www.boe.es@evil.invalid'),
    boe.replace('www.boe.es', 'www.boe.es:443'),
    boe.replace('www.boe.es', 'www.boe.es.'),
    boe.replace('www.boe.es/', 'www.boe.es\\/'),
    boe.replace('www.boe.es', '127.0.0.1'),
    'https://www.poderjudicial.es/search/AN/openDocument/example',
    'https://www.gobiernodecanarias.org/tributos/landing',
    'https://petete.tributos.hacienda.gob.es/consultas/',
    'https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=CELEX%3A32006L0112',
    'https://juris.curia.europa.eu/juris/document/document.jsf',
  ]) assert.equal(normalizeOfficialFiscalSource(url), null, url);
});

test('checks visible literal text and quotes the official page, not model casing or authority', async () => {
  const calls = [];
  const result = await verifyOfficialFiscalSources([
    { ...candidate(boe, excerpt.toUpperCase()), nombre: 'Otro organismo' },
    candidate(aeat),
  ], {
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return html(`<article><h2>Artículo 20</h2><p>La aplicaci&oacute;n de este <strong>régimen</strong> requiere confirmar todos los requisitos legales.</p></article>`);
    },
  });
  assert.deepEqual(result, [
    { nombre: 'BOE · BOE-A-1992-28740', url: boe, tipo: 'normativa', extracto: excerpt },
    { nombre: 'AEAT · Artículo 20', url: aeat, tipo: 'ayuda_oficial', extracto: excerpt },
  ]);
  for (const { options } of calls) {
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test('filters nonliteral, short and long phrases, hidden HTML, and redirects', async () => {
  const requested = [];
  const sources = [candidate(boe), candidate(aeat), candidate(atc), candidate(dgt, 'corto'), candidate(teac, 'A'.repeat(151))];
  const results = await verifyOfficialFiscalSources(sources, {
    fetchImpl: async url => {
      requested.push(url);
      if (url === boe) return html(`<head><title>${excerpt}</title></head><body><!-- ${excerpt} --><script>${excerpt}</script><div hidden><div>${excerpt}</div>${excerpt}</div><span aria-hidden="true">${excerpt}</span><span style="font-size: 1em; display: none !important">${excerpt}</span><p>Texto distinto.</p></body>`);
      if (url === atc) return html(excerpt, { status: 301, headers: { location: boe } });
      return html('<article>La aplicación de este régimen permite revisar los criterios de forma provisional.</article>');
    },
  });
  assert.deepEqual(results, []);
  assert.deepEqual(requested, [boe, aeat, atc]);
});

test('rejects non-HTML or oversized downloads and releases streaming reads', async () => {
  let cancelled = false;
  const results = await verifyOfficialFiscalSources([candidate(boe), candidate(aeat), candidate(atc)], {
    fetchImpl: async url => {
      if (url === boe) return html(excerpt, { headers: { 'content-type': 'application/pdf' } });
      if (url === aeat) return html(excerpt, { headers: { 'content-length': '3145729' } });
      const body = new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(3145729)); },
        cancel() { cancelled = true; },
      });
      return html(body);
    },
  });
  assert.deepEqual(results, []);
  assert.ok(cancelled);
});

test('limits and deduplicates candidate URLs, checking admitted documents concurrently', async () => {
  const urls = [];
  const queue = [];
  const pending = verifyOfficialFiscalSources(
    [candidate(boe), candidate(boe + '#a20'), candidate(aeat), candidate(atc), candidate(dgt), candidate(eurLex)],
    {
      fetchImpl: url => {
        urls.push(url);
        return new Promise(resolve => queue.push(resolve));
      },
    },
  );
  assert.deepEqual(urls, [boe, aeat, atc, dgt]);
  queue.forEach(resolve => resolve(html(`<article>${excerpt}</article>`)));
  assert.equal((await pending).length, 4);
});

test('aborts an unresponsive source on the four-second deadline', { timeout: 6000 }, async () => {
  let signal;
  const started = Date.now();
  const results = await verifyOfficialFiscalSources([candidate(boe)], {
    fetchImpl: (_url, options) => {
      signal = options.signal;
      return new Promise(() => {});
    },
  });
  assert.deepEqual(results, []);
  assert.ok(signal.aborted);
  assert.ok(Date.now() - started >= 3900);
});
