import { deriveDetectorProfile } from './profile.mjs';
import { irpfCatalogue, irpfCatalogueUpdates, irpfCoverage, irpfForalSources } from './irpfCatalogue.mjs';
import { isCatalogue, isCatalogueUpdates, isCatalogueMetadata, isForalSources } from './isCatalogue.mjs';
import { readPublishedAnnualGuide } from './liveAnnual.mjs';
import { regionalIRPFLaw, verifiedRegionalMeasures } from './regionalReference.mjs';

const publishedYear = 2025;
const aeat = 'https://sede.agenciatributaria.gob.es/Sede';
const official = (name, url) => ({ name, url });
const receipt = (payload, status = 200) =>
  Response.json(payload, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });

const legalResidence = official('Residencia habitual en IRPF · artículo 28', 'https://www.boe.es/buscar/act.php?id=BOE-A-2009-20375#a28');
const legalDomicile = official('Domicilio fiscal en Sociedades · artículo 8', 'https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328#a8');
const commonManuals = {
  IRPF: [
    official('AEAT · Deducciones generales 2025', irpfCoverage.sources.nationalGuide),
    official('AEAT · Deducciones autonómicas 2025', irpfCoverage.sources.regionalIndex),
    legalResidence,
  ],
  IS: [
    official('AEAT · Manual de Sociedades 2025', isCatalogueMetadata.manual2025Url),
    official('AEAT · Ediciones del manual de Sociedades', isCatalogueMetadata.annualIndexUrl),
    legalDomicile,
  ],
};

const officialIndexes = {
  IRPF: official('AEAT · Manuales de Renta por ejercicio', aeat + '/manuales-practicos.html'),
  IS: official('AEAT · Manuales de Sociedades por ejercicio', isCatalogueMetadata.annualIndexUrl),
};
const updates = {
  IRPF: official('AEAT · Novedades IRPF 2026', aeat + '/irpf/novedades-impuesto/novedades-normativa-2026.html'),
  IS: official('AEAT · Novedades Sociedades 2026', isCatalogueMetadata.updates2026Url),
};
const regionalSlugs = new Map(irpfCatalogue.filter(row => row.scope === 'autonomica').map(row =>
  [row.region, new URL(row.url).pathname.split('/').find(segment => segment.startsWith('comunidad-autonoma-'))]));

function foralCoverage(profile, year) {
  const { tax, region, province } = profile;
  const list = tax === 'IRPF'
    ? irpfForalSources.map(row => year === publishedYear ? row : ({
      ...row, title: row.title.split(' · ')[0] + ' · Portal oficial', url: new URL(row.url).origin,
    }))
    : Object.entries(isForalSources).map(([provinceCode, item]) => ({ ...item, province: provinceCode }));
  const manuals = list
    .filter(row => row.region === region && (!province || row.province === province))
    .map(row => official(row.title, row.url));
  return {
    status: 'reference',
    description: 'La residencia o el domicilio orientan la consulta. Confirma la Hacienda foral competente y abre su normativa para el ejercicio.',
    manuals,
  };
}

function sanitizedItem(row, profile) {
  const { id, title, scope, category, summary, url, type, legalUrl } = row;
  const territorial = scope === 'autonomica' || Boolean(row.region);
  const conditions = territorial
    ? [profile.tax === 'IRPF'
      ? 'Confirma la residencia fiscal y los requisitos de la deducción durante el ejercicio.'
      : 'Comprueba las actividades, inversiones y operaciones que deben realizarse en el territorio.']
    : [];
  return {
    id, title, scope, category, summary, url, type, legalUrl, conditions,
    status: row.status || (profile.classification === 'confirmed' && (!territorial || row.region === profile.region) ? 'potential' : 'review'),
  };
}

function filterCatalog(rows, profile, year) {
  const ids = new Set();
  return rows.filter(row => {
    if (row.exercise !== year || row.tax !== profile.tax || ids.has(row.id)) return false;
    if ((row.scope === 'autonomica' || row.region) && (!profile.region || row.region !== profile.region)) return false;
    ids.add(row.id);
    return true;
  }).map(row => sanitizedItem(row, profile));
}

function territorialReference(profile, snapshot) {
  if (!profile.region) return null;
  const rows = snapshot.filter(row => row.scope === 'autonomica' && row.region === profile.region);
  if (rows.length === 0) return null;
  return {
    year: publishedYear,
    items: filterCatalog(rows, profile, publishedYear).map(item => ({ ...item, status: 'review' })),
  };
}

async function buildYear(profile, year, discover) {
  const { tax, foreign, isForal, region } = profile;
  if (!tax || foreign) return {
    items: [],
    coverage: { status: 'reference', description: 'Confirma primero el impuesto y la normativa territorial aplicables al perfil.', manuals: [] },
    published: false,
  };
  if (isForal) return { items: [], coverage: foralCoverage(profile, year), published: false };
  const snapshot = tax === 'IRPF' ? irpfCatalogue : isCatalogue;
  const law = tax === 'IRPF' ? regionalIRPFLaw(region) : null;
  const legalLinks = law ? [official('BOE · Normativa autonómica de ' + profile.regionName, law)] : [];
  if (year === publishedYear) {
    const territorial = tax === 'IRPF'
      ? 'Incluye las deducciones estatales seleccionadas y el catálogo autonómico de las 15 comunidades de régimen común.'
      : 'Incluye deducciones y bonificaciones estatales y una selección de incentivos territoriales del manual de Sociedades.';
    return { items: filterCatalog(snapshot, profile, year), published: true,
      coverage: { status: 'verified', description: territorial, reviewedAt: '2026-12-10', manuals: [...legalLinks, ...commonManuals[tax]] } };
  }
  const current = year === 2026 ? tax === 'IRPF' ? irpfCatalogueUpdates : isCatalogueUpdates : [];
  const annual = await discover({ tax, year, region, regionalSlug: tax === 'IRPF' ? regionalSlugs.get(region) : null })
    .catch(() => ({ items: [], manuals: [], publication: 'unavailable' }));
  const withItems = annual.items.some(item => item.exercise === year && item.tax === tax);
  const publication = annual.publication ?? (withItems ? 'published' : 'pending');
  const available = publication === 'published';
  const manuals = [...annual.manuals, ...legalLinks, officialIndexes[tax], ...(year === 2026 ? [updates[tax]] : [])];
  const officialTerritorialItems = annual.items.some(item =>
    item.exercise === year && item.tax === tax && item.scope === 'autonomica' && item.region === region);
  const territorialMeasures = officialTerritorialItems ? [] : verifiedRegionalMeasures(profile, year);
  const description = available
    ? withItems
      ? 'Selección del manual oficial del ejercicio. Consulta la guía para comprobar los requisitos y el resto de medidas.'
      : 'El manual oficial del ejercicio ya está disponible. Puedes abrirlo desde aquí y consultar las novedades contrastadas mientras se incorporan las fichas.'
    : publication === 'unavailable'
      ? 'El índice oficial de la AEAT no está accesible en este momento. Se mantienen las novedades ya contrastadas.'
      : 'La AEAT todavía no lista el manual de este ejercicio. De momento puedes consultar las novedades contrastadas.';
  return {
    items: filterCatalog([...current, ...territorialMeasures, ...annual.items], profile, year), published: available,
    coverage: {
      status: available ? 'reference' : publication === 'unavailable' ? 'unavailable' : 'pending',
      publication,
      description,
      manuals: manuals.filter((entry, index) => manuals.findIndex(candidate => candidate.url === entry.url) === index),
      territorialReference: officialTerritorialItems ? null : territorialReference(profile, snapshot),
    },
  };
}

export async function getFiscalDetector({ svc, company, year, today, discover = readPublishedAnnualGuide }) {
  const currentYear = Number(today.slice(0, 4));
  const selected = year === undefined || year === null ? null : year;
  if (selected !== null && (!Number.isInteger(selected) || selected < publishedYear || selected > currentYear)) {
    return receipt({ ok: false, error: 'Ejercicio fuera del intervalo disponible.' }, 400);
  }
  const companyId = company.id;
  const [profiles, models] = await Promise.all([
    svc.entities.FiscalProfile.filter({ company_id: companyId, active: true }, '-effectiveFrom', 30),
    svc.entities.TaxModel.filter({ companyId, codigo: { $in: ['100','130','131','200','202','220','222'] } }, 'codigo', 100),
  ]);
  const years = Array.from({ length: Math.max(1, currentYear - publishedYear + 1) }, (_, index) => currentYear - index);
  let yearToShow = selected ?? Math.max(publishedYear, currentYear - 1);
  const resolveProfile = target => deriveDetectorProfile({ company, profiles, models, today, year: target });
  let derived = resolveProfile(yearToShow);
  let result = await buildYear(derived, yearToShow, discover);
  if (selected === null && yearToShow > publishedYear && !result.published) {
    for (const previous of [publishedYear + 1, publishedYear].filter(candidate => candidate < yearToShow)) {
      yearToShow = previous;
      derived = resolveProfile(previous);
      result = await buildYear(derived, yearToShow, discover);
      if (result.published) break;
    }
  }
  if (selected === null && yearToShow < currentYear) {
    const currentProfile = resolveProfile(currentYear);
    if (currentProfile.tax) {
      const currentResult = await buildYear(currentProfile, currentYear, discover);
      if (currentResult.published || !derived.tax || derived.historicalLegalFormReference) {
        yearToShow = currentYear;
        derived = currentProfile;
        result = currentResult;
      }
    }
  }
  const { tax, regionName, territoryStatus, classification, warnings } = derived;
  return receipt({ ok: true, companyId, year: yearToShow, years, profile: { tax, regionName, territoryStatus, classification, warnings },
    items: result.items, coverage: result.coverage,
    watchAnnual: (selected === null || selected > publishedYear) && Boolean(tax && !derived.isForal && !derived.foreign),
  });
}
