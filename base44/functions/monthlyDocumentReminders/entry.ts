import { createClientFromRequest } from 'npm:@base44/sdk@0.8.53';
import { handleMonthlyDocumentReminders, httpStatus } from './delivery.mjs';
import { sendReminderEmail } from './transport.mjs';

export default async function (request: Request): Promise<Response> {
  try {
    return await handleMonthlyDocumentReminders({
      request, makeClient: createClientFromRequest,
      sendEmail: (message, key) => sendReminderEmail(message, key, Deno.env.get('RESEND_API_KEY')),
    });
  } catch (error) {
    const status = httpStatus(error) || 500;
    console.error('monthly_document_reminder_error', { status });
    return Response.json({
      ok: false,
      error: status === 429 ? 'El aviso se está actualizando. Reintenta en unos segundos.' : 'No se pudo completar el recordatorio.',
    }, {
      status: status === 429 ? 429 : 500,
      headers: { 'Cache-Control': 'private, no-store', ...(status === 429 ? { 'Retry-After': '3' } : {}) },
    });
  }
}
