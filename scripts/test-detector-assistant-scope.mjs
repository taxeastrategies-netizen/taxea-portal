import assert from 'node:assert/strict';
import { fiscalActor, requireCompany } from '../base44/functions/asistenteFiscal/assistantAccess.mjs';

const user = { id: 'qa-client', role: 'user', email: 'client@example.invalid' };
const company = { id: 'qa-company', activa: true, owner_email: 'owner@example.invalid' };
const assigned = { ...user, data: { company_id: company.id } };
const fromDetector = { fromDetector: true };

function actor({ current = user, stored = assigned, business = company } = {}) {
  return fiscalActor({
    auth: { me: async () => current },
    asServiceRole: { entities: {
      Company: { get: async id => id === business.id ? business : null },
      User: { get: async id => id === current.id ? stored : null },
    } },
  });
}

await requireCompany(await actor(), company.id, fromDetector);
await requireCompany(await actor({ current: { ...user, role: 'admin' }, stored: null }), company.id, fromDetector);
await requireCompany(await actor({ business: { ...company, usuarios_autorizados: [user.email] }, stored: null }), company.id);
await assert.rejects(() => actor({ current: { ...user, isPortalActive: false } }), { status: 403 });

const denied = [
  { options: {}, target: company.id, context: {} },
  { options: {}, target: 'other-company' },
  { options: { current: assigned, stored: user }, target: company.id },
  { options: { stored: { ...assigned, id: 'other-user' } }, target: company.id },
  { options: { stored: { ...assigned, email: 'other@example.invalid' } }, target: company.id },
  { options: { stored: { ...assigned, isPortalActive: false } }, target: company.id },
  { options: { stored: { ...assigned, role: 'advisor' } }, target: company.id },
  { options: { current: { ...user, role: 'advisor' } }, target: company.id },
  { options: { current: { ...user, role: 'admin' }, business: { ...company, activa: false } }, target: company.id },
];
for (const { options, target, context = fromDetector } of denied) {
  const active = await actor(options);
  await assert.rejects(() => requireCompany(active, target, context), { status: 404 });
}
console.log('Detector Fiscal: acceso del cliente asignado, administrador y aislamiento verificados.');
