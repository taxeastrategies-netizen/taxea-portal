const emailPattern = /^[a-z\d][a-z\d._%+-]*@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+$/i;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export function validDeliveryEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return email.length <= 254 && emailPattern.test(email) ? email : '';
}

export function taxDeliveryLabel(document) {
  const title = document.model === '100' ? 'Modelo 100 · Renta' : 'Modelo ' + document.model;
  const period = /^(?:ANUAL|0A)$/i.test(document.period) ? 'Anual' : document.period;
  return [title, period, document.year].filter(Boolean).join(' · ');
}

export function taxDeliveryEmail(companyName, documents, { demo = false } = {}) {
  const subject = (demo ? '[PRUEBA] ' : '') + 'Tus modelos presentados ya están en Taxea Portal';
  const heading = documents.length === 1 ? 'Tu modelo ya está disponible' : 'Tus modelos ya están disponibles';
  const intro = demo
    ? 'Esta es una prueba con datos ficticios. El listado simula los modelos que tu asesor ha presentado.'
    : 'Tu asesor ha presentado los modelos que figuran a continuación. Sus justificantes ya están disponibles en Taxea Portal.';
  const labels = documents.map(taxDeliveryLabel);
  const rows = labels.map(label => '<li style="margin:0 0 9px">' + escape(label) + '</li>').join('');
  const html = `<div style="background:#f4f4f7;padding:24px 12px;color:#191522;font-family:Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;border-radius:16px;overflow:hidden;background:#fff;border:1px solid #e8e4ed">
<div style="padding:21px 28px;background:#231a30;color:white;font-size:15px;font-weight:bold;letter-spacing:1px">TAXEA STRATEGIES</div>
<div style="padding:26px 28px">
${demo ? '<p style="font-size:12px;color:#824906;font-weight:bold">PRUEBA CON DATOS FICTICIOS</p>' : ''}
<h1 style="font-size:25px;line-height:1.2;margin:0 0 17px">${heading}</h1>
<p>Hola${companyName ? ', ' + escape(companyName) : ''}.</p>
<p style="line-height:1.55">${intro}</p>
<ul style="padding:18px 22px 10px 38px;background:#f7f5fa;border-radius:10px">${rows}</ul>
<p style="margin:23px 0"><a href="https://taxeaportal.com/documentos" style="display:inline-block;background:#75284b;color:white;padding:13px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Abrir Documentos</a></p>
<p style="color:#625970;font-size:13px;line-height:1.5">Accede con tu cuenta de Taxea Portal para consultar y descargar los justificantes.</p>
<p style="margin:19px 0 0">Taxea Strategies</p>
</div></div></div>`;
  const text = [
    heading, 'Hola' + (companyName ? ', ' + companyName : '') + '.', intro,
    labels.map(label => '• ' + label).join('\n'), 'Abrir Documentos: https://taxeaportal.com/documentos',
    'Accede con tu cuenta de Taxea Portal para consultar y descargar los justificantes.', 'Taxea Strategies',
  ].join('\n\n');
  return { subject, html, text };
}
