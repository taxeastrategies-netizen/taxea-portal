const RESEND_EMAILS = 'https://api.resend.com/emails';
const TAXEA_SENDER = 'Taxea Strategies <facturas@taxeastrategies.es>';
const TAXEA_REPLY_TO = 'taxeastrategies@gmail.com';

export async function sendReminderEmail({ to, subject, html, text }, key, apiKey, request = fetch) {
  if (!apiKey) {
    throw Object.assign(new Error('El correo de recordatorios no está configurado.'), { code: 'reminder_mail_not_configured' });
  }
  const response = await request(RESEND_EMAILS, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: JSON.stringify({ from: TAXEA_SENDER, reply_to: TAXEA_REPLY_TO, to: [to], subject, html, text }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw Object.assign(new Error('El proveedor no ha confirmado el envío.'), { status: response.status });
  }
  const { id } = await response.json();
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
    throw new Error('El proveedor no devolvió un identificador de correo.');
  }
  return { providerId: id };
}
