const TAXEA_LOGO = 'https://media.base44.com/images/public/6a00dac7cf176fef9abc0cd8/e880cfcc6_ChatGPTImage7may202610_56_53pm.png';
const DOCUMENTS_URL = 'https://taxeaportal.com/documentos';
const SUPPORT_EMAIL = 'taxeastrategies@gmail.com';
const emailPattern = /^[a-z\d][a-z\d._%+-]*@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+$/i;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export function validDeliveryEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return email.length <= 254 && emailPattern.test(email) ? email : '';
}

function documentSummary(document) {
  return {
    model: document.model === '100' ? 'Modelo 100 · Renta' : 'Modelo ' + document.model,
    period: /^(?:ANUAL|0A)$/i.test(document.period) ? 'Anual' : document.period,
    year: document.year,
  };
}

export function taxDeliveryLabel(document) {
  const { model, period, year } = documentSummary(document);
  return [model, period, year].filter(Boolean).join(' · ');
}

export function taxDeliveryEmail(companyName, documents, { demo = false } = {}) {
  const subject = (demo ? '[PRUEBA] ' : '') + 'Tus modelos presentados ya están en Taxea Portal';
  const single = documents.length === 1;
  const heading = single ? 'Tu modelo ya está disponible' : 'Tus modelos ya están disponibles';
  const badge = demo ? 'Prueba con datos ficticios' : single ? 'Modelo presentado' : 'Modelos presentados';
  const greeting = companyName ? 'Hola, ' + companyName + '.' : 'Hola.';
  const intro = demo
    ? 'Este aviso de prueba simula la entrega de los justificantes que tu asesor ha presentado.'
    : 'Tu asesor ha archivado en Taxea Portal los justificantes de los modelos presentados que figuran a continuación.';
  const access = 'Entra con tu cuenta de Taxea Portal para consultar y descargar los justificantes.';
  const rows = documents.map(document => {
    const { model, period, year } = documentSummary(document);
    return `<tr>
      <th scope="row" align="left" style="border-top:1px solid #EBEBEB;padding:13px 10px 13px 14px;font-size:14px;color:#1A1A1A;font-weight:700;">${escape(model)}</th>
      <td align="left" style="border-top:1px solid #EBEBEB;padding:13px 10px;font-size:14px;color:#414141;">${escape(period)}</td>
      <td align="right" style="border-top:1px solid #EBEBEB;padding:13px 14px 13px 10px;font-size:14px;color:#414141;">${escape(year)}</td>
    </tr>`;
  }).join('');

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(subject)}</title>
  <style>
    @media only screen and (max-width: 480px) {
      .taxea-margin { padding: 14px 8px !important; }
      .taxea-content { padding-left: 18px !important; padding-right: 18px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#F4F4F4;color:#1A1A1A;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F4F4F4;">
    <tr>
      <td class="taxea-margin" align="center" style="padding:32px 16px;">
        <!--[if mso]><table role="presentation" align="center" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #EBEBEB;border-radius:4px;">
          <tr>
            <td align="center" class="taxea-content" style="padding:20px 32px 15px;border-bottom:3px solid #9B1C1C;">
              <img src="${TAXEA_LOGO}" width="150" height="100" alt="Taxea Strategies" style="display:block;width:150px;height:100px;border:0;">
              <p style="margin:0;color:#575757;font-size:11px;line-height:1.55;letter-spacing:1px;text-transform:uppercase;font-weight:700;">Taxea Strategies · Portal del cliente</p>
            </td>
          </tr>
          <tr>
            <td class="taxea-content" style="padding:28px 32px 12px;">
              <p style="margin:0 0 12px;"><span style="display:inline-block;background-color:${demo ? '#FFF7E8' : '#F0FAF4'};color:${demo ? '#784503' : '#146437'};border:1px solid ${demo ? '#F3D69D' : '#C6E8D4'};border-radius:20px;padding:5px 12px;font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;">${badge}</span></p>
              <h1 style="margin:0 0 14px;color:#1A1A1A;font-size:26px;line-height:1.2;font-weight:800;">${heading}</h1>
              <p style="margin:0 0 8px;color:#333333;font-size:15px;line-height:1.55;">${escape(greeting)}</p>
              <p style="margin:0;color:#333333;font-size:15px;line-height:1.55;">${intro}</p>
            </td>
          </tr>
          <tr>
            <td class="taxea-content" style="padding:8px 32px 22px;">
              <h2 style="margin:0 0 10px;font-size:15px;line-height:1.4;color:#9B1C1C;">Justificantes en Documentos</h2>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #EBEBEB;border-radius:6px;">
                <tr style="background-color:#F9F9F9;">
                  <th scope="col" align="left" style="padding:10px 10px 10px 14px;font-size:12px;color:#575757;">Modelo</th>
                  <th scope="col" align="left" style="padding:10px;font-size:12px;color:#575757;">Periodo</th>
                  <th scope="col" align="right" style="padding:10px 14px 10px 10px;font-size:12px;color:#575757;">Ejercicio</th>
                </tr>
                ${rows}
              </table>
            </td>
          </tr>
          <tr>
            <td class="taxea-content" style="padding:0 32px 24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td bgcolor="#9B1C1C" style="background-color:#9B1C1C;border-radius:4px;">
                    <a href="${DOCUMENTS_URL}" style="display:inline-block;border:1px solid #9B1C1C;padding:11px 20px;mso-padding-alt:0;color:#FFFFFF;font-size:14px;line-height:1.5;font-weight:700;text-decoration:none;"><!--[if mso]>&emsp;<![endif]-->Abrir Documentos<!--[if mso]>&emsp;<![endif]--></a>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 0;color:#575757;font-size:13px;line-height:1.5;">${access}</p>
            </td>
          </tr>
          <tr>
            <td class="taxea-content" style="padding:0 32px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FDF8F8;border:1px solid #F0DADA;border-radius:6px;">
                <tr>
                  <td style="padding:14px 16px;">
                    <p style="margin:0 0 4px;color:#9B1C1C;font-size:12px;font-weight:700;">¿Tienes alguna duda?</p>
                    <a href="mailto:${SUPPORT_EMAIL}" style="font-size:14px;color:#1A1A1A;font-weight:700;text-decoration:underline;">${SUPPORT_EMAIL}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" class="taxea-content" style="padding:18px 32px;background-color:#F9F9F9;border-top:1px solid #EBEBEB;color:#575757;">
              <p style="margin:0 0 5px;font-size:12px;font-weight:700;">Taxea Strategies · Asesoría Fiscal Estratégica</p>
              <p style="margin:0;font-size:11px;line-height:1.5;">Aviso automático de Taxea Portal.</p>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
  const text = [
    'Taxea Strategies · Portal del cliente', badge, heading, greeting, intro,
    documents.map(document => '• ' + taxDeliveryLabel(document)).join('\n'),
    access, 'Abrir Documentos: ' + DOCUMENTS_URL,
    '¿Tienes alguna duda? ' + SUPPORT_EMAIL, 'Aviso automático de Taxea Portal.',
  ].join('\n\n');
  return { subject, html, text };
}
