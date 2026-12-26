import { validDeliveryEmail, taxDeliveryEmail } from './email.mjs';

const isId = value => typeof value === 'string' && /^[a-z\d_-]{1,128}$/i.test(value);
const emailKey = value => String(value ?? '').trim().toLowerCase();
const disabled = user => [user, user?.data].some(row => row?.is_deleted === true || row?.isPortalActive === false ||
  ['eliminado', 'bloqueado', 'suspendido'].includes(emailKey(row?.status)) ||
  ['deleted', 'disabled', 'blocked', 'suspended'].includes(emailKey(row?.accountAccessStatus)));
const presentationSurfaces = new Set(['popup', 'dashboard']);
const adminRoles = new Set(['admin', 'super_admin']);
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const failed = (assetId, message) => ({ assetId, status: 'error', message });

async function companyAccess(service, actor, companyId) {
  const company = await service.entities.Company.get(companyId).catch(() => null);
  if (!company || company.activa === false) return null;
  const email = emailKey(actor.email);
  if (!email || adminRoles.has(actor.role)) return null;
  if ([company.owner_email, ...(Array.isArray(company.usuarios_autorizados) ? company.usuarios_autorizados : [])]
    .map(emailKey).includes(email)) return company;
  const user = await service.entities.User.get(actor.id).catch(() => null);
  if (!user || user.id !== actor.id || emailKey(user.email) !== email || disabled(user)) return null;
  return (user.data?.company_id || user.company_id) === companyId ? company : null;
}

async function claimDocuments({ service, actor, companyId, surface, lock }) {
  if (!isId(companyId) || !presentationSurfaces.has(surface)) return json({ error: 'Aviso no válido.' }, 400);
  if (!await companyAccess(service, actor, companyId)) return json({ error: 'Empresa no disponible.' }, 404);
  return lock(service, companyId, async renew => {
    const seenKey = { company_id: companyId, user_id: actor.id, surface };
    const [batches, seenRows] = await Promise.all([
      service.entities.TaxModelDeliveryBatch.filter({ company_id: companyId }, '-created_date', 200),
      service.entities.TaxModelDeliverySeen.filter(seenKey, '-created_date', 20),
    ]);
    const alreadySeen = new Set(seenRows.flatMap(row => row.batch_ids || []));
    const unseen = batches.filter(row => row.company_id === companyId && Array.isArray(row.documents) &&
      row.documents.length && !alreadySeen.has(row.id));
    if (!unseen.length) return json({ ok: true, companyId, documents: [] });
    const documents = [...new Map(unseen.flatMap(row => row.documents).map(document => [document.id, document])).values()];
    const newIds = [...alreadySeen, ...unseen.map(row => row.id)];
    await renew();
    if (seenRows[0]) await service.entities.TaxModelDeliverySeen.update(seenRows[0].id, { batch_ids: newIds });
    else await service.entities.TaxModelDeliverySeen.create({ ...seenKey, batch_ids: newIds });
    return json({ ok: true, companyId, documents });
  });
}

async function ensureHistory(service, company, batch, documents, renew) {
  const companyId = company.id;
  const recipients = [...new Set([company.owner_email,
    ...(Array.isArray(company.usuarios_autorizados) ? company.usuarios_autorizados : [])]
    .map(validDeliveryEmail).filter(Boolean))].slice(0, 40);
  for (const recipient of recipients) {
    const key = { company_id: companyId, destinatario_email: recipient, tax_delivery_batch_id: batch.batch_id };
    const existing = await service.entities.Notification.filter(key, '-created_date', 1);
    if (existing.length) continue;
    await renew();
    await service.entities.Notification.create({
      ...key, titulo: documents.length === 1 ? 'Modelo presentado' : 'Modelos presentados',
      mensaje: documents.length === 1 ? 'Tu asesor ha incorporado un nuevo justificante a Documentos.'
        : `Tu asesor ha incorporado ${documents.length} justificantes a Documentos.`,
      tipo: 'modelo_presentado', leida: false, url_referencia: '/documentos',
    });
  }
}

async function sendSummary({ service, company, batch, documents, renew, sendEmail }) {
  const result = status => ({ companyId: company.id, status });
  if (batch.delivery_status === 'sent') return result('already_sent');
  if (['uncertain', 'reserved'].includes(batch.delivery_status)) return result('uncertain');
  const recipient = validDeliveryEmail(company.email) || validDeliveryEmail(company.owner_email);
  if (!recipient) {
    await service.entities.TaxModelDeliveryBatch.update(batch.id, { delivery_status: 'no_contact' });
    return result('no_contact');
  }
  const message = taxDeliveryEmail(company.razon_social || company.nombre_comercial || '', documents);
  await renew();
  await service.entities.TaxModelDeliveryBatch.update(batch.id, {
    delivery_status: 'reserved', email_requested_at: new Date().toISOString(),
  });
  try {
    const receipt = await sendEmail({
      to: recipient, from_name: 'Taxea Strategies', subject: message.subject, body: message.html,
    });
    if (receipt?.error || receipt?.success === false) {
      const error = new Error('EMAIL_PROVIDER_REJECTED');
      Object.assign(error, { definitive: true });
      throw error;
    }
  } catch (error) {
    const retryable = Boolean(error?.definitive) || Number(error?.response?.status) === 429;
    const status = retryable ? 'pending' : 'uncertain';
    await service.entities.TaxModelDeliveryBatch.update(batch.id, { delivery_status: status }).catch(() => {});
    return result(status);
  }
  try {
    await service.entities.TaxModelDeliveryBatch.update(batch.id, {
      delivery_status: 'sent', email_completed_at: new Date().toISOString(),
    });
  } catch {
    // The durable reservation blocks another send if recording acceptance fails.
  }
  return result('sent');
}

async function publishCompany({ service, actor, companyId, batchId, records, lock, archive, sendEmail }) {
  return lock(service, companyId, async renew => {
    const company = await service.entities.Company.get(companyId);
    const criteria = { company_id: companyId, batch_id: batchId };
    const expected = records.map(record => record.assetId).sort();
    let [batch] = await service.entities.TaxModelDeliveryBatch.filter(criteria, '-created_date', 1);
    if (batch && JSON.stringify([...batch.asset_ids].sort()) !== JSON.stringify(expected)) {
      return { results: records.map(record => failed(record.assetId, 'Este lote ya está registrado con otros documentos.')), summary: null };
    }
    if (!batch) {
      await renew();
      batch = await service.entities.TaxModelDeliveryBatch.create({
        ...criteria, asset_ids: expected, delivery_status: 'archiving', documents: [],
      });
    }
    const results = [];
    const documents = [];
    for (const record of records) {
      try {
        const saved = await archive({ service, actor, companyId, batchId, record, renew });
        const { document, reused, summary, warning } = saved;
        results.push({
          assetId: record.assetId, status: reused ? 'duplicate' : 'archived', documentId: document.id,
          ...(warning ? { message: warning } : {}),
        });
        if (document.tax_delivery_batch_id === batchId) {
          documents.push({ id: document.id, model: String(summary.modelCode), year: Number(summary.year), period: String(summary.period) });
        }
      } catch (error) {
        results.push(failed(record.assetId, error?.publicMessage || 'No se pudo confirmar este justificante. Vuelve a intentarlo.'));
      }
    }
    if (results.some(result => result.status === 'error')) return { results, summary: { companyId, status: 'pending' } };
    const unique = [...new Map(documents.map(document => [document.id, document])).values()];
    if (!unique.length) {
      await service.entities.TaxModelDeliveryBatch.update(batch.id, { delivery_status: 'no_new_documents' });
      return { results, summary: null };
    }
    if (batch.delivery_status === 'archiving') {
      await renew();
      batch = { ...batch, ...await service.entities.TaxModelDeliveryBatch.update(batch.id, {
        documents: unique, delivery_status: 'ready',
      }), documents: unique, delivery_status: 'ready' };
    }
    try { await ensureHistory(service, company, batch, unique, renew); }
    catch { /* Dashboard and popup also read the confirmed batch. History can retry independently. */ }
    let summary;
    try { summary = await sendSummary({ service, company, batch, documents: unique, renew, sendEmail }); }
    catch { summary = { companyId, status: 'pending' }; }
    return { results, summary };
  });
}

export async function handleTaxModelDelivery({ request, makeClient, inspect, archive, lock }) {
  if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);
  if (!/^Bearer \S{1,16000}$/.test(request.headers.get('Authorization') || '')) return json({ error: 'Inicia sesión.' }, 401);
  const client = makeClient(request);
  const actor = await client.auth.me().catch(() => null);
  if (!actor?.id) return json({ error: 'Inicia sesión.' }, 401);
  if (disabled(actor)) return json({ error: 'Acceso suspendido.' }, 403);
  const input = await request.text();
  if (input.length > 150000) return json({ error: 'El lote supera el tamaño permitido.' }, 413);
  let action;
  try { action = JSON.parse(input); } catch { return json({ error: 'Solicitud no válida.' }, 400); }
  if (!action || typeof action !== 'object' || Array.isArray(action)) return json({ error: 'Solicitud no válida.' }, 400);
  const service = client.asServiceRole;
  try {
    if (action.action === 'claim_notices') {
      return await claimDocuments({ service, actor, companyId: action.companyId, surface: action.surface, lock });
    }
    if (!adminRoles.has(actor.role)) return json({ error: 'Acceso reservado a administración.' }, 403);
    const inspectRecord = record => inspect({ svc: service, actor, stagedAssetId: record.assetId, extracted: record.extraction });
    if (action.action === 'inspect') {
      if (!isId(action.assetId)) return json({ error: 'Documento no válido.' }, 400);
      return json({ ok: true, ...await inspectRecord(action) });
    }
    if (action.action !== 'publish' || !isId(action.batchId) || !Array.isArray(action.items) ||
        !action.items.length || action.items.length > 100 || !action.items.every(record => isId(record?.assetId))) {
      return json({ error: 'Lote no válido. Selecciona de 1 a 100 justificantes.' }, 400);
    }
    const byCompany = new Map(), items = [], summaries = [];
    for (const record of new Map(action.items.map(row => [row.assetId, row])).values()) {
      try {
        const checked = await inspectRecord(record);
        if (!checked.eligible || !isId(checked.company?.id)) {
          items.push(failed(record.assetId, checked.reason || 'Revisa la identidad fiscal y el justificante.'));
          continue;
        }
        const companyId = checked.company.id;
        if (!byCompany.has(companyId)) byCompany.set(companyId, []);
        byCompany.get(companyId).push(record);
      } catch (error) {
        items.push(failed(record.assetId, error?.publicMessage || 'No se pudo verificar el justificante.'));
      }
    }
    const groups = [...byCompany];
    for (let offset = 0; offset < groups.length; offset += 3) {
      await Promise.all(groups.slice(offset, offset + 3).map(async ([companyId, records]) => {
        try {
          const output = await publishCompany({
            service, actor, companyId, batchId: action.batchId, records, lock,
            archive: options => archive({ ...options, client }),
            sendEmail: params => service.integrations.Core.SendEmail(params),
          });
          items.push(...output.results);
          if (output.summary) summaries.push(output.summary);
        } catch {
          items.push(...records.map(record => failed(record.assetId, 'La empresa tiene una entrega en curso o pendiente. Reintenta el mismo lote.')));
          summaries.push({ companyId, status: 'pending' });
        }
      }));
    }
    return json({ ok: true, items, summaries });
  } catch (error) {
    if (error?.code === 'delivery_busy' || error?.status === 409) {
      return json({ error: 'Hay una entrega en curso. Reintenta.', code: 'delivery_busy' }, 409);
    }
    return json({ error: 'No se pudo completar la operación de modelos.' }, 503);
  }
}
