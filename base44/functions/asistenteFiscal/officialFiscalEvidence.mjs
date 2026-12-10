const MAX_SOURCES = 5;
const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 4000;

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
  if (!Object.hasOwn(authority, hostname) || !/^\/[a-z\d/._-]*$/i.test(pathname) || pathname.includes('//')) return null;

  switch (hostname) {
    case 'www.boe.es':
    case 'boe.es': {
      if (!/^\/(?:buscar\/(?:act|doc)\.php|diario_boe\/txt\.php)$/i.test(pathname)) return null;
      const id = identifier(url, 'id', /^BOE-A-\d{4}-\d{1,8}$/i)?.toUpperCase();
      const fecha = identifier(url, 'p', /^\d{8}$/);
      return id ? documentUrl(url, NORMATIVA, id, { id, ...(fecha ? { p: fecha } : {}) }) : null;
    }

    case 'sede.agenciatributaria.gob.es':
      return /^\/Sede\/(?:(?:es_es|ca_es|eu_es|gl_es|va_es|en_gb)\/)?(?:ayuda|manuales|iva|irpf|impuesto-sobre-sociedades|impuesto-renta-no-residentes|impuestos-especiales-medioambientales|declaraciones-informativas|todos-tramites|procedimientoini|censos-nif-domicilio-fiscal|normativa-criterios-interpretativos)\/(?:[a-z\d_-]+\/)*[a-z\d_-]+\.html$/i.test(pathname)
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
      text.push(' ');
    }
  }
  if (!ignoredDepth) text.push(html.slice(end));
  return cleanText(text.join('').replace(/&(#[xX][\da-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,12});/g, decodeEntity));
}

async function boundedHtml(response) {
  if (!response.ok || response.redirected || !response.body) return '';
  const contentType = response.headers.get('content-type') || '';
  if (!/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType)) return '';
  if (Number(response.headers.get('content-length')) > MAX_BYTES) return '';
  const legacyEncoding = /charset\s*=\s*["']?(?:iso-8859-1|windows-1252)\b/i.test(contentType);
  const decoder = new TextDecoder(legacyEncoding ? 'windows-1252' : 'utf-8');
  const reader = response.body.getReader();
  let bytes = 0;
  let html = '';
  let complete = false;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > MAX_BYTES) return '';
      html += decoder.decode(chunk.value, { stream: true });
    }
    complete = true;
    return html + decoder.decode();
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function literalExcerpt(text, quote) {
  const escaped = quote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = /^[\p{L}\p{N}]/u.test(quote) ? '(?<![\\p{L}\\p{N}])' : '';
  const end = /[\p{L}\p{N}]$/u.test(quote) ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp(start + escaped + end, 'iu').exec(text)?.[0];
}

async function verifyCandidate(candidate, fetchImpl) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
      controller.abort();
    }, TIMEOUT_MS);
  });
  const request = async () => {
    const response = await fetchImpl(candidate.url, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      headers: { Accept: 'text/html, application/xhtml+xml' },
      signal: controller.signal,
    });
    if (response.url && normalizeOfficialFiscalSource(response.url)?.url !== candidate.url) return null;
    const text = visibleText(await boundedHtml(response));
    const extracto = literalExcerpt(text, candidate.extracto);
    if (!extracto) return null;
    const reference = candidate.reference || (candidate.referencia && literalExcerpt(text, candidate.referencia));
    const name = authority[new URL(candidate.url).hostname];
    return {
      nombre: reference ? `${name} · ${reference}` : name,
      url: candidate.url,
      tipo: candidate.tipo,
      extracto,
    };
  };
  try {
    return await Promise.race([request().catch(() => null), deadline]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function verifyOfficialFiscalSources(sources, { fetchImpl = globalThis.fetch } = {}) {
  if (!Array.isArray(sources) || typeof fetchImpl !== 'function') return [];
  const candidates = new Map();
  for (const source of sources.slice(0, MAX_SOURCES)) {
    const parsed = normalizeOfficialFiscalSource(source?.url);
    if (!parsed || candidates.has(parsed.url) || typeof source.extracto !== 'string' || source.extracto.length > 300) continue;
    const extracto = cleanText(source.extracto);
    if (extracto.length < 35 || extracto.length > 150 || /[<>\p{Cc}]/u.test(extracto)) continue;
    const referencia = typeof source.referencia === 'string' && source.referencia.length <= 90 ? cleanText(source.referencia) : '';
    candidates.set(parsed.url, { ...parsed, referencia, extracto });
  }
  return (await Promise.all([...candidates.values()].map((item) => verifyCandidate(item, fetchImpl)))).filter(Boolean);
}
