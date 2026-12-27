const TAXEA_LOGO = 'https://media.base44.com/images/public/6a00dac7cf176fef9abc0cd8/e880cfcc6_ChatGPTImage7may202610_56_53pm.png';
const DOCUMENTS_URL = 'https://taxeaportal.com/tax-accounting/lector-gastos';
const SUPPORT_EMAIL = 'taxeastrategies@gmail.com';
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);


const dateFormatter = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' });

function label(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim() : '';
}

function displayDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return '';
  const date = new Date(value + 'T12:00:00Z');
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? '' : dateFormatter.format(date);
}

export function monthlyReminderEmail(companyName, reminder) {
  const { period, monthLabel, quarterLabel, reviewCutoff, target, includeBank, demo = false, profileDemo = false } = reminder;
  const month = label(monthLabel) || label(period) || 'el mes anterior';
  const quarter = label(quarterLabel);
  const cutoff = quarter ? displayDate(reviewCutoff) : '';
  const internalTarget = quarter ? displayDate(target) : '';
  const name = label(companyName);
  const subject = (demo ? '[PRUEBA] ' : '') + 'Recordatorio de Taxea Portal · Documentación de ' + month;
  const heading = 'Documentación de ' + month;
  const badge = profileDemo ? 'PRUEBA EN TU PERFIL' : demo ? 'PRUEBA CON DATOS FICTICIOS' : 'Recordatorio mensual';
  const greeting = name ? 'Hola, ' + name + '.' : 'Hola.';
  const intro = 'Ya puedes subir a Taxea Portal la documentación del mes anterior para que tu asesor la revise.';
  const access = 'Entra con tu cuenta y usa los OCR para subir facturas. Puedes emitir las que tengas pendientes desde Facturas.';
  const documents = [
    ['Facturas emitidas', 'Emite las ventas que tengas pendientes o sube las facturas emitidas fuera de Taxea Portal.'],
    ['Facturas recibidas', 'Sube las facturas de tus proveedores y los justificantes de los gastos de la actividad.'],
  ];
  if (includeBank === true) {
    documents.push(['Extractos bancarios', 'Comprueba que los movimientos del mes estén sincronizados en Tesorería o sube los extractos de las cuentas sin conexión en Documentos.']);
  }

  const quarterlyHeading = 'Cierre del trimestre' + (quarter ? ' · ' + quarter : '');
  const quarterlyNotes = [];
  if (cutoff) {
    quarterlyNotes.push(
      'Sube la documentación pendiente del trimestre hasta el ' + cutoff + ', incluido.',
      'A partir del día siguiente, trabajaremos con la documentación que ya hayas subido. Si recibes algún documento más tarde, súbelo al portal y avisa a tu asesor para coordinar su revisión.',
    );
  }
  if (internalTarget) {
    quarterlyNotes.push('Nuestro objetivo interno es preparar y presentar los modelos antes del ' + internalTarget + '.');
  }
  const calendar = 'Consulta las fechas oficiales de domiciliación y presentación en «Calendario y obligaciones» de Taxea Portal.';

  const rows = documents.map(([title, detail], index) => `<tr>
    <td style="padding:10px 14px;${index ? 'border-top:1px solid #EBEBEB;' : ''}">
      <p style="margin:0 0 3px;color:#1A1A1A;font-size:14px;line-height:1.4;font-weight:700;">${escape(title)}</p>
      <p style="margin:0;color:#414141;font-size:13px;line-height:1.5;">${escape(detail)}</p>
    </td>
  </tr>`).join('');
  const quarterlyPanel = quarterlyNotes.length ? `
    <tr>
      <td class="taxea-content" style="padding:0 32px 22px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FDF8F8;border:1px solid #F0DADA;border-radius:6px;">
          <tr>
            <td style="padding:14px 16px;">
              <h2 style="margin:0 0 8px;font-size:15px;line-height:1.4;color:#9B1C1C;">${escape(quarterlyHeading)}</h2>
              ${quarterlyNotes.map(note => `<p style="margin:0 0 7px;color:#333333;font-size:14px;line-height:1.5;">${escape(note)}</p>`).join('')}
            </td>
          </tr>
        </table>
      </td>
    </tr>` : '';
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
              <h1 style="margin:0 0 14px;color:#1A1A1A;font-size:26px;line-height:1.2;font-weight:800;">${escape(heading)}</h1>
              <p style="margin:0 0 8px;color:#333333;font-size:15px;line-height:1.55;">${escape(greeting)}</p>
              <p style="margin:0;color:#333333;font-size:15px;line-height:1.55;">${escape(intro)}</p>
            </td>
          </tr>
          <tr>
            <td class="taxea-content" style="padding:8px 32px 22px;">
              <h2 style="margin:0 0 10px;font-size:15px;line-height:1.4;color:#9B1C1C;">Qué debes subir o revisar</h2>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #EBEBEB;border-radius:6px;">
                ${rows}
              </table>
            </td>
          </tr>
          ${quarterlyPanel}
          <tr>
            <td class="taxea-content" style="padding:0 32px 24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td bgcolor="#9B1C1C" style="background-color:#9B1C1C;border-radius:4px;">
                    <a href="${DOCUMENTS_URL}" style="display:inline-block;border:1px solid #9B1C1C;padding:11px 20px;mso-padding-alt:0;color:#FFFFFF;font-size:14px;line-height:1.5;font-weight:700;text-decoration:none;"><!--[if mso]>&emsp;<![endif]-->Subir documentación<!--[if mso]>&emsp;<![endif]--></a>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 0;color:#575757;font-size:13px;line-height:1.5;">${escape(access)}</p>
              <p style="margin:8px 0 0;color:#575757;font-size:13px;line-height:1.5;">${escape(calendar)}</p>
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
    documents.map(([title, detail]) => '• ' + title + '\n  ' + detail).join('\n\n'),
    ...(quarterlyNotes.length ? [quarterlyHeading, ...quarterlyNotes] : []),
    access, 'Subir documentación: ' + DOCUMENTS_URL, calendar,
    '¿Tienes alguna duda? ' + SUPPORT_EMAIL, 'Aviso automático de Taxea Portal.',
  ].join('\n\n');
  return { subject, html, text };
}
