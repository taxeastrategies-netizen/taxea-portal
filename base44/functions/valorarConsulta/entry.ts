import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

const isSuspended = data => data?.is_deleted === true ||
  ['eliminado', 'bloqueado', 'suspendido'].includes(String(data?.status || '').trim().toLowerCase()) ||
  ['disabled', 'deleted', 'blocked', 'suspended'].includes(String(data?.accountAccessStatus || '').trim().toLowerCase());
const emailKey = value => String(value || '').trim().toLowerCase();
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const unavailable = () => json({ error: 'Consulta no disponible.' }, 404);

Deno.serve(async req => {
  try {
    if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!validId(user?.id)) return json({ error: 'Inicia sesión.' }, 401);
    if ([user, user.data].some(isSuspended)) return json({ error: 'Acceso suspendido.' }, 403);

    const { company_id, consulta_id, valoracion, tarea_creada } = await req.json().catch(() => ({})) || {};
    const admin = ['admin', 'super_admin'].includes(user.role);
    if (!validId(consulta_id)) return unavailable();
    const entities = base44.asServiceRole.entities;
    const record = await entities.AIConsulta.get(consulta_id).catch(() => null);
    if (!record || (company_id != null && record.company_id !== company_id)) return unavailable();
    if (!admin) {
      if (tarea_creada !== undefined || (record.solicitante_id && record.solicitante_id !== user.id)) return unavailable();
      const company = await entities.Company.get(record.company_id).catch(() => null);
      const email = emailKey(user.email);
      const authorized = Array.isArray(company?.usuarios_autorizados) ? company.usuarios_autorizados : [];
      if (!company || company.activa === false || !email ||
          (email !== emailKey(company.owner_email) && !authorized.some(value => email === emailKey(value)))) return unavailable();
    }

    const updated = {};
    if (valoracion !== undefined) {
      if (!['util', 'no_util', 'sin_valorar'].includes(valoracion)) return json({ error: 'Valoración no válida.' }, 400);
      updated.valoracion = valoracion;
    }
    if (tarea_creada !== undefined) {
      if (typeof tarea_creada !== 'boolean') return json({ error: 'Estado de tarea no válido.' }, 400);
      updated.tarea_creada = tarea_creada;
    }
    if (!Object.keys(updated).length) return json({ error: 'No hay cambios válidos.' }, 400);
    await entities.AIConsulta.update(record.id, updated);
    return json({ ok: true });
  } catch {
    return json({ error: 'No se pudo guardar la valoración. Reintenta.' }, 500);
  }
});
