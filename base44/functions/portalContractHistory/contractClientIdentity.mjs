const DNI = /^\d{8}[A-Z]$/u;
const NIE = /^[XYZ]\d{7}[A-Z]$/u;
const FISCAL_NIF = /^[KLM][A-Z0-9]{7}[A-Z]$/u;
const COMPANY_NIF = /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/u;
const DNI_CONTROL = 'TRWAGMYFPDXBNJZSQVHLCKE';
const COMPANY_CONTROL = 'JABCDEFGHI';
const SEPARATORS = String.raw`[\s.．  ‐‑‒–—−－-]*`;
const DOCUMENT_LABEL = new RegExp(String.raw`^(?:D${SEPARATORS}N${SEPARATORS}I|N${SEPARATORS}I${SEPARATORS}[FE]|C${SEPARATORS}I${SEPARATORS}F)${SEPARATORS}[:=]${SEPARATORS}`, 'u');

export function compactContractTaxId(value) {
  if (typeof value !== 'string' || value.length > 80) return '';
  const compact = value.normalize('NFKC').trim().toUpperCase().replace(DOCUMENT_LABEL, '')
    .replace(/[\s.  ‐‑‒–—−-]/gu, '');
  return compact.startsWith('ES') && compact.length === 11 ? compact.slice(2) : compact;
}

function parseCanonical(id) {
  if (DNI.test(id) || NIE.test(id)) {
    const digits = id.slice(0, -1).replace(/^[XYZ]/u, prefix => String('XYZ'.indexOf(prefix)));
    return DNI_CONTROL[Number(digits) % 23] === id.at(-1) ? 'individual' : '';
  }
  // The K/L/M formats permit alphanumeric characters; handle the published structure.
  if (FISCAL_NIF.test(id)) return 'individual';
  if (!COMPANY_NIF.test(id)) return '';
  const sum = Array.from(id.slice(1, 8)).reduce((acc, digit, index) => {
    const value = Number(digit) * (index % 2 === 0 ? 2 : 1);
    return acc + (value > 9 ? value - 9 : value);
  }, 0);
  const control = (10 - sum % 10) % 10;
  const actual = id.at(-1);
  if (/^[ABEH]/u.test(id)) return actual === String(control) ? 'company' : '';
  if (/^[PQS]/u.test(id)) return actual === COMPANY_CONTROL[control] ? 'company' : '';
  return actual === String(control) || actual === COMPANY_CONTROL[control] ? 'company' : '';
}

export function normalizeContractTaxId(value) {
  const id = compactContractTaxId(value);
  return parseCanonical(id) ? id : '';
}

export function contractTaxIdKind(value) {
  return parseCanonical(compactContractTaxId(value));
}

function searchCharacter(character) {
  const lower = character.toLowerCase();
  const full = value => String.fromCharCode(value.charCodeAt(0) + 0xfee0);
  return lower === character ? `[${character}${full(character)}]` : `[${character}${lower}${full(character)}${full(lower)}]`;
}

export function exactTaxIdPattern(value) {
  const id = normalizeContractTaxId(value);
  if (!id) return '';
  const terms = valueToPattern => [...valueToPattern].map(searchCharacter).join(SEPARATORS);
  const label = ['DNI', 'NIF', 'NIE', 'CIF'].map(terms).join('|');
  return `^${SEPARATORS}(?:(?:${label})${SEPARATORS}[:=：＝]${SEPARATORS})?(?:${terms('ES')}${SEPARATORS})?${terms(id)}${SEPARATORS}$`;
}
