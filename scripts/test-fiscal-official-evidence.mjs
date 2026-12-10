import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  normalizeOfficialFiscalSource,
  verifyOfficialFiscalSources,
} from '../base44/functions/asistenteFiscal/officialFiscalEvidence.mjs';

const boe = 'https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740';
const boeApi = 'https://www.boe.es/datosabiertos/api/legislacion-consolidada/id/BOE-A-1992-28740/texto/bloque/';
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
const xmlBlock = (id, versions) => new Response(
  `<?xml version="1.0" encoding="utf-8"?><response><status><code>200</code><text>ok</text></status><data><bloque id="${id}" tipo="precepto" titulo="Artículo">${versions}</bloque></data></response>`,
  { headers: { 'content-type': 'application/xml;charset=UTF-8' } },
);
const version = (published, effective, text) =>
  `<version fecha_publicacion="${published}" fecha_vigencia="${effective}">${text}</version>`;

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
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, undefined);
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
    [candidate(boe), candidate(boe + '#indice'), candidate(aeat), candidate(atc), candidate(dgt), candidate(eurLex)],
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

test('recovers relevant verbatim text after an incorrect candidate excerpt', async () => {
  const official = 'El Impuesto sobre el Valor Añadido es un tributo de naturaleza indirecta que recae sobre el consumo.';
  const unrelated = 'Este formulario recoge datos de contacto y puede remitirse por vía electrónica a la oficina.';
  const fabricated = 'El IVA siempre tiene naturaleza directa y puede pagarse a cualquier administración.';
  const result = await verifyOfficialFiscalSources([candidate(boe, fabricated)], {
    question: '¿Cuál es la naturaleza del IVA?',
    fetchImpl: async () => html(`<article><p>${unrelated}</p><p>${official}</p></article>`),
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].extracto, official);
  assert.ok(!JSON.stringify(result).includes(fabricated));
});

test('accepts a source URL without a quotation with relevant question terms only', async () => {
  const relevant = 'El Impuesto General Indirecto Canario grava las entregas realizadas en su ámbito territorial en los términos establecidos por esta ley.';
  const sources = [{ url: atc }];
  const fetchImpl = async () => html(`<article><p>${relevant}</p></article>`);
  const result = await verifyOfficialFiscalSources(sources, { question: '¿Cuál es el ámbito territorial del IGIC frente al IVA?', fetchImpl });
  assert.equal(result[0].extracto, relevant);
  assert.deepEqual(await verifyOfficialFiscalSources(sources, { fetchImpl }), []);
});

test('does not use model hints alone to select irrelevant or hidden text', async () => {
  const fabricated = 'El ámbito territorial del IVA coincide siempre con el territorio del IGIC.';
  const unrelated = 'Los usuarios pueden pedir una copia de la documentación por correo electrónico al departamento correspondiente.';
  const almost = 'El IVA se ingresará por el procedimiento publicado en la sede electrónica durante el periodo indicado.';
  const result = await verifyOfficialFiscalSources([candidate(boe, fabricated), candidate(aeat, unrelated.replace('correo', 'buzón'))], {
    question: '¿Cuál es el ámbito territorial del IVA?',
    fetchImpl: async () => html(`<article><div hidden>${fabricated}</div><p>${unrelated}</p><p>${almost}</p></article>`),
  });
  assert.deepEqual(result, []);
});

test('bounds fallback selection to two short, distinct excerpts', async () => {
  const longPrefix = 'Se aplicarán las disposiciones reglamentarias que correspondan a cada obligación '.repeat(5);
  const first = `${longPrefix} dentro del ámbito territorial del IVA en las operaciones gravadas por este impuesto.`;
  const second = 'El ámbito territorial del IVA se delimita en consideración a la operación sujeta y el lugar de prestación.';
  const third = 'La normativa del IVA recoge reglas sobre el ámbito de tributación de servicios y entregas de bienes.';
  const result = await verifyOfficialFiscalSources([{ url: boe }], {
    question: '¿Cuál es el ámbito territorial del IVA?',
    fetchImpl: async () => html(`<p>${first}</p><p>${second}</p><p>${third}</p>`),
  });
  const passages = result[0].extracto.split('\n\n');
  assert.equal(passages.length, 2);
  assert.ok(passages.every(passage => passage.length <= 300));
  assert.ok(passages.includes(second));
  assert.ok(passages.some(passage => first.replace(/\s+/g, ' ').includes(passage)));
});

test('scopes BOE retrieval to the cited article and returns its verified anchor', async () => {
  const elsewhere = 'El ámbito territorial del IVA incluye las reglas transitorias tratadas por esta disposición anterior.';
  const relevant = 'El ámbito territorial de aplicación del Impuesto sobre el Valor Añadido se determina conforme a los apartados de este artículo.';
  const later = 'El ámbito territorial de otros impuestos queda diferenciado del IVA en la disposición siguiente.';
  const result = await verifyOfficialFiscalSources([candidate(boe + '#a3', elsewhere)], {
    question: '¿Cuál es el ámbito territorial del IVA?',
    fetchImpl: async url => {
      if (url === boeApi + 'a3') return html('not available', { status: 404 });
      assert.equal(url, boe);
      return html(`<div class="bloque" id="a2"><p>${elsewhere}</p></div><div class="bloque" id="a3"><h5>Artículo 3. Territorialidad.</h5><p>${relevant}</p></div><div id="a4" class="bloque"><p>${later}</p></div>`);
    },
  });
  assert.deepEqual(result, [{
    nombre: 'BOE · BOE-A-1992-28740 · art. 3',
    tipo: 'normativa',
    url: boe + '#a3',
    extracto: relevant,
  }]);
});

test('prefers BOE public XML and takes one effective version without editorial notes', async () => {
  const old = 'La naturaleza del IVA anterior figuraba en una redacción histórica sustituida con posterioridad.';
  const current = 'El Impuesto sobre el Valor Añadido es un tributo de naturaleza indirecta que recae sobre el consumo.';
  const future = 'La naturaleza del IVA se modificará cuando llegue la fecha de entrada en vigor de esta versión.';
  const diagnostics = [];
  const contacted = [];
  const result = await verifyOfficialFiscalSources([candidate(boe + '#a1', old)], {
    question: '¿Cuál es la naturaleza del IVA?',
    onDiagnostic: code => diagnostics.push(code),
    fetchImpl: async (url, options) => {
      contacted.push(url);
      assert.equal(options.headers.Accept, 'application/xml');
      assert.equal(options.redirect, 'manual');
      return xmlBlock('a1',
        version('20200101', '20200101', `<p>${old}</p>`)
        + version('20240101', '20240101', `<p>${current}</p><blockquote><p>${old}</p></blockquote>`)
        + version('20250101', '20990101', `<p>${future}</p>`));
    },
  });
  assert.deepEqual(contacted, [boeApi + 'a1']);
  assert.deepEqual(diagnostics, ['http_200', 'excerpt_verified']);
  assert.equal(result[0].url, boe + '#a1');
  assert.equal(result[0].extracto, current);
});

test('reads exact additional, transitional and final provisions via official BOE XML', async () => {
  const sections = [
    ['da-4', 'disposición adicional'],
    ['dt-3', 'disposición transitoria'],
    ['df-2', 'disposición final'],
  ];
  const contacted = [];
  const result = await verifyOfficialFiscalSources(sections.map(([id]) => candidate(boe + '#' + id)), {
    fetchImpl: async (url, options) => {
      contacted.push(url);
      assert.equal(options.headers.Accept, 'application/xml');
      assert.equal(options.redirect, 'manual');
      return xmlBlock(url.slice(boeApi.length), version('20240101', '20240101', `<p>${excerpt}</p>`));
    },
  });
  assert.deepEqual(contacted, sections.map(([id]) => boeApi + id));
  assert.deepEqual(result, sections.map(([id, label]) => ({
    nombre: 'BOE · BOE-A-1992-28740 · ' + label,
    tipo: 'normativa',
    url: boe + '#' + id,
    extracto: excerpt,
  })));
});

test('falls back to the same provision and excludes adjacent provision or article text', async () => {
  const atDate = boe + '&p=20251231';
  const own = 'Las instalaciones de autoconsumo renovable del inmueble deben cumplir sus condiciones documentales y temporales.';
  const cited = [candidate(atDate + '#da-4', own), candidate(atDate + '#dt-3', excerpt), candidate(atDate + '#df-2', excerpt)];
  const requested = [];
  const result = await verifyOfficialFiscalSources(cited, {
    fetchImpl: async url => {
      requested.push(url);
      assert.equal(url, atDate);
      return html(`<div id="a10"><p>${excerpt}</p></div>
        <div id="da-4"><p>${own}</p></div>
        <div id="dt-3"><p>Disposición transitoria con contenido diferente.</p></div>
        <div id="df-1"><p>${excerpt}</p></div>`);
    },
  });
  assert.deepEqual(requested, [atDate, atDate, atDate]);
  assert.deepEqual(result.map(row => row.url), [atDate + '#da-4']);
  assert.equal(result[0].extracto, own);
});

test('rejects malformed or nonexistent BOE provision anchors without using the unscoped document', async () => {
  const contacted = [];
  const result = await verifyOfficialFiscalSources(
    ['da-0', 'dt-3%2F..', 'df-01', 'da-8'].map(id => candidate(boe + '#' + id)),
    {
      fetchImpl: async url => {
        contacted.push(url);
        return url.startsWith(boeApi)
          ? xmlBlock('da-9', version('20240101', '20240101', `<p>${excerpt}</p>`))
          : html(`<div class="bloque" id="da-9"><p>${excerpt}</p></div>`);
      },
    },
  );
  assert.deepEqual(contacted, [boeApi + 'da-8', boe]);
  assert.deepEqual(result, []);
});

test('invalid XML can only fall back to the same scoped BOE HTML article', async () => {
  const diagnostics = [];
  const urls = [];
  const result = await verifyOfficialFiscalSources([candidate(boe + '#a1')], {
    onDiagnostic: code => diagnostics.push(code),
    fetchImpl: async url => {
      urls.push(url);
      return url.startsWith(boeApi)
        ? xmlBlock('a2', version('20240101', '20240101', `<p>${excerpt}</p>`))
        : html(`<div id="a2"><p>${excerpt}</p></div>`);
    },
  });
  assert.deepEqual(urls, [boeApi + 'a1', boe]);
  assert.deepEqual(diagnostics, ['http_200', 'invalid_xml_article', 'http_200', 'excerpt_missing']);
  assert.deepEqual(result, []);
});

test('transport diagnostics never forward a raw error', async () => {
  const diagnostics = [];
  const result = await verifyOfficialFiscalSources([candidate(boe)], {
    onDiagnostic: code => diagnostics.push(code),
    fetchImpl: async () => { throw new TypeError('Contains sensitive mock response content'); },
  });
  assert.deepEqual(result, []);
  assert.deepEqual(diagnostics, ['fetch_type_error', 'excerpt_missing']);
});

test('requires a real BOE article marker for an explicitly scoped candidate', async () => {
  const sources = [{ url: boe, section: 3 }];
  const question = '¿Cuál es el ámbito territorial del IVA?';
  const paragraph = 'El ámbito territorial del IVA se delimita en consideración a la operación sujeta y el lugar de prestación.';
  const result = await verifyOfficialFiscalSources(sources, {
    question,
    fetchImpl: async () => html(`<div class="bloque" id="a4"><p>${paragraph}</p></div>`),
  });
  assert.deepEqual(result, []);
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
