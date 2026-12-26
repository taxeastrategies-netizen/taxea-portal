import { jsPDF } from 'jspdf';

const LOGO_URL = 'https://media.base44.com/images/public/6a00fec50cc522a74ddde4b2/3ded74681_ChatGPTImage7may202610_56_53pm.png';
const TITLE = 'Guía de gastos deducibles';
const DISCLAIMER = 'Guía orientativa. Cada gasto requiere justificación, vinculación con la actividad y comprobación de las reglas del impuesto y ejercicio aplicables.';

const colors = {
  ink: '#211B28',
  body: '#3E3845',
  muted: '#645D6B',
  accent: '#9B1C1C',
  panel: '#F6F4F7',
  line: '#E8E3EA',
};

const statuses = {
  ordinary: 'Habitual',
  conditional: 'Sujeto a requisitos',
  review: 'Revisión recomendada',
  habitual: 'Habitual',
  posible: 'Posible',
  condicional: 'Sujeto a requisitos',
  condicionado: 'Sujeto a requisitos',
  revisable: 'Revisión recomendada',
  revisar: 'Revisión recomendada',
  requiere_revision: 'Revisión recomendada',
  pendiente_revision: 'Revisión recomendada',
  no_deducible: 'No deducible con carácter general',
};

function printable(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).normalize('NFC')
    .replace(/[\u202F\u2007]/g, ' ')
    .replace(/•/g, '-')
    .replace(/[–—‑−]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\xFF\u20AC]/g, '')
    .trim();
}

function asParagraph(value) {
  return Array.isArray(value) ? value.map(printable).filter(Boolean).join('\n') : printable(value);
}

function dateLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'long', timeZone: 'Atlantic/Canary',
  }).format(date);
}

function publicSourceUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function fitText(doc, value, width, size, weight = 'normal') {
  const text = printable(value);
  if (!text) return [];
  doc.setFont('helvetica', weight);
  doc.setFontSize(size);
  return doc.splitTextToSize(text, width);
}

function guideSections(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const label = printable(entry?.category) || 'Otros gastos';
    const group = groups.get(label) || [];
    group.push(entry || {});
    groups.set(label, group);
  }
  return groups;
}

export function buildExpenseGuidePdf({ company = {}, profile = {}, guide = {}, logo = null } = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title: TITLE, author: 'Taxea Strategies', creator: 'Taxea Portal' });
  const margin = 17;
  const width = doc.internal.pageSize.getWidth() - 2 * margin;
  const bottom = doc.internal.pageSize.getHeight() - 20;
  let y = margin;

  const ink = (text, x, baseline, { size = 10, weight = 'normal', color = colors.body, align } = {}) => {
    doc.setFont('helvetica', weight);
    doc.setFontSize(size);
    doc.setTextColor(color);
    doc.text(text, x, baseline, align ? { align } : {});
  };

  const rule = at => {
    doc.setDrawColor(colors.line);
    doc.setLineWidth(0.25);
    doc.line(margin, at, margin + width, at);
  };

  const wordmark = () => ink('TAXEA STRATEGIES', margin + width, 15, {
    size: 10, weight: 'bold', color: colors.accent, align: 'right',
  });

  const pageHeader = first => {
    doc.setFillColor(colors.accent);
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 2.2, 'F');
    if (first && logo) {
      try {
        const info = doc.getImageProperties(logo);
        const logoWidth = 34;
        const logoHeight = logoWidth * info.height / info.width;
        doc.addImage(logo, 'PNG', margin + width - logoWidth, 8, logoWidth, logoHeight, 'taxea-brand');
      } catch {
        wordmark();
      }
    } else {
      wordmark();
    }
    ink(first ? 'FISCALIDAD Y CONTABILIDAD' : TITLE, margin, 15, { size: 9, weight: 'bold', color: colors.muted });
    if (!first) rule(20);
    y = first ? 35 : 28;
  };

  const needRoom = height => {
    if (y + height > bottom) {
      doc.addPage();
      pageHeader(false);
    }
  };

  const paragraph = (value, { x = margin, maxWidth = width, size = 10, leading = 4.7,
    weight = 'normal', color = colors.body, url = null } = {}) => {
    const lines = fitText(doc, value, maxWidth, size, weight);
    for (const line of lines) {
      needRoom(leading);
      ink(line, x, y, { size, weight, color });
      if (url) doc.link(x, y - leading + 1, doc.getTextWidth(line), leading, { url });
      y += leading;
    }
    return lines.length;
  };

  const subheading = label => {
    const lines = fitText(doc, label, width - 8, 11, 'bold').length;
    needRoom(15 + lines * 4.8);
    doc.setFillColor(colors.panel);
    doc.roundedRect(margin, y - 4.4, width, 3.2 + lines * 4.8, 1.4, 1.4, 'F');
    doc.setFillColor(colors.accent);
    doc.rect(margin, y - 4.4, 0.8, 3.2 + lines * 4.8, 'F');
    y += 0.5;
    paragraph(label, { x: margin + 4, maxWidth: width - 8, size: 11, leading: 4.8, weight: 'bold', color: colors.ink });
    y += 5.2;
  };

  const detail = (label, text) => {
    if (!text) return;
    needRoom(9);
    paragraph(label, { size: 8.6, leading: 4, weight: 'bold', color: colors.muted });
    paragraph(text, { size: 9.4, leading: 4.5 });
    y += 1.7;
  };

  const detailHeight = value => {
    const lines = fitText(doc, value, width, 9.4).length;
    return lines > 0 ? 5.7 + lines * 4.5 : 0;
  };

  const entries = Array.isArray(guide?.entries) ? guide.entries : [];
  const sources = Array.isArray(guide?.sources) ? guide.sources : [];
  const sourceNumbers = new Map();
  const sourceList = [];
  for (const source of sources) {
    if (!source?.id || sourceNumbers.has(String(source.id))) continue;
    const number = sourceList.length + 1;
    sourceNumbers.set(String(source.id), number);
    sourceList.push({ ...source, number });
  }

  pageHeader(true);
  paragraph(TITLE, { size: 26, leading: 10, weight: 'bold', color: colors.ink });
  const companyName = printable(company?.name);
  const sector = printable(guide?.sector);
  if (companyName) paragraph(companyName, { size: 12, leading: 5.5, weight: 'bold', color: colors.ink });
  if (sector) paragraph(sector, { size: 10.5, leading: 5, color: colors.muted });
  const scopedActivities = profile?.selectedActivity ? [profile.selectedActivity] : profile?.activities;
  const activities = Array.isArray(scopedActivities) ? scopedActivities.map(activity => {
    const code = printable(activity?.code);
    return [printable(activity?.name), code && 'IAE ' + code].filter(Boolean).join(' - ');
  }).filter(Boolean) : [];
  if (activities.length) paragraph((activities.length === 1 ? 'Actividad: ' : 'Actividades: ') + activities.join(' / '),
    { size: 9.4, leading: 4.5 });
  const generated = dateLabel(guide?.generatedAt);
  if (generated) paragraph('Generada el ' + generated, { size: 9, leading: 4.5, color: colors.muted });
  if (entries.length) paragraph(entries.length + (entries.length === 1 ? ' gasto incluido' : ' gastos incluidos'),
    { size: 9, leading: 4.5, color: colors.muted });
  y += 5;
  paragraph(DISCLAIMER, { size: 9.4, leading: 4.5 });
  y += 7;

  const notes = Array.isArray(guide?.notes) ? guide.notes.map(printable).filter(Boolean) : [];
  if (notes.length) {
    subheading('Criterios de la guía');
    for (const note of notes) {
      paragraph(note, { size: 9.5, leading: 4.6 });
      y += 2;
    }
    y += 4;
  }
  if (!entries.length) paragraph(printable(guide?.reason) || 'La guía todavía no contiene gastos para mostrar.');
  let number = 0;
  for (const [category, rows] of guideSections(entries)) {
    needRoom(82);
    subheading(category);
    for (const entry of rows) {
      number += 1;
      const title = String(number).padStart(2, '0') + '  ' + (printable(entry.title) || 'Gasto');
      const summary = asParagraph(entry.summary);
      const requirements = asParagraph(entry.requirements);
      const evidence = asParagraph(entry.evidence);
      const status = statuses[entry.status] || '';
      const refs = Array.isArray(entry.sourceIds)
        ? [...new Set(entry.sourceIds.map(id => sourceNumbers.get(String(id))).filter(Boolean))] : [];
      const height = 8 + fitText(doc, title, width, 11.5, 'bold').length * 5 + (status ? 4.3 : 0) +
        fitText(doc, summary, width, 9.7).length * 4.6 +
        detailHeight(requirements) + detailHeight(evidence) + (refs.length ? 4 : 0);
      needRoom(height < 68 ? height : 22);
      paragraph(title, { size: 11.5, leading: 5, weight: 'bold', color: colors.ink });
      if (status) paragraph(status, { size: 8.8, leading: 4.3, weight: 'bold', color: colors.accent });
      paragraph(summary, { size: 9.7, leading: 4.6 });
      if (summary) y += 1.7;
      detail('Requisitos', requirements);
      detail('Justificación', evidence);
      if (refs.length) paragraph('Fuentes ' + refs.map(ref => '[' + ref + ']').join(' '),
        { size: 8.6, leading: 4, color: colors.muted });
      if (y + 3 < bottom) rule(y);
      y += 5.5;
    }
    y += 3;
  }

  if (sourceList.length) {
    subheading('Fuentes oficiales');
    for (const source of sourceList) {
      needRoom(11);
      const endpoint = publicSourceUrl(source.url);
      const label = printable(source.label) || 'Documento oficial';
      paragraph('[' + source.number + '] ' + label, { size: 9.4, leading: 4.4, weight: 'bold',
        color: endpoint ? colors.accent : colors.ink, url: endpoint });
      if (endpoint) {
        paragraph(new URL(endpoint).hostname, { size: 8.7, leading: 4.2, color: colors.muted, url: endpoint });
      }
      y += 2.4;
    }
  }
  const total = doc.getNumberOfPages();
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    rule(bottom + 5);
    ink('Taxea Strategies | Taxea Portal', margin, bottom + 10, { size: 8.5, color: colors.muted });
    ink(page + ' / ' + total, margin + width, bottom + 10, { size: 8.5, color: colors.muted, align: 'right' });
  }
  return doc;
}

export async function downloadExpenseGuidePdf({ company, profile, guide } = {}) {
  let logo = null;
  try {
    const response = await fetch(LOGO_URL, {
      signal: AbortSignal.timeout(2500), credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (response.ok && response.headers.get('content-type')?.startsWith('image/png')) {
      logo = new Uint8Array(await response.arrayBuffer());
    }
  } catch {
    // The vector wordmark is included when the public brand asset is unavailable.
  }
  const doc = buildExpenseGuidePdf({ company, profile, guide, logo });
  const companyName = printable(company?.name)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  doc.save(companyName ? 'Guia-gastos-deducibles-' + companyName + '.pdf' : 'Guia-gastos-deducibles-Taxea.pdf');
}
