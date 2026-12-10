import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleClientDossier, projectClientDossier } from '../base44/functions/fiscalOperations/clientDossier.mjs';

const today = '2026-12-10';
const company = {
  id: 'sociedad-a', razon_social: 'Sociedad ficticia A', regimen_fiscal: 'sociedad_limitada',
  nif_cif: 'B00000000', direccion_fiscal: 'Domicilio de ensayo', owner_email: 'owner@example.invalid',
  datos_bancarios: { iban: 'SECRETO_BANCO' }, usuarios_autorizados: ['colaborador@example.invalid'],
};
const companyB = { id: 'sociedad-b', razon_social: 'Sociedad ficticia B', owner_email: 'other@example.invalid' };
const profiles = [
  { id: 'future', company_id: company.id, active: true, profileStatus: 'validado_asesor', effectiveFrom: '2027-01-01', notes: 'NO_MOSTRAR' },
  { id: 'current', company_id: company.id, active: true, profileStatus: 'validado_asesor', effectiveFrom: '2025-01-01', entityType: 'sociedad', indirectTaxDefault: 'igic', mainTerritory: 'canarias', taxAuthority: 'ambas', notes: 'NOTA_INTERNA' },
];
const activities = [
  { id: 'activity-1', company_id: company.id, fiscalProfileId: 'current', name: 'Servicios profesionales', iaeCode: '763', indirectTax: 'igic', deductionRight: 'prorrata_general', proRataPercent: 0 },
  { id: 'activity-2', company_id: company.id, name: 'Fin de actividad', endDate: '2026-01-01' },
  { id: 'activity-3', company_id: company.id, fiscalProfileId: 'future', name: 'Actividad futura' },
  { id: 'activity-4', company_id: companyB.id, name: 'Actividad ajena' },
];
const models = [
  { companyId: company.id, codigo: '420', nombre: 'Autoliquidación IGIC', administracion: 'ATC', periodicidad: 'trimestral', activo: true, fuenteValidacion: 'criterio_asesor' },
  { companyId: company.id, codigo: '303', activo: true, fuenteValidacion: 'pendiente_confirmar' },
  { companyId: company.id, codigo: '111', activo: false, fuenteValidacion: 'certificado_censal' },
  { companyId: company.id, codigo: '115', activo: true, fuenteValidacion: 'alta_manual', fechaBaja: '2026-02-01' },
  { companyId: company.id, codigo: '200', activo: true, fuenteValidacion: 'alta_manual', fechaAlta: '2027-06-01' },
  { companyId: companyB.id, codigo: '130', activo: true, fuenteValidacion: 'alta_manual' },
];
const note = { id: 'note-a', company_id: company.id, text: 'Nota escrita para el cliente.' };
const summary = projectClientDossier({ company, profiles, activities, models, note, today });
assert.equal(summary.identity.entityType, 'Sociedad limitada');
assert.equal(summary.profile.status, 'Validado');
assert.equal(summary.profile.indirectTax, 'IGIC');
assert.deepEqual(summary.activities.map(row => row.id), ['activity-1']);
assert.equal(summary.activities[0].prorata, 0);
assert.deepEqual(summary.models.map(row => row.code), ['420']);
assert.equal(summary.note.text, note.text);
assert.doesNotMatch(JSON.stringify(summary), /SECRETO_BANCO|NOTA_INTERNA|NO_MOSTRAR|Actividad ajena|owner@example/);

const empty = projectClientDossier({ company: { ...companyB, actividad: 'Consultoría', epigrafe_iae: '799' }, profiles: [], activities: [], models: [], note, today });
assert.equal(empty.profile, null);
assert.equal(empty.activities[0].type, 'Dato declarado en Ajustes');
assert.equal(empty.activities[0].iae, '799');
assert.deepEqual(empty.models, []);
assert.equal(empty.note, null);

const schema = JSON.parse(readFileSync('base44/entities/ClientDossierNote.jsonc', 'utf8'));
for (const operation of ['read', 'create', 'update', 'delete']) assert.deepEqual(schema.rls[operation], { user_condition: { role: 'admin' } });

const owner = { id: 'owner', email: company.owner_email, role: 'user' };
const admin = { id: 'admin', email: 'admin@example.invalid', role: 'admin' };
const other = { id: 'other', email: companyB.owner_email, role: 'user' };
const storedUsers = new Map([owner, admin, other].map(user => [user.id, user]));
const notes = [note];
let writes = 0;
const filter = rows => (match) => rows.filter(row => Object.entries(match).every(([key, value]) => row[key] === value));
const svc = { entities: {
  User: { get: async id => storedUsers.get(id) },
  Company: { get: async id => [company, companyB].find(row => row.id === id) },
  FiscalProfile: { filter: filter(profiles) },
  FiscalActivity: { filter: filter(activities) },
  TaxModel: { filter: filter(models) },
  ClientDossierNote: {
    filter: filter(notes),
    async create(item) { writes += 1; const stored = { ...item, id: 'note-b' }; notes.push(stored); return stored; },
    async update(id, change) { writes += 1; const stored = notes.find(row => row.id === id); Object.assign(stored, change); return stored; },
  },
} };
const authorize = async (_svc, user, _id, entity) => {
  if (user.role !== 'admin' && user.email !== entity.owner_email) throw Object.assign(Error('Empresa no autorizada'), { status: 403 });
};
const invoke = async (user, companyId, action = 'client_dossier', body = {}, method = 'POST') =>
  handleClientDossier({ req: { method }, svc, user, companyId, action, body, authorize, today });

assert.equal((await invoke(null, company.id)).status, 401);
assert.equal((await invoke(owner, company.id, undefined, {}, 'GET')).status, 405);
assert.equal((await invoke(owner, company.id)).status, 200);
assert.equal(writes, 0);
await assert.rejects(() => invoke(other, company.id), { status: 403 });
assert.equal((await invoke(owner, company.id, 'client_dossier_note')).status, 403);
assert.equal((await invoke(owner, company.id, 'client_dossier_save_note', { text: 'No permitido' })).status, 403);
assert.equal(writes, 0);
storedUsers.set(owner.id, { ...owner, status: 'suspendido' });
assert.equal((await invoke(owner, company.id)).status, 403);
storedUsers.set(owner.id, owner);
assert.equal((await invoke(admin, company.id, 'client_dossier_save_note', { text: 'x'.repeat(2501) })).status, 422);
assert.equal((await invoke(admin, company.id, 'client_dossier_save_note', { text: 'Nueva nota visible.' })).status, 200);
assert.equal((await (await invoke(owner, company.id)).json()).note.text, 'Nueva nota visible.');
assert.equal((await (await invoke(other, companyB.id)).json()).note, null);
await invoke(admin, company.id, 'client_dossier_save_note', { text: 'Nueva nota visible.' });
assert.equal(writes, 1, 'Guardar el mismo texto conserva una sola anotación.');
await invoke(admin, company.id, 'client_dossier_save_note', { text: '' });
assert.equal((await (await invoke(owner, company.id)).json()).note, null);
assert.equal(writes, 2);

console.log('Ficha societaria: vigencia, modelos confirmados, aislamiento, solo lectura y anotaciones administrativas verificados.');
