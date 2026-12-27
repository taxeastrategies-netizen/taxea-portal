import { jsPDF } from 'jspdf';

const LOGO_URL = 'https://media.base44.com/images/public/6a00fec50cc522a74ddde4b2/3ded74681_ChatGPTImage7may202610_56_53pm.png';
const TITLE = 'Guía de gastos deducibles';
const DISCLAIMER = 'Guía orientativa. Cada gasto requiere justificación, vinculación con la actividad y comprobación del impuesto y ejercicio aplicables.';

const colors = {
  ink: '#292225',
  muted: '#605459',
  accent: '#881E2D',
  pale: '#F8F1F2',
  line: '#E8DDE0',
  neutral: '#FBF9F9',
  white: '#FFFFFF',
};

const statuses = {
  ordinary: { label: 'Habitual', meaning: 'Si se acredita el uso profesional', tint: '#F0F2EF', ink: '#354A3D' },
  conditional: { label: 'Condición', meaning: 'Comprueba los requisitos', tint: '#F8EFE2', ink: '#704812' },
  review: { label: 'Revisar', meaning: 'Valora el tratamiento antes de registrarlo', tint: '#F6E5E8', ink: '#881E2D' },
};

function printable(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).normalize('NFC')
    .replace(/[\u202F\u2007]/g, ' ')
    .replace(/[–—‑−]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\xFF\u20AC]/g, '')
    .trim();
}

function dateLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium', timeZone: 'Atlantic/Canary',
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

function statusKey(value) {
  if (value === 'ordinary' || value === 'habitual') return 'ordinary';
  if (value === 'conditional' || value === 'condicional') return 'conditional';
  return 'review';
}

function groupedEntries(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const category = printable(entry?.category) || 'Otros gastos';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(entry);
  }
  let number = 0;
  return [...groups].flatMap(([category, items]) => items.map(item => ({
    ...item, category, number: String(++number).padStart(2, '0'), signal: statusKey(item?.status),
  })));
}

function splitColumns(rows, capacity, headingHeight) {
  const columns = [];
  let column = [];
  let y = 0;
  let previousCategory = '';
  for (const row of rows) {
    const beginsGroup = previousCategory !== row.category;
    if (column.length && y + row.height + (beginsGroup ? headingHeight : 0) > capacity) {
      columns.push(column);
      column = [];
      y = 0;
      previousCategory = '';
    }
    const showHeading = previousCategory !== row.category;
    column.push({ row, showHeading });
    y += row.height + (showHeading ? headingHeight : 0);
    previousCategory = row.category;
  }
  if (column.length) columns.push(column);
  return columns;
}

function balancedColumns(rows, capacity, headingHeight) {
  const initial = splitColumns(rows, capacity, headingHeight);
  if (!initial.length) return initial;
  const targetColumns = Math.min(rows.length, Math.ceil(initial.length / 3) * 3);
  let min = headingHeight + Math.max(...rows.map(row => row.height));
  let max = capacity;
  for (let attempt = 0; attempt < 10 && max - min > 0.1; attempt++) {
    const height = (min + max) / 2;
    if (splitColumns(rows, height, headingHeight).length > targetColumns) min = height;
    else max = height;
  }
  return splitColumns(rows, max, headingHeight);
}

export function buildExpenseGuidePdf({ company = {}, profile = {}, guide = {}, logo = null } = {}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title: TITLE, author: 'Taxea Strategies', creator: 'Taxea Portal' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;
  const width = pageWidth - margin * 2;
  const right = pageWidth - margin;
  const bottom = pageHeight - 23;
  const gap = 4;
  const columnWidth = (width - 2 * gap) / 3;
  const headingHeight = 5.3;
  const rowFont = 8.6;
  const titleWidth = columnWidth - 27;
  const leading = 3.1;

  const entries = Array.isArray(guide?.entries) ? guide.entries : [];
  const notes = Array.isArray(guide?.notes) ? guide.notes.map(printable).filter(Boolean) : [];
  const sourceIds = new Set();
  const sources = (Array.isArray(guide?.sources) ? guide.sources : []).filter(source => {
    if (!source?.id || sourceIds.has(source.id)) return false;
    sourceIds.add(source.id);
    return true;
  });
  const generated = dateLabel(guide?.generatedAt);
  const title = entries.length > 1 ? entries.length + ' gastos deducibles' : TITLE;
  const companyName = printable(company?.name);
  const sector = printable(guide?.sector);
  const selectedActivity = profile?.selectedActivity || profile?.activities?.[0];
  const activityCode = printable(selectedActivity?.code);
  const activityName = printable(selectedActivity?.name);
  const activity = [activityName || sector, activityCode && 'IAE ' + activityCode].filter(Boolean).join(' | ');

  const font = (size, weight) => {
    doc.setFont('helvetica', weight);
    doc.setFontSize(size);
  };

  const paint = (value, x, y, { size = 9, weight = 'normal', color = colors.ink, align } = {}) => {
    if (!value?.length) return;
    font(size, weight);
    doc.setTextColor(color);
    doc.text(value, x, y, align ? { align } : {});
  };

  const wrap = (value, maxWidth, size, weight = 'normal') => {
    const text = printable(value);
    if (!text) return [];
    font(size, weight);
    return doc.splitTextToSize(text, maxWidth);
  };

  const fit = (value, maxWidth, size, weight = 'normal', maxLines = 1) => {
    const lines = wrap(value, maxWidth, size, weight);
    if (lines.length <= maxLines) return lines;
    const visible = lines.slice(0, maxLines);
    let tail = visible[maxLines - 1];
    while (tail && doc.getTextWidth(tail + '...') > maxWidth) tail = tail.slice(0, -1);
    visible[maxLines - 1] = tail.trimEnd() + '...';
    return visible;
  };

  const rect = (x, y, w, h, color) => {
    doc.setFillColor(color);
    doc.rect(x, y, w, h, 'F');
  };

  const rule = (x, y, w) => {
    doc.setDrawColor(colors.line);
    doc.setLineWidth(0.23);
    doc.line(x, y, x + w, y);
  };

  const block = (lines, x, y, opts = {}, spacing = 4) => {
    for (const line of lines) {
      paint(line, x, y, opts);
      y += spacing;
    }
    return y;
  };

  const logoMark = () => {
    if (logo) {
      try {
        const image = doc.getImageProperties(logo);
        const w = 36;
        const h = Math.min(19, w * image.height / image.width);
        doc.addImage(logo, 'PNG', right - h * image.width / image.height, 9.5, h * image.width / image.height, h, 'taxea-brand');
        return;
      } catch {
        // Use the wordmark when the official image cannot be embedded.
      }
    }
    paint('TAXEA', right, 16, { size: 19, weight: 'bold', color: colors.accent, align: 'right' });
    paint('STRATEGIES', right, 21, { size: 8, weight: 'bold', align: 'right' });
  };

  const header = (pageTitle, section) => {
    rect(0, 0, pageWidth, 2, colors.accent);
    paint(section, margin, 11, { size: 8, weight: 'bold', color: colors.accent });
    paint(pageTitle, margin, 23, { size: 26, weight: 'bold' });
    logoMark();
    if (companyName) {
      paint(fit(companyName, width - 58, 12, 'bold')[0], margin, 31.7, { size: 12, weight: 'bold' });
    }
    if (activity) {
      paint(fit(activity, width - 58, 9.2)[0], margin, 37, { size: 9.2, color: colors.muted });
    }
    if (generated) paint('Generada el ' + generated, right, 37, { size: 8.3, align: 'right', color: colors.muted });
    rule(margin, 40.2, width);
  };

  const footer = total => {
    for (let page = 1; page <= total; page++) {
      doc.setPage(page);
      rule(margin, pageHeight - 17.5, width);
      paint(DISCLAIMER, margin, pageHeight - 12.5, { size: 8.2, color: colors.muted });
      paint('Taxea Strategies  |  Taxea Portal', margin, pageHeight - 7, { size: 8.4, weight: 'bold', color: colors.accent });
      paint(page + ' / ' + total, right, pageHeight - 7, { size: 8.4, weight: 'bold', align: 'right' });
    }
  };

  const tag = (signal, x, y, w, h = 3.9) => {
    const status = statuses[signal];
    rect(x, y, w, h, status.tint);
    paint(status.label, x + w / 2, y + h / 2 + 0.95, { size: 7.3, weight: 'bold', color: status.ink, align: 'center' });
  };

  const legend = () => {
    rect(margin, 43, width, 8, colors.neutral);
    Object.entries(statuses).forEach(([signal, status], index) => {
      const x = margin + 2.8 + index * width / 3;
      tag(signal, x, 45, 17.8);
      paint(status.meaning, x + 20, 47.75, { size: 8.1, color: colors.muted });
    });
  };

  const rows = groupedEntries(entries).map(row => {
    const lines = fit(row.title || 'Gasto', titleWidth, rowFont, 'normal', 3);
    return { ...row, lines, height: 5.25 + (lines.length - 1) * leading };
  });
  const gridTop = 55.8;
  const columns = balancedColumns(rows, bottom - gridTop, headingHeight);

  const categoryBar = (category, x, y) => {
    rect(x, y, columnWidth, 4.65, colors.accent);
    const label = fit(category, columnWidth - 4.8, 8.4, 'bold')[0];
    paint(label, x + 2.3, y + 3.25, { size: 8.4, weight: 'bold', color: colors.white });
  };

  const grid = () => {
    const bottoms = [];
    for (let index = 0; index < columns.length; index++) {
      const pageColumn = index % 3;
      if (pageColumn === 0) {
        if (index > 0) doc.addPage();
        header(title, index === 0 ? 'FISCALIDAD Y CONTABILIDAD  /  GUÍA DE ACTIVIDAD' : 'FISCALIDAD Y CONTABILIDAD  /  CONTINUACIÓN');
        legend();
      }
      const x = margin + pageColumn * (columnWidth + gap);
      let y = gridTop;
      for (const [position, { row, showHeading }] of columns[index].entries()) {
        if (showHeading) {
          categoryBar(row.category, x, y);
          y += headingHeight;
        }
        if (position % 2 === 0) rect(x, y - 0.02, columnWidth, row.height, colors.neutral);
        paint(row.number, x + 2.2, y + 3.4, { size: 7.8, weight: 'bold', color: colors.accent });
        block(row.lines, x + 8.8, y + 3.4, { size: rowFont }, leading);
        tag(row.signal, x + columnWidth - 17.5, y + 0.65, 16.9);
        rule(x, y + row.height - 0.25, columnWidth);
        y += row.height;
      }
      bottoms.push(y);
    }
    return Math.max(gridTop, ...bottoms.slice(Math.floor((columns.length - 1) / 3) * 3));
  };

  const sectionTitle = (label, x, y, w) => {
    rect(x, y, w, 6, colors.pale);
    rect(x, y, 0.85, 6, colors.accent);
    paint(label, x + 2.8, y + 4.1, { size: 10, weight: 'bold', color: colors.accent });
    return y + 10;
  };

  const criteriaBlocks = notes.map(note => ({ text: note }));
  if (!criteriaBlocks.length) {
    criteriaBlocks.push({ text: 'Documenta la relación con la actividad y registra el gasto en el periodo que corresponda. Conserva la factura y los justificantes que acrediten su finalidad profesional.' });
  }
  const sourcesBlocks = sources.map(source => ({
    label: printable(source.label) || 'Documento oficial', url: publicSourceUrl(source.url),
  }));
  const itemsToReview = rows.filter(row => row.signal === 'review').slice(0, 4);
  const priorityBlocks = itemsToReview.map(row => ({
    label: row.number + '  ' + printable(row.title),
    text: printable(row.requirements) || printable(row.summary),
  }));

  const textWidth = (width - 8) / 2;
  const criteriaSection = { title: 'Comprueba cada partida', blocks: criteriaBlocks };
  const documentationSection = { title: 'Justificantes y casos específicos', blocks: [
    { text: 'Abre la ficha de cada gasto en Taxea Portal para consultar sus requisitos, documentación y fuentes.' },
    { text: 'Si el uso es mixto, identifica la parte profesional. En el caso de bienes duraderos, comprueba cuándo corresponde amortizar.' },
  ] };
  const prioritySection = { title: 'Puntos de revisión prioritaria', blocks: priorityBlocks };
  const sourcesSection = { title: 'Fuentes oficiales', blocks: sourcesBlocks };
  const reviewSection = { title: 'Por qué hace falta revisar la actividad', blocks: [
    { text: printable(guide?.reason) || 'La guía todavía no contiene gastos para mostrar.' },
    ...notes.map(text => ({ text })),
  ] };

  const panelRows = groups => groups.filter(group => group.blocks.length).flatMap(group => [
    { section: group.title, height: 10 },
    ...group.blocks.flatMap(item => {
      const label = wrap(item.label, textWidth, 9.3, 'bold');
      const body = wrap(item.text, textWidth, 9.1);
      const paragraphs = [
        ...label.map(line => ({ line, size: 9.3, weight: 'bold', url: item.url, height: 4.05 })),
        ...body.map(line => ({ line, size: 9.1, height: 4.15 })),
      ];
      if (paragraphs.length) paragraphs[paragraphs.length - 1].height += item.url ? 0.55 : 2.2;
      return paragraphs;
    }),
    { height: 3 },
  ]);
  const panelHeight = columns => Math.max(...columns.map(col => col.reduce((sum, item) => sum + item.height, 0)));
  const layouts = rows.length ? [
    [[criteriaSection, documentationSection], [prioritySection, sourcesSection]],
    [[criteriaSection, documentationSection, sourcesSection], [prioritySection]],
    [[criteriaSection, sourcesSection], [prioritySection, documentationSection]],
  ] : [[[reviewSection], [sourcesSection]]];
  let panelColumns = layouts.map(layout => layout.map(panelRows))
    .sort((left, right) => panelHeight(left) - panelHeight(right))[0];

  const notesPage = () => {
    header(rows.length ? 'Cómo aplicar la guía' : TITLE, 'FISCALIDAD Y CONTABILIDAD  /  CRITERIOS Y FUENTES');
    if (!rows.length) return 50;
    Object.entries(statuses).forEach(([signal, status], index) => {
      const w = width / 3 - 3;
      const x = margin + index * width / 3;
      rect(x, 45, w, 16, status.tint);
      const count = rows.filter(item => item.signal === signal).length;
      paint(String(count), x + 3.2, 55.8, { size: 19, weight: 'bold', color: status.ink });
      paint(status.label, x + 17, 51.2, { size: 9.2, weight: 'bold', color: status.ink });
      paint(status.meaning, x + 17, 56.9, { size: 8.1, color: status.ink });
    });
    return 68;
  };

  const gridBottom = rows.length ? grid() : 0;
  let panelY = gridBottom + 6;
  if (!rows.length || panelY + panelHeight(panelColumns) > bottom) {
    if (rows.length) doc.addPage();
    panelY = notesPage();
  }

  while (panelColumns.some(col => col.length)) {
    panelColumns = panelColumns.map((col, index) => {
      const x = margin + index * (textWidth + 8);
      let y = panelY;
      let used = 0;
      for (const [position, item] of col.entries()) {
        const nextLineHeight = item.section ? col[position + 1]?.height || 0 : 0;
        if (y + item.height + nextLineHeight > bottom) break;
        if (item.section) sectionTitle(item.section, x, y, textWidth);
        if (item.line) {
          paint(item.line, x, y + 2.5, { size: item.size, weight: item.weight, color: item.url ? colors.accent : colors.ink });
          if (item.url) doc.link(x, y - 0.4, doc.getTextWidth(item.line), 3.8, { url: item.url });
        }
        y += item.height;
        used++;
      }
      return col.slice(used);
    });
    if (panelColumns.some(col => col.length)) {
      doc.addPage();
      panelY = notesPage();
    }
  }

  footer(doc.getNumberOfPages());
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
