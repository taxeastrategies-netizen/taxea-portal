import assert from 'node:assert/strict';
import { getFiscalDetector } from '../base44/functions/fiscalOperations/detectorFiscal/detectorFiscal.mjs';
import { inferAddress, deriveDetectorProfile } from '../base44/functions/fiscalOperations/detectorFiscal/profile.mjs';
import { irpfCatalogue } from '../base44/functions/fiscalOperations/detectorFiscal/irpfCatalogue.mjs';
import { isCatalogue } from '../base44/functions/fiscalOperations/detectorFiscal/isCatalogue.mjs';
import { readPublishedAnnualGuide } from '../base44/functions/fiscalOperations/detectorFiscal/liveAnnual.mjs';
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
const emptyAnnual = async () => ({ items: [], manuals: [] });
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
assert.equal(current.data.items.length, 3);
assert.ok(current.data.items.every(item => item.id.includes('2026')));
const newProfile = { companyData: { ...company, regimen_fiscal: undefined },
  profiles: [{ ...fixture, effectiveFrom: '2026-01-01' }] };
const newCompany = await detector(newProfile);
assert.equal(newCompany.data.year, 2026);
assert.equal(newCompany.data.profile.tax, 'IRPF');
assert.equal(newCompany.data.items.length, 3);
const priorToRegistration = await detector({ ...newProfile, year: 2025 });
assert.equal(priorToRegistration.data.profile.tax, null);
assert.deepEqual(priorToRegistration.data.items, []);
const isCurrent = await detector({ companyData: isCompany, profiles: [isProfile], year: 2026 });
assert.ok(isCurrent.data.items.every(item => item.id.includes('2026')));
assert.ok(isCurrent.data.items.length > 0);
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
const linkPrefix = '/Sede/ayuda/manuales-videos-folletos/manuales-practicos/';
const requests = [];
const discovered = await readPublishedAnnualGuide({ tax: 'IRPF', year: 2027, region: '05', regionalSlug: 'comunidad-autonoma-canarias',
  fetchImpl: async (target, options) => {
    requests.push(target);
    assert.equal(options.redirect, 'manual');
    assert.ok(target.startsWith(official));
    const body = target.includes('deducciones-autonomicas.html')
      ? `<a href="${linkPrefix}irpf-2027-deducciones-autonomicas/comunidad-autonoma-canarias/medida.html">Por inversiones para familias</a>
        <a href="${linkPrefix}irpf-2027-deducciones-autonomicas/comunidad-autonoma-andalucia/medida.html">Otra comunidad</a>`
      : `<a href="${linkPrefix}irpf-2027/c16-deducciones-generales-cuota/medida.html">Deducción oficial de prueba</a>
        <a href="${linkPrefix}irpf-2026/c16-deducciones-generales-cuota/otra.html">Deducción de otro ejercicio</a>
        <a href="https://invalid.example${linkPrefix}irpf-2027/c16-deducciones-generales-cuota/medida.html">Deducción ajena</a>`;
    return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  } });
assert.equal(requests.length, 2);
assert.equal(discovered.items.length, 2);
assert.equal(discovered.items[0].exercise, 2027);
assert.ok(discovered.items.every(row => row.url.startsWith(official)));
assert.equal(discovered.items.find(row => row.scope === 'autonomica')?.region, '05');
const nextYear = await detector({ date: '2028-07-01', discover: async () => discovered });
assert.equal(nextYear.data.year, 2027);
assert.equal(nextYear.data.coverage.status, 'reference');
assert.equal(nextYear.data.items.length, 2);
assert.equal((await detector({ date: '2027-01-01' })).data.year, 2025);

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
