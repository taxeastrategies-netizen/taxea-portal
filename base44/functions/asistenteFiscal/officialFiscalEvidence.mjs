const MAX_SOURCES = 5;
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_XML_BYTES = 384 * 1024;
const TIMEOUT_MS = 4000;
const XML_TIMEOUT_MS = 2000;
const MAX_PASSAGE_LENGTH = 300;
const MAX_PASSAGES = 2;
const MAX_SECTION_LENGTH = 12_000;
const BOE_ARTICLE = /^a[1-9]\d{0,3}(?:bis|ter|quater|quinquies|sexies|-[1-9]\d{0,2})?$/;
const BOE_PROVISION = /^(?:da|dt|df)-[1-9]\d{0,3}$/;
const BOE_ID = /^(?:BOE-A|BOC-j|BOCM-m|BOA-d|BOCT-c|BOCL-h)-\d{4}-\d{1,8}$/i;
const BOE_PREFIXES = ['BOE-A', 'BOC-j', 'BOCM-m', 'BOA-d', 'BOCT-c', 'BOCL-h'];
const ATC_REPEP_PATH = '/tributos/atc/w/regimen-especial-peque%C3%B1o-empresario-o-profesional-repep';
const BOE_PROVISION_LABELS = {
  da: 'disposición adicional',
  dt: 'disposición transitoria',
  df: 'disposición final',
};

const NORMATIVA = 'normativa';
const AYUDA = 'ayuda_oficial';
const CONSULTA = 'consulta_tributaria';
const CRITERIO = 'criterio_economico_administrativo';
const JURISPRUDENCIA = 'jurisprudencia_ue';

const authority = {
  'boe.es': 'BOE',
  'www.boe.es': 'BOE',
  'sede.agenciatributaria.gob.es': 'AEAT',
  'www3.gobiernodecanarias.org': 'Agencia Tributaria Canaria',
  'www.gobiernodecanarias.org': 'Boletín Oficial de Canarias',
  'petete.tributos.hacienda.gob.es': 'DGT',
  'petete.hacienda.gob.es': 'DGT',
  'serviciostelematicosext.hacienda.gob.es': 'TEAC / DYCTEA',
  'eur-lex.europa.eu': 'EUR-Lex / TJUE',
  'curia.europa.eu': 'CURIA / TJUE',
  'juris.curia.europa.eu': 'CURIA / TJUE',
};

function documentUrl(source, tipo, reference, query = {}) {
  const search = new URLSearchParams(query);
  const url = source.origin + source.pathname + (search.size ? `?${search}` : '');
  return reference ? { url, tipo, reference } : { url, tipo };
}

function identifier(source, parameter, format) {
  const [value, ...extras] = source.searchParams.getAll(parameter);
  return !extras.length && value && format.test(value) ? value : null;
}

export function normalizeOfficialFiscalSource(value) {
  if (typeof value !== 'string' || value.length > 1500) return null;
  const rawUrl = value.trim();
  if (!/^https:\/\/[a-z\d.-]+\//i.test(rawUrl) || /[\s\\\u0000-\u001f\u007f]/u.test(rawUrl)) return null;
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  const { hostname, pathname } = url;
  if (hostname === 'www3.gobiernodecanarias.org' &&
      pathname.toLowerCase() === ATC_REPEP_PATH.toLowerCase()) {
    return { url: url.origin + ATC_REPEP_PATH, tipo: AYUDA };
  }
  if (!Object.hasOwn(authority, hostname) || !/^\/[a-z\d/._-]*$/i.test(pathname) || pathname.includes('//')) return null;

  switch (hostname) {
    case 'www.boe.es':
    case 'boe.es': {
      if (!/^\/(?:buscar\/(?:act|doc)\.php|diario_boe\/txt\.php)$/i.test(pathname)) return null;
      const rawId = identifier(url, 'id', BOE_ID);
      const prefix = BOE_PREFIXES.find(value => rawId?.toLowerCase().startsWith(value.toLowerCase() + '-'));
      const id = prefix ? prefix + rawId.slice(prefix.length) : null;
      const fecha = identifier(url, 'p', /^\d{8}$/);
      return id ? documentUrl(url, NORMATIVA, id, { id, ...(fecha ? { p: fecha } : {}) }) : null;
    }

    case 'sede.agenciatributaria.gob.es':
      return /^\/Sede\/(?:(?:es_es|ca_es|eu_es|gl_es|va_es|en_gb)\/)?(?:ayuda|manuales|iva|irpf|impuesto-sobre-sociedades|impuesto-renta-no-residentes|impuestos-especiales-medioambientales|impuestos-tasas|declaraciones-informativas|todos-tramites|procedimientoini|vivienda-otros-inmuebles|censos-nif-domicilio-fiscal|normativa-criterios-interpretativos)\/(?:[a-z\d_-]+\/)*[a-z\d_-]+\.s?html$/i.test(pathname)
        ? documentUrl(url, AYUDA)
        : null;

    case 'www3.gobiernodecanarias.org': {
      const id = identifier(url, 'id', /^\d{1,12}$/);
      if (pathname === '/tributos/atc/doctrina-tributaria/detalle-consulta' && id) {
        return documentUrl(url, CONSULTA, undefined, { id });
      }
      return /^\/tributos\/atc\/(?:(?:es\/)?web\/agencia-tributaria-canaria\/)?w\/[a-z\d-]+\/?$/i.test(pathname)
        ? documentUrl(url, AYUDA)
        : null;
    }

    case 'www.gobiernodecanarias.org':
      return /^\/boc\/\d{4}\/\d{3}\/\d{3,8}\.html$/i.test(pathname)
        ? documentUrl(url, NORMATIVA)
        : null;

    case 'petete.hacienda.gob.es':
    case 'petete.tributos.hacienda.gob.es': {
      const num_consulta = identifier(url, 'num_consulta', /^V?\d{4}-\d{2}$/i)?.toUpperCase();
      if (pathname !== '/consultas/' || !num_consulta) return null;
      url.hostname = 'petete.tributos.hacienda.gob.es';
      return documentUrl(url, CONSULTA, num_consulta, { num_consulta });
    }

    case 'serviciostelematicosext.hacienda.gob.es': {
      if (!/^\/TEAC\/DYCTEA\/(?:criterio|textoresolucion)\.aspx$/i.test(pathname)) return null;
      const id = identifier(url, 'id', /^\d{2}\/\d{5}\/\d{4}\/\d{2}\/\d{1,2}\/\d{1,2}$/);
      return id ? documentUrl(url, CRITERIO, id.split('/').slice(0, 3).join('/'), { id }) : null;
    }

    case 'eur-lex.europa.eu': {
      if (!/^\/legal-content\/ES\/TXT\/$/i.test(pathname)) return null;
      const uri = identifier(url, 'uri', /^(?:CELEX:6\d{4}(?:CJ|CO|TJ|TO|FJ|FO)\d{4}(?:\(\d{2}\))?|ECLI:ECLI:EU:[CTF]:\d{4}:\d{1,5})$/i)?.toUpperCase();
      return uri ? documentUrl(url, JURISPRUDENCIA, uri.replace(/^ECLI:/, ''), { uri }) : null;
    }

    case 'curia.europa.eu':
    case 'juris.curia.europa.eu': {
      const docid = identifier(url, 'docid', /^[1-9]\d{0,8}$/);
      if (pathname !== '/juris/document/document.jsf' || !docid) return null;
      url.hostname = 'juris.curia.europa.eu';
      return documentUrl(url, JURISPRUDENCIA, undefined, { docid, doclang: 'ES' });
    }

    default:
      return null;
  }
}

const htmlEntities = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  ordm: 'º', ordf: 'ª', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  euro: '€', ndash: '–', mdash: '—', hellip: '…', sect: '§', middot: '·', shy: '',
};

function cleanText(text) {
  return text.normalize('NFC').replace(/\u00ad/g, '').replace(/\s+/gu, ' ').trim();
}

function decodeEntity(match, token) {
  if (token[0] !== '#') return Object.hasOwn(htmlEntities, token) ? htmlEntities[token] : match;
  const hex = token[1]?.toLowerCase() === 'x';
  const codePoint = Number.parseInt(token.slice(hex ? 2 : 1), hex ? 16 : 10);
  return codePoint > 0 && codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff)
    ? String.fromCodePoint(codePoint)
    : ' ';
}

const discarded = new Set(['head', 'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'textarea', 'nav', 'header', 'footer']);
const rawText = new Set(['script', 'style', 'iframe', 'textarea']);
const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const blocks = /^(?:address|article|aside|blockquote|br|div|dl|dt|dd|h[1-6]|hr|li|main|ol|p|pre|section|table|td|th|tr|ul)$/;
const htmlTag = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][a-z\d:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>|<![^<>]*>/gi;
const attribute = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;

function isHidden(attrs) {
  for (const [, name, double, single, plain] of attrs.matchAll(attribute)) {
    const key = name.toLowerCase();
    const value = (double ?? single ?? plain ?? '').trim().toLowerCase();
    if (key === 'hidden' || (key === 'aria-hidden' && value === 'true')) return true;
    if (key === 'style' && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/.test(value)) return true;
  }
  return false;
}

function getAttribute(attrs, key) {
  for (const [, name, double, single, plain] of attrs.matchAll(attribute)) {
    if (name === key) return double ?? single ?? plain ?? '';
  }
  return '';
}

function boeSectionId(source, parsed) {
  const url = new URL(parsed.url);
  if (!['www.boe.es', 'boe.es'].includes(url.hostname) || url.pathname !== '/buscar/act.php') return '';
  const anchor = new URL(source.url).hash.slice(1);
  if (BOE_ARTICLE.test(anchor) || BOE_PROVISION.test(anchor)) return anchor;
  if (/^(?:a\d|(?:da|dt|df)-)/i.test(anchor)) return null;
  const explicit = typeof source.section === 'number' || typeof source.section === 'string' ? String(source.section) : '';
  return /^[1-9]\d{0,3}$/.test(explicit) ? `a${explicit}` : '';
}

function boeSectionLabel(sectionId) {
  if (/^a\d+-/.test(sectionId)) return 'precepto';
  if (sectionId.startsWith('a')) return `art. ${sectionId.slice(1)}`;
  return BOE_PROVISION_LABELS[sectionId.slice(0, 2)];
}

function boeSection(html, sectionId) {
  let start;
  for (const tag of html.matchAll(htmlTag)) {
    const [, closing, name, attrs] = tag;
    if (closing || !name || !/^(?:a|div|section|article|h[1-6])$/i.test(name)) continue;
    const id = /(?:^|\s)id\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
    const value = id?.[1] ?? id?.[2] ?? id?.[3];
    if (start === undefined) {
      if (value === sectionId && !isHidden(attrs)) start = tag.index + tag[0].length;
      continue;
    }
    if (tag.index - start >= MAX_SECTION_LENGTH) break;
    if (BOE_ARTICLE.test(value || '') || BOE_PROVISION.test(value || '') || /^(?:da|dt|df)$/.test(value || '')) {
      return html.slice(start, tag.index);
    }
    if (name.toLowerCase() === 'div' && /(?:^|\s)class\s*=\s*(?:"[^"]*\bbloque\b[^"]*"|'[^']*\bbloque\b[^']*'|bloque\b)/i.test(attrs)) {
      return html.slice(start, tag.index);
    }
  }
  return start === undefined ? '' : html.slice(start, start + MAX_SECTION_LENGTH);
}

function visibleText(html) {
  const text = [];
  let end = 0;
  let ignoredTag = '';
  let ignoredDepth = 0;
  for (const tag of html.matchAll(htmlTag)) {
    const [token, closing, name, attrs] = tag;
    const nameLower = name?.toLowerCase();
    if (!ignoredDepth) text.push(html.slice(end, tag.index));
    end = tag.index + token.length;

    if (ignoredDepth) {
      if (nameLower === ignoredTag && closing) ignoredDepth -= 1;
      else if (nameLower === ignoredTag && !rawText.has(ignoredTag) && !attrs.trimEnd().endsWith('/')) ignoredDepth += 1;
      continue;
    }

    if (!nameLower) continue;
    if (!closing && (discarded.has(nameLower) || isHidden(attrs))) {
      if (!voidTags.has(nameLower) && !attrs.trimEnd().endsWith('/')) {
        ignoredTag = nameLower;
        ignoredDepth = 1;
      }
      text.push(' ');
    } else if (blocks.test(nameLower)) {
      text.push('\n');
    }
  }
  if (!ignoredDepth) text.push(html.slice(end));
  return text.join('').replace(/&(#[xX][\da-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,12});/g, decodeEntity);
}

async function boundedBody(response, format, limit, diagnostic) {
  if (!response.body) {
    diagnostic('empty_body');
    return '';
  }
  const contentType = response.headers.get('content-type') || '';
  if (!format.test(contentType)) {
    diagnostic('invalid_content_type');
    return '';
  }
  if (Number(response.headers.get('content-length')) > limit) {
    diagnostic('body_too_large');
    return '';
  }
  const legacyEncoding = /charset\s*=\s*["']?(?:iso-8859-1|windows-1252)\b/i.test(contentType);
  const decoder = new TextDecoder(legacyEncoding ? 'windows-1252' : 'utf-8');
  const reader = response.body.getReader();
  let bytes = 0;
  let html = '';
  let complete = false;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        diagnostic('body_too_large');
        return '';
      }
      html += decoder.decode(chunk.value, { stream: true });
    }
    complete = true;
    return html + decoder.decode();
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function boeXmlUrl(candidate) {
  if (!candidate.sectionId || new URL(candidate.url).searchParams.has('p')) return '';
  return `https://www.boe.es/datosabiertos/api/legislacion-consolidada/id/${candidate.reference}/texto/bloque/${candidate.sectionId}`;
}

function boeXmlSection(xml, sectionId, diagnostic) {
  const content = xml.replace(/<!--[\s\S]*?-->/g, '');
  const response = /^\s*(?:<\?xml\s[^<>]*\?>\s*)?<response\b[^<>]*>\s*<status>\s*<code>\s*200\s*<\/code>[\s\S]*?<\/status>\s*<data>\s*<bloque\b([^<>]*)>([\s\S]*?)<\/bloque>\s*<\/data>\s*<\/response>\s*$/i.exec(content);
  if (!response || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(content) || getAttribute(response[1], 'id') !== sectionId
    || getAttribute(response[1], 'tipo') !== 'precepto' || /<bloque\b/i.test(response[2])) {
    diagnostic('invalid_xml_article');
    return null;
  }

  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const expires = getAttribute(response[1], 'fecha_caducidad');
  let latestPublication = '';
  let latestHtml = '';
  if (!/^\d{8}$/.test(expires) || expires > today) {
    for (const [, attrs, text] of response[2].matchAll(/<version\b([^<>]*)>([\s\S]*?)<\/version>/gi)) {
      const published = getAttribute(attrs, 'fecha_publicacion');
      const effective = getAttribute(attrs, 'fecha_vigencia') || published;
      if (!/^\d{8}$/.test(published) || !/^\d{8}$/.test(effective) || published > today || effective > today || published < latestPublication) continue;
      latestPublication = published;
      latestHtml = text;
    }
  }

  if (!latestPublication) diagnostic('xml_no_effective_version');
  return latestHtml.replace(/<blockquote\b[^>]*>[\s\S]*?<\/blockquote\s*>/gi, ' ');
}

function literalExcerpt(text, quote) {
  const escaped = quote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = /^[\p{L}\p{N}]/u.test(quote) ? '(?<![\\p{L}\\p{N}])' : '';
  const end = /[\p{L}\p{N}]$/u.test(quote) ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp(start + escaped + end, 'iu').exec(text)?.[0];
}

const stopWords = new Set(
  ('acerca ademas alguna algunas alguno algunos aqui asi ahora bajo cada caso casos como con cual cuales cuando cuya cuyo deber debe deben debo del desde donde durante dicha dicho dichas dichos ellos ellas entre esa esas eso esta estas este estos existen han hasta hacer indican incluye informacion legal las les los manera mas misma mismo mucho muy nuestra nuestro otra otras otro otros para pero puede pueden porque posible poco podria cualquier quiero que quien quienes relacion respecto sean segun sera seran siendo sobre solo son tal tales tambien tiene tienen toda todas todo todos tanto tras una unas uno unos usted utiliza varios').split(' '),
);

function wordTokens(text) {
  const normal = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/\bimpuesto sobre el valor anadido\b/g, 'iva')
    .replace(/\bimpuesto general indirecto canario\b/g, 'igic')
    .replace(/\bimpuesto sobre la renta de las personas fisicas\b/g, 'irpf');
  const words = normal.match(/[a-z]+|\d+/g) || [];
  return words.filter(word => (word.length >= 3 || /^\d{2,}$/.test(word)) && !stopWords.has(word));
}

function topicToken(word) {
  if (/^territori(?:o|os|al|ales|alidad)$/.test(word)) return 'territori';
  if (word.length < 6) return word;
  return word
    .replace(/(?:aciones|acion|amientos|amiento|imientos|imiento|ibles|ible|ables|able)$/u, '')
    .replace(/(?:ar|er|ir|es|s)$/u, '');
}

function topicTerms(text) {
  return new Set(wordTokens(text).map(topicToken));
}

function questionPassages(visible, questionTerms, hint, preferPreface) {
  if (questionTerms.size < 2) return '';
  const hintTerms = topicTerms(hint);
  const ranked = [];
  const compare = (a, b) => b.relevant - a.relevant || b.hints - a.hints || a.position - b.position;
  let position = 0;
  for (const sentence of visible.split(/\n+|(?<=[.!?…])\s+(?=[¿¡«"“A-ZÁÉÍÓÚÜÑ0-9])/u)) {
    const text = cleanText(sentence);
    if (text.length < 45 || /[<>\p{Cc}]/u.test(text)) continue;
    position += 1;
    const words = text.split(' ');
    let best;
    for (let start = 0; start < words.length;) {
      let end = start;
      let size = 0;
      while (end < words.length && size + words[end].length + 1 <= MAX_PASSAGE_LENGTH) {
        size += words[end].length + 1;
        end += 1;
      }
      if (end - start >= 7) {
        const passage = words.slice(start, end).join(' ');
        const terms = topicTerms(passage);
        const relevant = [...terms].filter(term => questionTerms.has(term)).length;
        if (relevant >= 2) {
          const hints = [...terms].filter(term => hintTerms.has(term) && !questionTerms.has(term)).length;
          const item = { passage, relevant, hints, position: preferPreface ? position : 0 };
          if (!best || compare(item, best) < 0) best = item;
        }
      }
      if (end >= words.length) break;
      start += Math.max(1, Math.floor((end - start) / 2));
    }
    if (best && !ranked.some(item => item.passage === best.passage)) {
      ranked.push(best);
      ranked.sort(compare);
      if (ranked.length > MAX_PASSAGES) ranked.pop();
    }
  }
  return ranked.map(({ passage }) => passage).join('\n\n');
}

async function fetchEvidence(url, format, fetchImpl, milliseconds, diagnostic) {
  if (milliseconds <= 0) return '';
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      diagnostic('timeout');
      resolve('');
      controller.abort();
    }, milliseconds);
  });
  const request = async () => {
    const xml = format === 'xml';
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: xml ? 'application/xml' : 'text/html, application/xhtml+xml' },
      signal: controller.signal,
    });
    if (Number.isInteger(response.status) && response.status >= 100 && response.status <= 599) diagnostic(`http_${response.status}`);
    if ((response.status >= 300 && response.status < 400) || response.redirected ||
        (response.url && (xml ? response.url : normalizeOfficialFiscalSource(response.url)?.url) !== url)) {
      diagnostic('redirect_or_url_mismatch');
      return '';
    }
    if (!response.ok) return '';
    const mime = xml ? /^(?:application|text)\/xml(?:;|$)/i : /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i;
    return await boundedBody(response, mime, xml ? MAX_XML_BYTES : MAX_BYTES, diagnostic);
  };
  try {
    return await Promise.race([request().catch((error) => {
      if (!controller.signal.aborted) {
        const detail = String(error?.message || '') + ' ' + String(error?.cause?.message || '');
        const code = /certificate|tls|issuer|ssl/i.test(detail) ? 'fetch_tls'
          : /redirect/i.test(detail) ? 'fetch_redirect'
          : /dns|resolve|ENOTFOUND/i.test(detail) ? 'fetch_dns'
          : /not allowed|denied|blocked|forbidden|permission/i.test(detail) ? 'fetch_policy'
          : /illegal invocation|invalid receiver|invalid argument|invalid url/i.test(detail) ? 'fetch_invalid_request'
          : /network|connect|tcp|sending request|socket/i.test(detail) ? 'fetch_network'
          : error?.name === 'TypeError' ? 'fetch_type_error' : 'fetch_error';
        diagnostic(code);
      }
      return '';
    }), deadline]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function verifyCandidate(candidate, fetchImpl, questionTerms, diagnostic) {
  const deadline = Date.now() + TIMEOUT_MS;
  const xmlUrl = boeXmlUrl(candidate);
  const xml = xmlUrl ? await fetchEvidence(xmlUrl, 'xml', fetchImpl, XML_TIMEOUT_MS, diagnostic) : '';
  let scoped = xml ? boeXmlSection(xml, candidate.sectionId, diagnostic) : null;
  if (scoped === null) {
    const html = await fetchEvidence(candidate.url, 'html', fetchImpl, deadline - Date.now(), diagnostic);
    scoped = candidate.sectionId ? boeSection(html, candidate.sectionId) : html;
  }

  const visible = visibleText(scoped);
  const text = cleanText(visible);
  const exact = candidate.extracto && literalExcerpt(text, candidate.extracto);
  const exactTopic = !questionTerms.size ||
    (exact && [...topicTerms(exact)].filter(term => questionTerms.has(term)).length >= Math.min(questionTerms.size, 2));
  const curatedExcerpt = candidate.trustedTerms && questionPassages(visible, candidate.trustedTerms, candidate.question, true);
  const extracto = curatedExcerpt || (exactTopic && exact) ||
    questionPassages(visible, questionTerms, candidate.extracto, Boolean(candidate.sectionId));
  if (!extracto) {
    diagnostic('excerpt_missing');
    return null;
  }
  diagnostic('excerpt_verified');
  const reference = candidate.reference || (candidate.referencia && literalExcerpt(text, candidate.referencia));
  const name = authority[new URL(candidate.url).hostname];
  return {
    nombre: [name, reference, candidate.sectionId && boeSectionLabel(candidate.sectionId)].filter(Boolean).join(' · '),
    url: candidate.sectionId ? `${candidate.url}#${candidate.sectionId}` : candidate.url,
    tipo: candidate.tipo,
    extracto,
    ...(curatedExcerpt ? { curated: true } : {}),
  };
}

export async function verifyOfficialFiscalSources(sources, {
  fetchImpl = (...args) => globalThis.fetch(...args), question, onDiagnostic, officialFallbacks = [],
} = {}) {
  if (!Array.isArray(sources) || typeof fetchImpl !== 'function') return [];
  const questionTerms = typeof question === 'string' ? topicTerms(question.slice(0, 4000)) : new Set();
  const candidates = new Map();
  const prioritized = [
    ...(Array.isArray(officialFallbacks) ? officialFallbacks.slice(0, 3).map(source => ({ source, trusted: true })) : []),
    ...sources.slice(0, MAX_SOURCES).map(source => ({ source, trusted: false })),
  ];
  for (const { source, trusted } of prioritized) {
    const parsed = normalizeOfficialFiscalSource(source?.url);
    if (!parsed) continue;
    const sectionId = boeSectionId(source, parsed);
    if (sectionId === null) continue;
    const key = sectionId ? `${parsed.url}#${sectionId}` : parsed.url;
    if (candidates.has(key)) continue;
    const supplied = typeof source.extracto === 'string' && source.extracto.length <= 300 ? cleanText(source.extracto) : '';
    const extracto = supplied.length >= 35 && supplied.length <= 150 && !/[<>\p{Cc}]/u.test(supplied) ? supplied : '';
    const trustedTerms = trusted && typeof source.topicTerms === 'string' ? topicTerms(source.topicTerms.slice(0, 250)) : null;
    if (!extracto && questionTerms.size < 2 && !trustedTerms?.size) continue;
    const referencia = typeof source.referencia === 'string' && source.referencia.length <= 90 ? cleanText(source.referencia) : '';
    candidates.set(key, { ...parsed, referencia, extracto, sectionId, trustedTerms, question: typeof question === 'string' ? question.slice(0, 4000) : '' });
    if (candidates.size === MAX_SOURCES) break;
  }
  const diagnostic = (code) => {
    try { onDiagnostic?.(code); } catch { /* Observability cannot interrupt verification. */ }
  };
  return (await Promise.all([...candidates.values()].map((item) => verifyCandidate(item, fetchImpl, questionTerms, diagnostic)))).filter(Boolean);
}
