/**
 * Envío transaccional de facturas a través del proveedor de correo de la app
 * (Resend), sin depender de conexiones OAuth por usuario. La operación está
 * limitada a facturas de la empresa activa y registra el éxito únicamente
 * después de que el proveedor confirme el envío.
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { sendInvoiceReminder } from './invoiceReminder.mjs';
import {resolveStoredDocumentReference, assetIdFromReference, authorizedAsset, readPrivateAssetBytes } from './storageRuntime.generated.mjs';

// Las propiedades ampliadas pueden llegar en la raíz o en data según la versión del SDK.
function isTaxeaAccountDisabled(account) {
  return [account, account?.data].filter(Boolean).some(state =>
    state.is_deleted === true
    || ['eliminado', 'bloqueado', 'suspendido'].includes(String(state.status || '').trim().toLowerCase())
    || ['suspended', 'blocked', 'disabled', 'deleted'].includes(String(state.accountAccessStatus || '').trim().toLowerCase()));
}


const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM_EMAIL = 'facturas@taxeastrategies.es';
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

function safeFilename(value) {
  return String(value || 'documento.pdf').replace(/[\r\n"]/g, '_').slice(0, 160);
}

function isSafeRemoteUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && url.hostname === 'base44.app'
      && !url.username && !url.password && !url.port && !url.hash
      && url.pathname.startsWith('/api/apps/6a00fec50cc522a74ddde4b2/files/mp/');
  } catch {
    return false;
  }
}


// Downloads never follow an arbitrary redirect or buffer an unbounded body.
function isSafeDownloadUrl(value) {
  if (isSafeRemoteUrl(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'media.base44.com'
      && !url.username && !url.password && !url.port && !url.hash
      && ['public', 'private'].some(kind =>
        url.pathname.startsWith('/files/' + kind + '/6a00fec50cc522a74ddde4b2/'));
  } catch { return false; }
}

async function downloadInvoicePdf(initialUrl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  let reader;
  try {
    let url = initialUrl;
    for (let hop = 0; hop <= 3; hop++) {
      if (!isSafeDownloadUrl(url)) throw Object.assign(new Error('Destino del adjunto no autorizado.'), { status: 400 });
      const response = await fetch(url, { redirect: 'manual', signal: controller.signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (!location || hop === 3) throw Object.assign(new Error('Redirección de adjunto no válida.'), { status: 502 });
        url = new URL(location, url).toString();
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw Object.assign(new Error('No se pudo descargar el PDF adjunto.'), { status: 502 });
      }
      const declaredLength = response.headers.get('content-length');
      if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_ATTACHMENT_BYTES)) {
        await response.body?.cancel();
        throw Object.assign(new Error('El PDF supera el límite de 10 MB.'), { status: 413 });
      }
      reader = response.body?.getReader();
      if (!reader) throw Object.assign(new Error('El PDF adjunto está vacío.'), { status: 400 });
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_ATTACHMENT_BYTES) throw Object.assign(new Error('El PDF supera el límite de 10 MB.'), { status: 413 });
        chunks.push(value);
      }
      if (!size) throw Object.assign(new Error('El PDF adjunto está vacío.'), { status: 400 });
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') {
        throw Object.assign(new Error('El adjunto no es un PDF válido.'), { status: 415 });
      }
      return bytes;
    }
    throw Object.assign(new Error('Redirección de adjunto no válida.'), { status: 502 });
  } catch (error) {
    if (controller.signal.aborted) throw Object.assign(new Error('La descarga del PDF ha tardado demasiado. No se ha enviado el correo.'), { status: 504 });
    throw error;
  } finally {
    clearTimeout(timeout);
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
    controller.abort();
  }
}

function normalizeEmails(input, label, required = false) {
  const values = (Array.isArray(input) ? input : input ? [input] : [])
    .map(value => String(value || '').trim().toLowerCase())
    .filter(Boolean);
  const unique = [...new Set(values)];
  if (required && unique.length === 0) throw Object.assign(new Error(`Añade al menos un destinatario en ${label}.`), { status: 400 });
  if (unique.length > 10) throw Object.assign(new Error(`Demasiados destinatarios en ${label}.`), { status: 400 });
  const invalid = unique.filter(value => !EMAIL_RE.test(value));
  if (invalid.length) throw Object.assign(new Error(`Dirección no válida en ${label}: ${invalid.join(', ')}`), { status: 400 });
  return unique;
}

async function sendViaResend({ fromEmail, fromName, to, cc, bcc, subject, html, attachments }) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    throw Object.assign(new Error('El envío de correo no está configurado.'), { status: 503, code: 'email_not_configured' });
  }
  const payload = {
    from: `"${String(fromName || 'Taxea Portal').replace(/[\r\n"<>]/g, '')}" <${fromEmail}>`,
    to,
    subject,
    html,
  };
  if (cc.length) payload.cc = cc;
  if (bcc.length) payload.bcc = bcc;
  if (attachments.length) {
    payload.attachments = attachments.map(item => ({ filename: item.name, content: item.content }));
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const authFailed = response.status === 401 || response.status === 403;
      throw Object.assign(new Error(data?.message || 'El proveedor de correo no ha aceptado el envío.'), {
        status: authFailed ? 403 : 502,
        code: authFailed ? 'email_auth_failed' : 'email_rejected',
      });
    }
    if (typeof data?.id !== 'string' || !data.id) {
      throw Object.assign(new Error('El proveedor de correo no confirmó el envío.'), { status: 502, code: 'email_send_failed' });
    }
    return data;
  } catch (error) {
    if (controller.signal.aborted) {
      throw Object.assign(new Error('El envío del correo ha tardado demasiado. No se ha podido confirmar.'), { status: 504, code: 'email_timeout' });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function loadAttachments(input, allowedUrl, requireInvoicePdf, context) {
  const attachments = Array.isArray(input) ? input : [];
  if (requireInvoicePdf && attachments.length !== 1) {
    throw Object.assign(new Error('La factura debe enviarse con un único PDF adjunto.'), { status: 400 });
  }
  if (!requireInvoicePdf && attachments.length > 0) {
    throw Object.assign(new Error('Este tipo de documento no admite adjuntos en este flujo.'), { status: 400 });
  }
  const loaded = [];
  let totalSize = 0;
  for (const item of attachments) {
    const url = typeof item === 'string' ? item : item?.url;
    if (!url || url !== allowedUrl || (!isSafeRemoteUrl(url) && !assetIdFromReference(url))) {
      throw Object.assign(new Error('El adjunto no coincide con el PDF de la factura.'), { status: 400 });
    }
    const readReference=await resolveStoredDocumentReference(context.service,context.user,url,context.companyId);
    let bytes;
    if (assetIdFromReference(readReference)) {
      const asset = await authorizedAsset(context.service, context.user, assetIdFromReference(readReference));
      if (!asset || asset.company_id !== context.companyId) throw Object.assign(new Error('El adjunto no pertenece a la empresa de la factura.'), { status: 404 });
      if (asset.mime_type !== 'application/pdf') throw Object.assign(new Error('El adjunto no es un PDF válido.'), { status: 415 });
      if (!Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > MAX_ATTACHMENT_BYTES) throw Object.assign(new Error('El PDF supera el límite de 10 MB o tiene un tamaño inválido.'), { status: 413 });
      try {
        ({ bytes } = await readPrivateAssetBytes(context.service, context.user, readReference, Deno.env, context.companyId));
      } catch {
        throw Object.assign(new Error('No se pudo verificar el PDF privado. No se ha enviado el correo.'), { status: 502 });
      }
      if (bytes.byteLength > MAX_ATTACHMENT_BYTES || String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw Object.assign(new Error('El adjunto no es un PDF válido.'), { status: 415 });
    } else {
      bytes = await downloadInvoicePdf(readReference);
    }
    totalSize += bytes.byteLength;
    if (totalSize > MAX_TOTAL_ATTACHMENT_BYTES) throw new Error('Los adjuntos superan el límite total de 20 MB.');
    loaded.push({
      name: safeFilename(typeof item === 'string' ? url.split('/').pop() : item.name),
      mimeType: 'application/pdf',
      content: bytesToBase64(bytes),
    });
  }
  return loaded;
}

Deno.serve(async (req) => {
  let base44;
  let user;
  let invoice;
  let companyId;
  let body = {};
  try {
    if (req.method !== 'POST') return Response.json({ error: 'Método no permitido.' }, { status: 405 });
    base44 = createClientFromRequest(req);
    user = await base44.auth.me().catch(() => null);
    if (!user?.id) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (isTaxeaAccountDisabled(user)) return Response.json({ error: 'Acceso al portal suspendido.', code: 'ACCOUNT_DISABLED' }, { status: 403 });
    body = await req.json().catch(() => ({}));

    if (body.action === 'status') {
      const configured = Boolean(Deno.env.get('RESEND_API_KEY'));
      return Response.json({
        ok: true,
        configured,
        connected: configured,
        provider: 'resend',
        email: DEFAULT_FROM_EMAIL,
      });
    }

    const isAdmin = user.role === 'admin' || user.role === 'super_admin';
    companyId = body.company_id || user.data?.company_id;
    if (!companyId) return Response.json({ error: 'La empresa activa no es válida.' }, { status: 403 });
    const company = await base44.asServiceRole.entities.Company.get(companyId).catch(() => null);
    const email = String(user.email || '').trim().toLowerCase();
    const isMember = company && email && (
      String(company.owner_email || '').trim().toLowerCase() === email
      || (company.usuarios_autorizados || []).some(value => String(value || '').trim().toLowerCase() === email)
    );
    if (!company || company.activa === false || (!isAdmin && !isMember)) {
      return Response.json({ error: 'La empresa activa no es válida.' }, { status: 403 });
    }
    if (body.action === 'reminder') {
      const reminderInvoice=await base44.asServiceRole.entities.Invoice.get(String(body.invoice_id||'')).catch(()=>null);
      return await sendInvoiceReminder({service:base44.asServiceRole,user,company,invoice:reminderInvoice,fromEmail:DEFAULT_FROM_EMAIL,sendEmail:sendViaResend});
    }
    if (body.invoice_id) {
      invoice = await base44.asServiceRole.entities.Invoice.get(body.invoice_id).catch(() => null);
      if (!invoice || invoice.company_id !== companyId) {
        return Response.json({ error: 'Factura no encontrada en la empresa activa.' }, { status: 404 });
      }
      if (invoice.anulada) return Response.json({ error: 'No se puede enviar una factura anulada.' }, { status: 409 });
      if (invoice.fiscal_review_status === 'pendiente_revision' || ['FISCAL_ADVISOR_REVIEW_PHASE1', 'FISCAL_POSTING_ERROR'].includes(invoice.accounting_migration_hold_reason)) return Response.json({ error: 'La factura requiere validación fiscal del asesor antes de enviarse.' }, { status: 409 });
    } else {
      const entityName = body.document_type === 'quote' ? 'Quote' : body.document_type === 'proforma' ? 'Proforma' : '';
      if (!entityName || !body.document_id) {
        return Response.json({ error: 'El documento de origen no es válido.' }, { status: 400 });
      }
      const document = await base44.asServiceRole.entities[entityName].get(body.document_id).catch(() => null);
      if (!document || document.company_id !== companyId) {
        return Response.json({ error: 'Documento no encontrado en la empresa activa.' }, { status: 404 });
      }
    }
    const to = normalizeEmails(body.to, 'Para', true);
    const cc = normalizeEmails(body.cc, 'CC');
    const bcc = normalizeEmails(body.bcc, 'CCO');
    const subject = String(body.subject || '').trim().slice(0, 240);
    const html = String(body.html || '');
    if (!subject || !html || html.length > 250_000) {
      return Response.json({ error: 'El asunto o el contenido del email no son válidos.' }, { status: 400 });
    }
    const allowedInvoicePdfUrl = invoice?.qr_url && invoice?.tipo === 'emitida'
      ? invoice?.qr_pdf_url
      : invoice?.archivo_url;
    if (invoice && !allowedInvoicePdfUrl) return Response.json({ error: 'La factura no tiene un PDF válido preparado para este envío.' }, { status: 409 });
    let validPublicLink = false;
    try {
      const publicLink = new URL(String(body.public_invoice_url || ''));
      validPublicLink = publicLink.origin === 'https://taxeaportal.com'
        && !publicLink.username && !publicLink.password && !publicLink.search && !publicLink.hash
        && publicLink.pathname === `/public/invoice/${invoice?.public_token}`;
    } catch { /* No outbound message with an untrusted invoice link. */ }
    if (invoice && (!invoice.public_token || !validPublicLink)) {
      return Response.json({ error: 'El enlace público de la factura no está validado.' }, { status: 409 });
    }

    const idempotencyKey = String(body.idempotency_key || '').trim().slice(0, 100);
    if (invoice && idempotencyKey) {
      const duplicate = await base44.asServiceRole.entities.InvoiceEmailLog.filter({
        company_id: companyId,
        invoice_id: invoice.id,
        idempotency_key: idempotencyKey,
        delivery_status: 'enviada',
      }, '-sent_at', 1);
      if (duplicate?.[0]) {
        return Response.json({
          ok: true,
          duplicate: true,
          id: duplicate[0].provider_message_id || '',
          thread_id: duplicate[0].provider_thread_id || '',
          via: 'resend',
          from: duplicate[0].sender_email || '',
          attachment_count: duplicate[0].attachments?.length || 0,
        });
      }
    }

    const attachments = await loadAttachments(body.attachments, allowedInvoicePdfUrl, Boolean(invoice), { service: base44.asServiceRole, user, companyId });
    const fromEmail = DEFAULT_FROM_EMAIL;
    const senderName = String(body.from_name || 'Taxea Portal').replace(/[\r\n"<>]/g, '').slice(0, 100) || 'Taxea Portal';
    const delivery = await sendViaResend({
      fromEmail,
      fromName: senderName,
      to,
      cc,
      bcc,
      subject,
      html,
      attachments,
    });

    const now = new Date().toISOString();
    let trackingWarning = '';
    try {
      if (invoice) await base44.asServiceRole.entities.InvoiceEmailLog.create({
        invoice_id: invoice.id,
        company_id: companyId,
        to: to.join(', '),
        cc: cc.join(', '),
        bcc: bcc.join(', '),
        subject,
        body: html,
        template_id: String(body.template_id || 'envio_factura').slice(0, 80),
        attachments: [allowedInvoicePdfUrl],
        public_invoice_url: body.public_invoice_url,
        pdf_attachment_name: attachments[0]?.name || '',
        sent_at: now,
        sent_by: user.full_name || user.email || 'Usuario',
        sender_email: fromEmail,
        provider_message_id: delivery.id || '',
        provider_thread_id: '',
        idempotency_key: idempotencyKey || '',
        delivery_status: 'enviada',
        to_was_manual: Boolean(body.to_was_manual),
        error_message: null,
      });
      if (invoice) await base44.asServiceRole.entities.Invoice.update(invoice.id, { estado_envio: 'enviada' });
      if (invoice) await base44.asServiceRole.entities.InvoiceTimelineEvent.create({
        invoice_id: invoice.id,
        company_id: companyId,
        event_type: 'email_enviado',
        event_label: 'Email enviado',
        event_detail: `Enviado a ${to.join(', ')} · PDF adjunto · ${fromEmail}`,
        created_at: now,
        created_by: user.full_name || user.email || 'Usuario',
        origin: 'manual',
      });
    } catch (trackingError) {
      trackingWarning = 'El correo se envió, pero parte de la trazabilidad no pudo guardarse.';
      console.error('[sendEmail] tracking after provider success:', trackingError);
    }

    return Response.json({
      ok: true,
      id: delivery.id,
      via: 'resend',
      from: fromEmail,
      attachment_count: attachments.length,
      warning: trackingWarning || undefined,
    });
  } catch (error) {
    console.error('[sendEmail] La operación no pudo completarse.');
    if (base44 && invoice && companyId) {
      await base44.asServiceRole.entities.InvoiceEmailLog.create({
        invoice_id: invoice.id,
        company_id: companyId,
        to: Array.isArray(body.to) ? body.to.join(', ') : String(body.to || ''),
        subject: String(body.subject || '').slice(0, 240),
        sent_at: new Date().toISOString(),
        sent_by: user?.full_name || user?.email || 'Usuario',
        delivery_status: 'error_envio',
        error_message: String(error?.message || 'Error desconocido').slice(0, 500),
      }).catch(() => {});
    }
    return Response.json({ error: error?.code || 'send_failed', message: error?.message || 'Error interno.' }, { status: error?.status || 500 });
  }
});