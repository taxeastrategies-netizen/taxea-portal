const site = 'https://sede.agenciatributaria.gob.es';
const manuals = '/Sede/ayuda/manuales-videos-folletos/manuales-practicos/';
const maxBytes = 1_300_000;
const cache = new Map();
const htmlEntities = {
  amp: '&', apos: "'", quot: '"', nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  ntilde: 'ñ', uuml: 'ü', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  Ntilde: 'Ñ', Uuml: 'Ü', ndash: '–', mdash: '—', laquo: '«', raquo: '»', ordm: 'º', ordf: 'ª',
};

function decodeHtml(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (original, entity) => {
    if (!entity.startsWith('#')) return htmlEntities[entity] ?? original;
    const decimal = !entity.startsWith('#x');
    const point = Number.parseInt(entity.slice(decimal ? 1 : 2), decimal ? 10 : 16);
    return point > 31 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : ' ';
  });
}

function guideLinks(html, page, prefix) {
  const result = new Map();
  const content = html.replace(/<!--[\s\S]*?-->|<(?:script|style|template|nav|footer)\b[^>]*>[\s\S]*?<\/(?:script|style|template|nav|footer)>/gi, '');
  for (const match of content.matchAll(/<a\b([^>]{1,1800})>([\s\S]{1,1500}?)<\/a\s*>/gi)) {
    const href = match[1].match(/(?:^|\s)href\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!href || /\b(?:hidden|aria-hidden\s*=\s*["']true)/i.test(match[1])) continue;
    let url;
    try { url = new URL(decodeHtml(href[1] || href[2]), page); } catch { continue; }
    if (url.origin !== site || url.username || url.password || url.search || url.hash ||
        !url.pathname.startsWith(prefix) || !/^[a-z0-9_/.\-]+\.html$/i.test(url.pathname.slice(prefix.length))) continue;
    const title = decodeHtml(match[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/gu, ' ').trim();
    if (!title || title.length < 10 || title.length > 420 || !/[\p{L}]/u.test(title)) continue;
    result.set(url.href, { title, url: url.href });
  }
  return [...result.values()];
}

async function officialHtml(path, fetchImpl) {
  const url = site + path;
  const response = await fetchImpl(url, {
    redirect: 'manual',
    headers: { Accept: 'text/html' },
    signal: AbortSignal.timeout(3800),
  });
  if (!response.ok || response.redirected || (response.url && response.url !== url) ||
      !/^text\/html(?:;|$)/i.test(response.headers.get('content-type') || '') ||
      Number(response.headers.get('content-length')) > maxBytes || !response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '', size = 0, finished = false;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > maxBytes) return '';
      text += decoder.decode(chunk.value, { stream: true });
    }
    finished = true;
    return text + decoder.decode();
  } finally {
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const fiscalTitle = /deducci[oó]n|deducciones|bonificaci[oó]n|bonificaciones|incentivo|reserva para inversiones/i;
const referenceRow = (item, year, tax, scope, region) =>
  ({ ...item, exercise: year, tax, scope, region, id: `aeat-${year}-${new URL(item.url).pathname}`,
    category: item.title.toLowerCase().includes('bonificaci') ? 'Bonificación' : 'Incentivo del manual oficial',
    summary: 'Consulta las condiciones y límites del ejercicio en la guía oficial.', status: 'review' });

async function discover({ tax, year, region, regionalSlug, fetchImpl }) {
  const yy = String(year).slice(-2);
  const specs = tax === 'IRPF' ? [
    { path: `/Sede/Ayuda/${yy}Manual/100.html`, prefix: `${manuals}irpf-${year}/`,
      match: item => /\/c(?:16-deducciones-generales-cuota|18-cuota-liquida-resultante-autoliquidacion)\//i.test(item.url) },
    ...(regionalSlug ? [{ path: `/Sede/Ayuda/${yy}Manual/100/deducciones-autonomicas.html`,
      prefix: `${manuals}irpf-${year}-deducciones-autonomicas/${regionalSlug}/`, region }] : []),
  ] : [
    { path: `${manuals}manual-sociedades-${year}/capitulo-06-liquidacion-is-determinacion-tributaria/cuota-liquida-casilla-00592.html`,
      prefix: `${manuals}manual-sociedades-${year}/capitulo-06-liquidacion-is-determinacion-tributaria/cuota-liquida-casilla-00592/` },
    { path: `${manuals}manual-sociedades-${year}/capitulo-06-liquidacion-is-determinacion-tributaria/cuota-integra-ajustada-positiva-casilla-00582/bonificaciones-sobre-cuota-integra.html`,
      prefix: `${manuals}manual-sociedades-${year}/capitulo-06-liquidacion-is-determinacion-tributaria/cuota-integra-ajustada-positiva-casilla-00582/bonificaciones-sobre-cuota-integra/` },
    ...(['04','05'].includes(region) ? [{
      path: `${manuals}manual-sociedades-${year}/${region === '05' ? 'capitulo-12-regimen-fiscal-canarias' : 'capitulo-13-regimen-fiscal-illes-balears'}.html`,
      prefix: `${manuals}manual-sociedades-${year}/${region === '05' ? 'capitulo-12-regimen-fiscal-canarias' : 'capitulo-13-regimen-fiscal-illes-balears'}/`,
      region,
    }] : []),
  ];
  const pages = await Promise.all(specs.map(async spec => {
    const html = await officialHtml(spec.path, fetchImpl).catch(() => '');
    const links = guideLinks(html, site + spec.path, spec.prefix);
    return { spec, links: links.filter(item =>
      (fiscalTitle.test(item.title) || (tax === 'IRPF' && spec.region && /^(?:por|para)\s/i.test(item.title)))
      && !/^(?:resumen|cuadro resumen|introducci[oó]n|r[eé]gimen com[uú]n)/i.test(item.title)
      && (!spec.match || spec.match(item))) };
  }));
  const result = { items: [], manuals: [] };
  const seen = new Set();
  for (const { spec, links } of pages) {
    if (!links.length) continue;
    result.manuals.push({ name: `Guía ${tax} ${year}${spec.region ? ' · Territorio' : ' · Régimen común'}`, url: site + spec.path });
    for (const item of links) {
      if (seen.has(item.url)) continue;
      const personalizedRegion = spec.region || (/ceuta|melilla/i.test(item.title) && tax === 'IS' ? region : null);
      if (tax === 'IS' && /ceuta|melilla/i.test(item.title) && !['18','19'].includes(region)) continue;
      if (tax === 'IS' && !spec.region && /canarias|baleares|illes balears/i.test(item.title)) continue;
      seen.add(item.url);
      result.items.push(referenceRow(item, year, tax, personalizedRegion ? 'autonomica' : 'estatal', personalizedRegion));
    }
  }
  return result;
}

export async function readPublishedAnnualGuide({ tax, year, region, regionalSlug, fetchImpl = (...args) => fetch(...args) }) {
  if (!['IRPF', 'IS'].includes(tax) || !Number.isInteger(year) || year < 2026 || year > 2099 ||
      (regionalSlug && !/^comunidad-autonoma-[a-z-]+$/.test(regionalSlug))) return { items: [], manuals: [] };
  const key = `${tax}:${year}:${region ?? ''}`;
  const cached = cache.get(key);
  if (cached?.expires > Date.now()) return await cached.result;
  if (cache.size >= 64) cache.delete(cache.keys().next().value);
  const entry = { expires: Date.now() + 60_000, result: discover({ tax, year, region, regionalSlug, fetchImpl }) };
  cache.set(key, entry);
  const data = await entry.result;
  entry.expires = Date.now() + (data.items.length ? 3600_000 : 600_000);
  return data;
}
