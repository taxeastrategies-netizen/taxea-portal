const site = 'https://sede.agenciatributaria.gob.es';
const manuals = '/Sede/ayuda/manuales-videos-folletos/manuales-practicos/';
const annualIndex = '/Sede/manuales-practicos.html';
const corporateIndex = '/Sede/manuales/sociedades_.html';
const pdfLibrary = '/static_files/Sede/Biblioteca/Manual/Practicos/';
const maxBytes = 1_300_000;
const cache = new Map();
const indexes = new Map();
const defaultFetch = (...args) => fetch(...args);
const htmlEntities = {
  amp: '&', apos: "'", quot: '"', nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  ntilde: 'ñ', uuml: 'ü', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  Ntilde: 'Ñ', Uuml: 'Ü', ndash: '–', mdash: '—', laquo: '«', raquo: '»', ordm: 'º', ordf: 'ª',
};

function decodeHtml(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (original, entity) => {
    if (!entity.startsWith('#')) return htmlEntities[entity] ?? original;
    const decimal = !entity.toLowerCase().startsWith('#x');
    const point = Number.parseInt(entity.slice(decimal ? 1 : 2), decimal ? 10 : 16);
    return point > 31 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : ' ';
  });
}

const plainText = value => decodeHtml(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/gu, ' ').trim();
const folded = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function guideLinks(html, page, accept, excludeNavigation = false) {
  const result = new Map();
  let content = html.replace(/<!--[\s\S]*?-->|<(script|style|template|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  if (excludeNavigation) content = content.replace(/<nav\b[^>]*>[\s\S]*?<\/nav\s*>/gi, '');
  for (const match of content.matchAll(/<a\b([^>]{1,1800})>([\s\S]{1,1500}?)<\/a\s*>/gi)) {
    const href = match[1].match(/(?:^|\s)href\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!href || /\b(?:hidden|aria-hidden\s*=\s*["']true)/i.test(match[1])) continue;
    let url;
    try { url = new URL(decodeHtml(href[1] || href[2]), page); } catch { continue; }
    if (url.origin !== site || url.username || url.password || url.search || url.hash ||
        !/^\/[a-z0-9_/.\-]+\.(?:s?html|pdf)$/i.test(url.pathname)) continue;
    const title = plainText(match[2]);
    if (!title || title.length < 10 || title.length > 420 || !/[\p{L}]/u.test(title)) continue;
    if (accept(url, title) && !result.has(url.href)) result.set(url.href, { title, url: url.href });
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
const incentiveHeading = /^(?:(?:\d+(?:\.\d+)*|[a-z])[.)-]?\s+)*(?:deduccion(?:es)?|bonificacion(?:es)?|incentivos?|reservas? para inversiones)\b/i;
const referenceRow = (item, year, tax, scope, region) =>
  ({ ...item, exercise: year, tax, scope, region, id: `aeat-${year}-${new URL(item.url).pathname}`,
    category: item.title.toLowerCase().includes('bonificaci') ? 'Bonificación' : 'Incentivo del manual oficial',
    summary: 'Consulta las condiciones y límites del ejercicio en la guía oficial.', status: 'review' });

const label = /^manual practico (?:de(?:l)? )?(renta|irpf|impuesto sobre la renta de las personas fisicas|(?:impuesto sobre )?sociedades) (?:del ejercicio |ejercicio )?(\d{4})\b(.*)$/;

function editionLabel(title) {
  const match = folded(title).match(label);
  if (!match) return null;
  return {
    tax: match[1].includes('sociedades') ? 'IS' : 'IRPF',
    year: Number(match[2]),
    regional: /deducciones autonomicas|\bparte\s*2\b/.test(match[3]),
  };
}

function editionPath(path, tax, year) {
  const lower = path.toLowerCase();
  const subject = tax === 'IRPF' ? /(?:renta|irpf)/ : /sociedades/;
  const legacy = lower.match(/^\/sede\/ayuda\/(\d{2})manual\/(.+)$/);
  if (legacy) return legacy[1] === String(year).slice(-2) &&
    (new RegExp(`^${tax === 'IRPF' ? '100' : '200'}[/.]`).test(legacy[2]) || subject.test(legacy[2]));
  const taxSection = tax === 'IRPF' ? '/sede/irpf/' : '/sede/impuesto-sobre-sociedades/';
  if (!lower.startsWith(manuals.toLowerCase()) && !lower.startsWith(pdfLibrary.toLowerCase()) &&
      !(lower.startsWith(taxSection) && /manual|guia/.test(lower))) return false;
  const containsYear = new RegExp(`(?:^|[^0-9])${year}(?:[^0-9]|$)`).test(lower);
  const scopedPath = lower.replace(manuals.toLowerCase(), '').replace(pdfLibrary.toLowerCase(), '');
  return containsYear && subject.test(scopedPath);
}

async function loadIndex(path, fetchImpl) {
  const existing = fetchImpl === defaultFetch ? indexes.get(path) : null;
  if (existing?.expires > Date.now()) return existing.links;
  const links = officialHtml(path, fetchImpl).then(html => guideLinks(html, site + path, (url, title) => {
    const match = editionLabel(title);
    return match && editionPath(url.pathname, match.tax, match.year);
  })).catch(() => []);
  if (fetchImpl === defaultFetch) indexes.set(path, { expires: Date.now() + 60_000, links });
  return links;
}

const displayManual = entry => ({ name: entry.title.replace(/\s*\([^)]*\bpdf[^)]*(?:\)[^)]*)?\)\s*$/i, '').trim(), url: entry.url });

function regionOfItem(item, tax, regionalSlug) {
  const path = new URL(item.url).pathname.toLowerCase();
  if (tax === 'IRPF') {
    if (!regionalSlug) return false;
    const territory = regionalSlug.replace('comunidad-autonoma-', '');
    return path.split('/').slice(0, -1).some(part => part === regionalSlug || part === territory);
  }
  if (/canarias|zona-especial-canaria/.test(path) || /\bcanarias\b/.test(folded(item.title))) return '05';
  if (/baleares|illes-balears/.test(path) || /\b(?:baleares|balears)\b/.test(folded(item.title))) return '04';
  if (/ceuta|melilla/.test(path + ' ' + folded(item.title))) return 'ceuta-melilla';
  return false;
}

function editionRows(html, edition, options) {
  const { tax, year, region, regionalSlug } = options;
  const regional = editionLabel(edition.title)?.regional;
  const links = guideLinks(html, edition.url, url => !/\.pdf$/i.test(url.pathname) &&
    url.href !== edition.url && editionPath(url.pathname, tax, year));
  return links.flatMap(item => {
    const territorial = regionOfItem(item, tax, regionalSlug);
    const path = new URL(item.url).pathname.toLowerCase();
    const title = folded(item.title);
    let applicableRegion = null;
    if (tax === 'IRPF') {
      if (regional) {
        if (!territorial || !region || !(/^(?:por|para)\s/.test(title) || incentiveHeading.test(title))) return [];
        applicableRegion = region;
      } else {
        if (/deducciones-autonomicas|comunidad-autonoma-/.test(path) || !incentiveHeading.test(title)) return [];
        if (/\b(?:ceuta|melilla)\b/.test(title)) {
          if (!['18', '19'].includes(region)) return [];
          applicableRegion = region;
        } else if (/\b(canarias|la palma)\b/.test(title) || /canarias|isla-palma/.test(path)) {
          if (region !== '05') return [];
          applicableRegion = region;
        } else if (/\b(?:baleares|balears)\b/.test(title) || /baleares|balears/.test(path)) {
          if (region !== '04') return [];
          applicableRegion = region;
        }
      }
    } else {
      if (!incentiveHeading.test(title)) return [];
      if (territorial) {
        if (territorial === 'ceuta-melilla' ? !['18', '19'].includes(region) : territorial !== region) return [];
        applicableRegion = region;
      }
    }
    return [referenceRow(item, year, tax, applicableRegion ? 'autonomica' : 'estatal', applicableRegion)];
  });
}

async function discoverCanonical({ tax, year, region, regionalSlug, fetchImpl }, editions) {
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
  const pages = await Promise.all(specs.filter(spec => editions.some(edition => !/\.pdf$/i.test(edition.url) &&
    (tax === 'IS' || Boolean(spec.region) === editionLabel(edition.title).regional))).map(async spec => {
    const html = await officialHtml(spec.path, fetchImpl).catch(() => '');
    const links = guideLinks(html, site + spec.path, url => url.pathname.startsWith(spec.prefix) &&
      /\.html$/i.test(url.pathname), true);
    return { spec, links: links.filter(item =>
      (fiscalTitle.test(item.title) || (tax === 'IRPF' && spec.region && /^(?:por|para)\s/i.test(item.title)))
      && !/^(?:resumen|cuadro resumen|introducci[oó]n|r[eé]gimen com[uú]n)/i.test(item.title)
      && (!spec.match || spec.match(item))) };
  }));
  const items = [];
  const seen = new Set();
  for (const { spec, links } of pages) {
    if (!links.length) continue;
    for (const item of links) {
      if (seen.has(item.url)) continue;
      const personalizedRegion = spec.region || (/ceuta|melilla/i.test(item.title) && tax === 'IS' ? region : null);
      if (tax === 'IS' && /ceuta|melilla/i.test(item.title) && !['18','19'].includes(region)) continue;
      if (tax === 'IS' && !spec.region && /canarias|baleares|illes balears/i.test(item.title)) continue;
      seen.add(item.url);
      items.push(referenceRow(item, year, tax, personalizedRegion ? 'autonomica' : 'estatal', personalizedRegion));
    }
  }
  return items;
}

const emptyResult = publication => ({ publication, items: [], manuals: [] });

async function discover(options) {
  const { tax, year, fetchImpl } = options;
  let entries = (await loadIndex(annualIndex, fetchImpl)).filter(entry => editionLabel(entry.title).tax === tax);
  if (!entries.length && tax === 'IS') entries = await loadIndex(corporateIndex, fetchImpl);
  if (!entries.length) return emptyResult('unavailable');
  const editions = entries.filter(entry => editionLabel(entry.title).year === year);
  if (!editions.length) return emptyResult('pending');

  const htmlEditions = editions.filter(edition => !/\.pdf$/i.test(edition.url));
  const pages = await Promise.all(htmlEditions.map(async edition => ({ edition,
    html: await officialHtml(new URL(edition.url).pathname, fetchImpl).catch(() => '') })));
  const items = pages.flatMap(({ edition, html }) => editionRows(html, edition, options));
  const missingScope = (edition) => {
    const regional = editionLabel(edition.title).regional;
    return !items.some(item => Boolean(item.region) === regional);
  };
  if (htmlEditions.some(missingScope)) {
    items.push(...await discoverCanonical(options, htmlEditions.filter(missingScope)));
  }
  const index = new Map(items.map(item => [item.url, item]));
  return { publication: 'published', manuals: editions.map(displayManual), items: [...index.values()] };
}

export async function readPublishedAnnualGuide({ tax, year, region, regionalSlug, fetchImpl = defaultFetch }) {
  if (!['IRPF', 'IS'].includes(tax) || !Number.isInteger(year) || year < 2025 || year > 2099 ||
      (regionalSlug && !/^comunidad-autonoma-[a-z-]+$/.test(regionalSlug))) return emptyResult('unavailable');
  if (fetchImpl !== defaultFetch) return discover({ tax, year, region, regionalSlug, fetchImpl });
  const key = `${tax}:${year}:${region ?? ''}`;
  const cached = cache.get(key);
  if (cached?.expires > Date.now()) return await cached.result;
  if (cache.size >= 64) cache.delete(cache.keys().next().value);
  const entry = { expires: Date.now() + 60_000, result: discover({ tax, year, region, regionalSlug, fetchImpl }) };
  cache.set(key, entry);
  const data = await entry.result;
  entry.expires = Date.now() + (data.items.length ? 3600_000 : data.publication === 'unavailable' ? 60_000 : 600_000);
  return data;
}
