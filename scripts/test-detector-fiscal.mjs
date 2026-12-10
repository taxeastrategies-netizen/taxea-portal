import assert from 'node:assert/strict';
import { getFiscalDetector } from '../base44/functions/fiscalOperations/detectorFiscal/detectorFiscal.mjs';
import { inferAddress, deriveDetectorProfile } from '../base44/functions/fiscalOperations/detectorFiscal/profile.mjs';
import { MUNICIPALITIES } from '../base44/shared/fiscalDetector/municipalities.mjs';
import { irpfCatalogue } from '../base44/functions/fiscalOperations/detectorFiscal/irpfCatalogue.mjs';
import { isCatalogue } from '../base44/functions/fiscalOperations/detectorFiscal/isCatalogue.mjs';
import { handleClientDossier } from '../base44/functions/fiscalOperations/clientDossier.mjs';
import { exactProvisionEvidence, supplementalStatutes } from '../base44/functions/asistenteFiscal/answerPolicy.mjs';

assert.deepEqual(supplementalStatutes('IRPF, referencia BOE-A-2006-20764, bloque oficial da-4'), [
  { url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764#da-4' },
]);
assert.deepEqual(supplementalStatutes('IRPF, disposición adicional 4 de la Ley 35/2006'), [
  { url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764' },
]);
const provisionSource = { tipo: 'normativa', extracto: 'Es necesario conservar la documentación justificativa de la medida.',
  url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764#da-4' };
const provisionQuestion = 'IRPF, referencia BOE-A-2006-20764, bloque oficial da-4';
assert.equal(exactProvisionEvidence(provisionQuestion, [provisionSource]), provisionSource);
assert.equal(exactProvisionEvidence(provisionQuestion, [{ ...provisionSource, url: provisionSource.url.replace('#da-4', '#da-5') }]), null);
assert.equal(exactProvisionEvidence(provisionQuestion, [{ ...provisionSource, url: provisionSource.url.replace('2006-20764', '2014-12328') }]), null);
assert.equal(exactProvisionEvidence('Consulta general sin bloque', [provisionSource]), null);

const today = '2026-12-10';
const owner = { id: 'qa-owner', email: 'owner@example.invalid', role: 'user' };
const admin = { id: 'qa-admin', email: 'admin@example.invalid', role: 'admin' };
const outsider = { id: 'qa-other', email: 'other@example.invalid', role: 'user', data: { company_id: 'qa-company' } };
const company = { id: 'qa-company', direccion_fiscal: 'Calle del Ejemplo, 38002 Santa Cruz de Tenerife', owner_email: owner.email, regimen_fiscal: 'autonomo' };
const fixture = { company_id: company.id, active: true, profileStatus: 'validado_asesor', entityType: 'autonomo',
  subjectToIRPF: true, mainTerritory: 'canarias', effectiveFrom: '2024-01-01' };
const emptyAnnual = async () => ({ items: [], manuals: [], publication: 'pending' });
let calls = [];

function service({ account = owner, companyData = company, profiles = [fixture], models = [] } = {}) {
  return { entities: {
    User: { get: async id => { assert.equal(id, account.id); return account; } },
    Company: { get: async id => { assert.equal(id, companyData.id); return companyData; } },
    FiscalProfile: { filter: async query => { calls.push('profiles'); assert.equal(query.company_id, companyData.id); return profiles; } },
    TaxModel: { filter: async query => { calls.push('models'); assert.equal(query.companyId, companyData.id); return models; } },
  } };
}
async function detector({ companyData = company, year, profiles, models, discover = emptyAnnual, date = today } = {}) {
  const res = await getFiscalDetector({ svc: service({ companyData, profiles, models }), company: companyData, year, today: date, discover });
  assert.match(res.headers.get('Cache-Control'), /no-store/);
  return { status: res.status, data: await res.json() };
}

for (const [postal, region] of [['01001','16'], ['07002','04'], ['28001','13'], ['30007','14'], ['31001','15'],
  ['35001','05'], ['38002','05'], ['41001','01'], ['51001','18'], ['52001','19']]) {
  assert.equal(inferAddress('Datos ficticios, ' + postal).region, region);
}
assert.equal(inferAddress('Calle Madrid, 38002 Santa Cruz de Tenerife').region, '05');
assert.equal(inferAddress('Calle de prueba, Pamplona').region, '15');
assert.equal(inferAddress('28001 Las Palmas, Las Palmas').conflict, true);
assert.equal(inferAddress('Calle Madrid 12').region, null);
assert.equal(inferAddress('48001 Bilbao, San Sebastián').conflict, true);
assert.equal(Object.values(MUNICIPALITIES).flat().length, 8132);
for (const [address, region] of [
  ['Avenida de la Feria 18 Adeje Tenerife', '05'],
  ['C/ Mayor, CP: 35500 Arrecife España', '05'],
  ['Calle Inventada, San Cristóbal de La Laguna', '05'],
  ['Calle inventada, Alcalá de Henares', '13'],
  ['Calle inventada, Palma del Río Córdoba', '01'],
  ['Carretera de prueba 12 Cornellà de Llobregat Barcelona España', '09'],
  ['Camino de prueba 4 Camariñas', '12'],
  ['Plaza del Ejemplo 8 Alcúdia', '04'],
  ['Localidad de Durango, Vizcaya', '16'],
]) assert.equal(inferAddress(address).region, region, address);
assert.equal(inferAddress('Calle Barcelona').region, null);
assert.equal(inferAddress('Calle de prueba, Toledo 28001').conflict, true);
assert.deepEqual(inferAddress('Calle de prueba, Castejón'), { region: null, province: null, conflict: true });

const irpf = await detector();
assert.equal(irpf.data.year, 2025);
assert.equal(irpf.data.profile.tax, 'IRPF');
assert.equal(irpf.data.profile.regionName, 'Canarias');
assert.equal(irpf.data.items.filter(item => item.scope === 'autonomica').length, 27);
assert.ok(irpf.data.items.every(item => !('region' in item)));
assert.doesNotMatch(JSON.stringify(irpf.data), /Calle del Ejemplo|owner@example.invalid/);
assert.ok(irpf.data.items.some(item => item.status === 'potential'));

for (const [postal, expected] of [['41001',17], ['30002',28], ['28002',23], ['07002',24]]) {
  const companyData = { ...company, direccion_fiscal: `Calle ficticia 1, ${postal}` };
  const result = await detector({ companyData, profiles: [{ ...fixture, mainTerritory: 'peninsula_baleares' }] });
  assert.equal(result.data.items.filter(row => row.scope === 'autonomica').length, expected);
}
assert.equal(irpfCatalogue.filter(row => row.scope === 'autonomica').length, 354);
assert.equal(irpfCatalogue.filter(row => row.scope === 'estatal').length, 30);
assert.equal(isCatalogue.length, 38);
assert.equal(new Set([...irpfCatalogue, ...isCatalogue].map(row => row.id)).size, irpfCatalogue.length + isCatalogue.length);

const isCompany = { ...company, regimen_fiscal: 'sociedad_limitada' };
const isProfile = { ...fixture, entityType: 'sociedad', subjectToIRPF: false };
const isCanaries = await detector({ companyData: isCompany, profiles: [isProfile] });
assert.equal(isCanaries.data.profile.tax, 'IS');
assert.ok(isCanaries.data.items.some(item => item.scope === 'autonomica'));
assert.ok(isCanaries.data.items.some(item => item.type === 'bonificacion'));
assert.ok(isCanaries.data.items.every(item => item.id.startsWith('is-2025-')));
const isMadrid = await detector({ companyData: { ...isCompany, direccion_fiscal: 'Madrid, 28002' },
  profiles: [{ ...isProfile, mainTerritory: 'peninsula_baleares' }] });
assert.ok(isMadrid.data.items.every(item => item.scope === 'estatal'));

const foral = await detector({ companyData: { ...company, direccion_fiscal: '31001 Pamplona' },
  profiles: [{ ...fixture, mainTerritory: 'peninsula_baleares' }], year: 2026 });
assert.equal(foral.data.profile.regionName, 'Comunidad Foral de Navarra');
assert.deepEqual(foral.data.items, []);
assert.ok(foral.data.coverage.manuals.some(manual => manual.url.startsWith('https://www.navarra.es')));
assert.ok(foral.data.coverage.manuals.every(manual => !/Sociedades|2025/.test(manual.name)));
const foreign = await detector({ profiles: [{ ...fixture, mainTerritory: 'ue' }] });
assert.deepEqual(foreign.data.items, []);
const contradiction = deriveDetectorProfile({ company: { ...company, direccion_fiscal: 'Madrid 28002' },
  profiles: [fixture], today, year: 2025 });
assert.equal(contradiction.territoryStatus, 'conflict');
assert.equal(contradiction.regionName, null);

const current = await detector({ year: 2026 });
assert.equal(current.data.coverage.status, 'pending');
assert.equal(current.data.items.length, 6);
assert.ok(current.data.items.every(item => item.id.includes('2026')));
assert.deepEqual(current.data.items.filter(item => item.scope === 'autonomica').map(row => new URL(row.url).hash),
  ['#a15', '#a12', '#a1-5']);
assert.equal(current.data.coverage.territorialReference.year, 2025);
assert.equal(current.data.coverage.territorialReference.items.length, 27);
assert.ok(current.data.coverage.territorialReference.items.every(row => row.status === 'review' && row.id.startsWith('IRPF-2025-05-')));
for (const [code, postal] of Object.entries({
  '01': '41001', '02': '50001', '03': '33001', '04': '07001', '05': '38001', '06': '39001', '07': '47001',
  '08': '45001', '09': '08001', '10': '46001', '11': '10001', '12': '15001', '13': '28001', '14': '30001', '17': '26001',
})) {
  const c = { ...company, direccion_fiscal: 'CP ' + postal };
  const result = await detector({ companyData: c, profiles: [{ ...fixture, mainTerritory: code === '05' ? 'canarias' : 'peninsula_baleares' }], year: 2026 });
  assert.ok(result.data.coverage.territorialReference.items.length > 0);
  assert.ok(result.data.coverage.territorialReference.items.every(row => row.id.includes('-2025-' + code + '-')));
  assert.ok(result.data.coverage.manuals.some(row => /Normativa autonómica/.test(row.name) && new URL(row.url).hostname === 'www.boe.es'));
}
const declaredRegion = await detector({ companyData: { ...company, direccion_fiscal: '' }, profiles: [
  { ...fixture, profileStatus: 'pendiente_revision' },
], year: 2026 });
assert.equal(declaredRegion.data.profile.regionName, 'Canarias');
assert.equal(declaredRegion.data.profile.territoryStatus, 'declared');
const newProfile = { companyData: { ...company, regimen_fiscal: undefined },
  profiles: [{ ...fixture, effectiveFrom: '2026-01-01' }] };
const newCompany = await detector(newProfile);
assert.equal(newCompany.data.year, 2026);
assert.equal(newCompany.data.profile.tax, 'IRPF');
assert.equal(newCompany.data.items.length, 6);
const priorToRegistration = await detector({ ...newProfile, year: 2025 });
assert.equal(priorToRegistration.data.profile.tax, 'IRPF');
assert.equal(priorToRegistration.data.profile.classification, 'declared');
assert.ok(priorToRegistration.data.items.some(item => item.scope === 'autonomica'));
assert.ok(priorToRegistration.data.items.every(item => item.status === 'review'));
const isCurrent = await detector({ companyData: isCompany, profiles: [isProfile], year: 2026 });
assert.ok(isCurrent.data.items.every(item => item.id.includes('2026')));
assert.ok(isCurrent.data.items.length > 0);
assert.deepEqual(isCurrent.data.items.filter(item => item.scope === 'autonomica').map(row => new URL(row.url).hash),
  ['#a27', '#a26', '#a42']);
assert.ok(isCurrent.data.coverage.territorialReference.items.every(item => item.id.startsWith('is-2025-')));
const noTax = await detector({ companyData: { ...company, regimen_fiscal: 'comunidad_bienes' },
  profiles: [{ ...fixture, entityType: 'comunidad_bienes', subjectToIRPF: false }] });
assert.equal(noTax.data.profile.tax, null);
assert.deepEqual(noTax.data.items, []);
const taxpayerConflict = await detector({ models: [{ companyId: company.id, codigo: '200', activo: true, fuenteValidacion: 'criterio_asesor', fechaAlta: '2024-01-01' }] });
assert.equal(taxpayerConflict.data.profile.tax, null);
calls = [];
assert.equal((await detector({ year: 2027 })).status, 400);
assert.deepEqual(calls, []);

const official = 'https://sede.agenciatributaria.gob.es';
const testAnnual = (year, tax) => ({
  publication: 'published',
  manuals: [{ name: 'Manual de prueba', url: official + '/Sede/manuales-practicos.html' }],
  items: [
    { id: 'test-state-' + year, exercise: year, tax, scope: 'estatal', title: 'Deducción oficial de prueba', url: official + '/Sede/manuales-practicos.html' },
    { id: 'test-canarias-' + year, exercise: year, tax, scope: 'autonomica', region: '05', title: 'Medida territorial de prueba', url: official + '/Sede/manuales-practicos.html' },
    { id: 'test-andalucia-' + year, exercise: year, tax, scope: 'autonomica', region: '01', title: 'Medida de otro territorio', url: official + '/Sede/manuales-practicos.html' },
  ],
});
const nextYear = await detector({ date: '2028-07-01', discover: async ({ year, tax }) => year === 2027 ? testAnnual(year, tax) : emptyAnnual() });
assert.equal(nextYear.data.year, 2027);
assert.equal(nextYear.data.coverage.status, 'reference');
assert.equal(nextYear.data.items.length, 2);
assert.equal((await detector({ date: '2027-01-01' })).data.year, 2025);

let publishedIRPF = false;
let publishedIS = false;
const index = async ({ year, tax }) => {
  if (year !== 2026 || !(tax === 'IRPF' ? publishedIRPF : publishedIS)) return emptyAnnual();
  return tax === 'IRPF' ? testAnnual(year, tax) : { ...testAnnual(year, tax), items: [] };
};
const before2026 = await detector({ discover: index });
assert.equal(before2026.data.year, 2025);
assert.equal(before2026.data.watchAnnual, true);
publishedIRPF = true;
const afterRenta = await detector({ discover: index });
assert.equal(afterRenta.data.year, 2026);
assert.equal(afterRenta.data.coverage.publication, 'published');
assert.equal(afterRenta.data.items.length, 5);
assert.equal(afterRenta.data.coverage.territorialReference, null);
assert.ok(afterRenta.data.items.every(row => row.id.includes('2026')));
assert.equal((await detector({ discover: index, year: 2025 })).data.watchAnnual, false);
assert.equal((await detector({ companyData: isCompany, profiles: [isProfile], discover: index })).data.year, 2025);
publishedIS = true;
const afterSociedades = await detector({ companyData: isCompany, profiles: [isProfile], discover: index });
assert.equal(afterSociedades.data.year, 2026);
assert.equal(afterSociedades.data.coverage.publication, 'published');
assert.ok(afterSociedades.data.coverage.manuals.some(row => row.name === 'Manual de prueba'));
const later = await detector({ date: '2028-01-01', discover: index });
assert.equal(later.data.year, 2026);
assert.equal(later.data.coverage.publication, 'published');
const outage = await detector({ year: 2026, discover: async () => { throw new Error('red'); } });
assert.equal(outage.data.coverage.status, 'unavailable');
assert.equal(outage.data.items.length, 6);

const authorization = async (_svc, user, companyId, row) => {
  assert.equal(companyId, company.id);
  if (user.role !== 'admin' && user.email !== row.owner_email) throw Object.assign(new Error('Forbidden'), { status: 403 });
};
async function handler(account, authorize = authorization) {
  const response = await handleClientDossier({
    req: new Request('https://qa.example.invalid', { method: 'POST' }),
    svc: service({ account }), user: account, companyId: company.id, action: 'detector_fiscal',
    body: { year: 2025, tax: 'IS', region: '13' }, authorize, today,
  });
  return await response.json();
}
calls = [];
await assert.rejects(() => handler(outsider), { status: 403 });
assert.deepEqual(calls, []);
assert.equal((await handler(owner)).profile.tax, 'IRPF');
assert.equal((await handler(admin)).profile.regionName, 'Canarias');
console.log('Detector Fiscal: catálogos, ejercicio, perfiles, territorio, fuente oficial, aislamiento y respuesta sin datos identificativos verificados.');
