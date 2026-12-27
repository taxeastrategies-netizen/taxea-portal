import { activeCompanyUsers, canaryDate, getMonthlyReminder, getReminderRecipient, normalizeMailbox } from './domain.mjs';
import { monthlyReminderEmail } from './email.mjs';

const DEMO_COMPANY = 'TAXEA QA RECORDATORIOS DOCUMENTACIÓN';
const DEMO_MAILBOX = 'taxeastrategies+qa-recc-2026@gmail.com';
const CONFIG_KEY = 'document_reminders';
const OCR_PATH = '/tax-accounting/lector-gastos';
const BATCH_SIZE = 12;
const notificationActions = new Set(['list_notifications', 'mark_notification_read', 'delete_notification']);
const allowedId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const emailKey = value => String(value ?? '').trim().toLowerCase();
const adminRoles = new Set(['admin', 'super_admin']);
const unavailable = new Set(['eliminado','bloqueado','suspendido','inactivo','pendiente','deleted','disabled','blocked','suspended','inactive','pending']);
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });
const failed = (error, status, code) => json({ ok: false, error, ...(code ? { code } : {}) }, status);
export const httpStatus = error => Number(error?.response?.status ?? error?.status ?? 0);

async function retryRead(operation) {
  for (const delay of [400, 1100, 2300]) {
    try { return await operation(); }
    catch (error) {
      if (httpStatus(error) !== 429) throw error;
      const wrapper = error?.response?.headers ?? error?.headers;
      const seconds = Number(wrapper?.get?.('retry-after') ?? wrapper?.['retry-after']);
      const serverDelay = Number.isFinite(seconds) ? Math.min(seconds * 1000, 8000) : 0;
      await new Promise(resolve => setTimeout(resolve, Math.max(delay, serverDelay) + Math.floor(Math.random() * 160)));
    }
  }
  return operation();
}

function isDisabled(actor) {
  return [actor, actor?.data].some(part => part && (part.is_deleted === true || part.isPortalActive === false ||
    unavailable.has(emailKey(part.status)) || unavailable.has(emailKey(part.accountAccessStatus))));
}

function isDemoCompany(company) {
  return company?.activa === true && company.razon_social === DEMO_COMPANY &&
    emailKey(company.owner_email) === DEMO_MAILBOX && getReminderRecipient(company) === DEMO_MAILBOX;
}

function isSynthetic(company) {
  return /^taxea\s+(qa|prueba)\b/i.test(company?.razon_social || '') ||
    /^(taxeastrategies\+qa(?:[-+.]|@)|.*@example\.(?:test|invalid)$)/i.test(emailKey(company?.owner_email));
}

async function optionalRecord(entity, id) {
  try { return await retryRead(() => entity.get(id)); }
  catch (error) {
    if (httpStatus(error) === 404) return null;
    throw error;
  }
}

function withCompanyLock(entities, companyId, clock, work) {
  return withLease(entities.Company, companyId, 'documentation_lock_token', 'documentation_lock_until', 120000, clock, work);
}

async function withLease(entity, id, key, until, ttl, clock, work) {
  const token = crypto.randomUUID();
  const acquired = await entity.updateMany({ id, $or: [{ [key]: { $in: [null, ''] } }, { [until]: { $lte: clock() } }] },
    { $set: { [key]: token, [until]: clock() + ttl } });
  if (Number(acquired?.updated) !== 1) return null;
  try { return await work(); }
  finally {
    await entity.updateMany({ id, [key]: token }, { $set: { [key]: '', [until]: 0 } }).catch(() => {});
  }
}

async function getConfig(entities) {
  const configs = await retryRead(() => entities.MonthlyDocumentReminderSettings.filter({ key: CONFIG_KEY }, 'id', 2));
  return configs.length === 1 ? configs[0] : null;
}

function regularEnabled(config, today) {
  const start = canaryDate(config?.starts_on ?? null);
  return config?.enabled === true && start !== null && today >= start;
}

function isProfileTest(config, company, user, today) {
  const start = canaryDate(config?.starts_on ?? null);
  const recipient = normalizeMailbox(config?.test_recipient);
  return Boolean(start && today < start && company?.id === config.test_company_id &&
    user?.id === config.test_user_id && recipient && recipient === getReminderRecipient(company) &&
    normalizeMailbox(company.owner_email) === normalizeMailbox(user.email));
}

async function selectedCompanyId(entities, user) {
  if (!allowedId(user?.id) || user.role !== 'user' || isDisabled(user)) return '';
  const assigned = [user.company_id, user.data?.company_id].filter(Boolean);
  if (assigned.length) return allowedId(assigned[0]) && assigned.every(id => id === assigned[0]) ? assigned[0] : '';

  // Legacy client profiles can have no saved selection. Use the same ownership
  // boundary as the portal, but stop if there is more than one active company.
  const mailbox = normalizeMailbox(user.email);
  if (!mailbox) return '';
  const candidates = await retryRead(() => entities.Company.filter({
    owner_email: { $in: [...new Set([user.email, mailbox])] }, activa: { $ne: false },
  }, 'id', 3));
  const matches = candidates.filter(company => company.activa !== false && normalizeMailbox(company.owner_email) === mailbox);
  return matches.length === 1 && allowedId(matches[0].id) ? matches[0].id : '';
}

async function eligibleCompanyUsers(entities, company, users) {
  const members = [];
  for (const user of users) {
    if (await selectedCompanyId(entities, user) === company.id) {
      // This projection only evaluates the existing permission. It does not change the user's company.
      members.push({ ...user, company_id: company.id });
    }
  }
  return activeCompanyUsers(company, members);
}

async function reviewedProfile(entities, companyId, today) {
  const rows = await retryRead(() => entities.FiscalProfile.filter({ company_id: companyId, active: true, profileStatus: 'validado_asesor' }, '-effectiveFrom', 20));
  return rows.find(row => row.company_id === companyId &&
    (!row.effectiveFrom || row.effectiveFrom <= today) && (!row.fiscalYear || Number(row.fiscalYear) === Number(today.slice(0, 4))));
}

const stateKey = reminder => (reminder.emailOnly ? 'profile-email-test:' : reminder.profileDemo ? 'profile-test:' : reminder.demo ? 'demo:' : '') + reminder.period;

async function findState(entities, companyId, period) {
  const key = { company_id: companyId, period_key: period };
  const existing = await retryRead(() => entities.MonthlyDocumentReminder.filter(key, 'id', 2));
  if (existing.length > 1) throw Error('Duplicate reminder state');
  return existing[0] ?? null;
}

async function reminderState(entities, company, reminder) {
  const key = stateKey(reminder);
  return await findState(entities, company.id, key) ?? await entities.MonthlyDocumentReminder.create({
    company_id: company.id, period_key: key,
    kind: reminder.emailOnly ? 'profile_email_test' : reminder.profileDemo ? 'profile_demo' : reminder.demo ? 'demo' : 'regular',
    reminder, email_status: 'pending', popup_user_ids: [], notification_user_ids: [],
  });
}

function notificationMessage(reminder) {
  const lines = [
    'Sube las facturas recibidas y registra o emite las facturas pendientes de ' + reminder.monthLabel + '.',
  ];
  if (reminder.includeBank) lines.push('Revisa la sincronización de Tesorería o sube los extractos bancarios del mes.');
  if (reminder.quarterLabel) {
    lines.push('Cierre interno del ' + reminder.quarterLabel + ': se trabajará con lo recibido hasta el ' +
      displayDay(reminder.reviewCutoff) + ' incluido.');
    lines.push('Objetivo de Taxea: confeccionar y presentar los modelos antes del ' + displayDay(reminder.target) +
      '. Consulta los plazos oficiales en Calendario y obligaciones.');
  }
  return lines.join(' ');
}

const displayDay = date => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  .format(new Date(date + 'T12:00:00Z'));

async function ensureNotification(entities, company, user, state, reminder) {
  const notified = state.notification_user_ids ?? [];
  if (notified.includes(user.id)) return;
  const key = { company_id: company.id, destinatario_email: user.email, monthly_document_reminder_key: stateKey(reminder) };
  const prior = await retryRead(() => entities.Notification.filter(key, 'id', 1));
  if (!prior.length) {
    await entities.Notification.create({
      ...key,
      titulo: (reminder.demo ? '[PRUEBA] ' : '') + 'Documentación de ' + reminder.monthLabel,
      mensaje: notificationMessage(reminder), tipo: 'aviso', leida: false, url_referencia: OCR_PATH,
    });
  }
  const recipients = [...notified, user.id];
  await entities.MonthlyDocumentReminder.update(state.id, { notification_user_ids: recipients });
  state.notification_user_ids = recipients;
}

async function companyNotifications(entities, user, company, action, id) {
  if (!(await eligibleCompanyUsers(entities, company, [user])).length) {
    return failed('Empresa no disponible.', 404);
  }
  const scope = { company_id: company.id, destinatario_email: user.email };
  if (action === 'list_notifications') {
    const records = await retryRead(() => entities.Notification.filter(scope, '-created_date', 100));
    const notifications = records.filter(row => row.company_id === company.id && row.destinatario_email === user.email)
      .map(({ id, titulo, mensaje, tipo, leida, url_referencia, created_date }) =>
        ({ id, titulo, mensaje, tipo, leida, url_referencia, created_date }));
    return json({ ok: true, companyId: company.id, notifications });
  }
  if (!allowedId(id)) return failed('Notificación no válida.', 400);
  const query = { ...scope, id };
  const records = await retryRead(() => entities.Notification.filter(query, 'id', 1));
  if (!records.some(row => row.id === id && row.company_id === company.id && row.destinatario_email === user.email)) {
    return failed('Notificación no disponible.', 404);
  }
  if (action === 'mark_notification_read') {
    await entities.Notification.updateMany(query, { $set: { leida: true } });
  } else {
    await entities.Notification.deleteMany(query);
  }
  return json({ ok: true, companyId: company.id });
}

async function deliverMail(entities, company, state, reminder, send, clock) {
  const prior = state.email_status;
  if (prior === 'sent') return 'already_sent';
  if (['reserved', 'uncertain', 'rejected'].includes(prior)) return prior;
  const to = getReminderRecipient(company);
  if (!to) return 'no_email';
  const message = monthlyReminderEmail(company.razon_social || company.nombre_comercial || 'Empresa', reminder);
  await entities.MonthlyDocumentReminder.update(state.id, { email_status: 'reserved', email_requested_at: new Date(clock()).toISOString() });
  let receipt;
  try {
    receipt = await send({ to, subject: message.subject, html: message.html, text: message.text }, `taxea-document-reminder/${company.id}/${stateKey(reminder)}`);
    if (receipt?.error || receipt?.success === false) {
      const error = Error('Provider rejected reminder');
      Object.assign(error, { status: 422 });
      throw error;
    }
  } catch (error) {
    const status = httpStatus(error);
    const retryable = status === 429 || error?.code === 'reminder_mail_not_configured';
    const next = retryable ? 'pending' : status >= 400 && status < 500 && status !== 408 ? 'rejected' : 'uncertain';
    await entities.MonthlyDocumentReminder.update(state.id, { email_status: next }).catch(() => {});
    return next;
  }
  await entities.MonthlyDocumentReminder.update(state.id, {
    email_status: 'sent', email_completed_at: new Date(clock()).toISOString(),
    ...(allowedId(receipt?.providerId) ? { email_provider_id: receipt.providerId } : {}),
  }).catch(() => {});
  return 'sent';
}

async function dispatchCompany(entities, company, users, reminder, send, clock) {
  return withCompanyLock(entities, company.id, clock, async () => {
    // Re-read the destination and current membership under the lease before external delivery.
    const current = await optionalRecord(entities.Company, company.id);
    if (!current || (reminder.demo && !reminder.profileDemo ? !isDemoCompany(current) : isSynthetic(current))) return 'not_eligible';
    if (reminder.includeBank && (current.regimen_fiscal !== company.regimen_fiscal || current.nif_cif !== company.nif_cif)) return 'pending';
    const ids = [...new Set(users.map(user => user.id))];
    const persisted = await retryRead(() => entities.User.filter({ id: { $in: ids } }, 'id', ids.length + 1));
    const clients = await eligibleCompanyUsers(entities, current, persisted);
    if (!clients.length) return 'not_eligible';
    if (reminder.profileDemo) {
      const config = await getConfig(entities);
      if (clients.length !== 1 || !isProfileTest(config, current, clients[0], canaryDate(new Date(clock())))) return 'not_eligible';
    }
    const state = await reminderState(entities, current, reminder);
    if (!reminder.emailOnly) {
      for (const user of clients) await ensureNotification(entities, current, user, state, reminder);
    }
    return deliverMail(entities, current, state, reminder, send, clock);
  });
}

function demoDay(today) {
  const [year, month] = today.split('-').map(Number);
  const nextQuarter = Math.floor((month - 1) / 3) * 3 + 4;
  const date = new Date(Date.UTC(year, nextQuarter - 1, 3, 10));
  return canaryDate(date);
}

async function claimPopup(entities, user, company, today, clock) {
  if (!(await eligibleCompanyUsers(entities, company, [user])).length) return failed('Empresa no disponible.', 404);
  let reminder = null;
  const empty = () => json({ ok: true, companyId: company.id, reminder: null });
  if (isDemoCompany(company)) {
    const demos = await retryRead(() => entities.MonthlyDocumentReminder.filter({ company_id: company.id, kind: 'demo' }, '-created_date', 1));
    if (demos[0]?.popup_user_ids?.includes(user.id)) return empty();
    reminder = demos[0]?.reminder ?? null;
  } else if (!isSynthetic(company)) {
    const config = await getConfig(entities);
    if (isProfileTest(config, company, user, today)) {
      const demo = getMonthlyReminder(config.starts_on, company, null);
      if (!demo) return empty();
      const row = await findState(entities, company.id, stateKey({ ...demo, profileDemo: true }));
      if (row?.popup_user_ids?.includes(user.id)) return empty();
      reminder = row?.reminder ?? null;
    } else if (Number(today.slice(-2)) >= 3 && regularEnabled(config, today)) {
      const period = getMonthlyReminder(today, company, null)?.period;
      if (!period || (await findState(entities, company.id, period))?.popup_user_ids?.includes(user.id)) return empty();
      const profile = await reviewedProfile(entities, company.id, today);
      reminder = getMonthlyReminder(today, company, profile);
    }
  }
  if (!reminder) return empty();
  const result = await withCompanyLock(entities, company.id, clock, async () => {
    const state = await reminderState(entities, company, reminder);
    const seen = state.popup_user_ids ?? [];
    if (seen.includes(user.id)) return { reminder: null };
    await ensureNotification(entities, company, user, state, reminder);
    await entities.MonthlyDocumentReminder.update(state.id, { popup_user_ids: [...seen, user.id] });
    return { reminder };
  });
  if (!result) return failed('El aviso se está actualizando.', 409, 'delivery_busy');
  return json({ ok: true, companyId: company.id, reminder: result.reminder });
}

async function runSweep(entities, today, clock, send) {
  const config = await getConfig(entities);
  const day = Number(today.slice(-2));
  if (!regularEnabled(config, today) || day < 3 || day > 8) return json({ ok: true, state: 'paused_or_outside_window' });
  const run = await withLease(entities.MonthlyDocumentReminderSettings, config.id, 'lock_token', 'lock_until', 180000, clock, async () => {
    const current = await optionalRecord(entities.MonthlyDocumentReminderSettings, config.id);
    if (!regularEnabled(current, today)) return { state: 'paused' };
    const sameDay = current.batch_date === today;
    if (sameDay && current.complete === true) return { state: 'done' };
    const cursor = sameDay ? current.batch_cursor : '';
    const assigned = await retryRead(() => entities.User.filter({ role: 'user', ...(cursor ? { id: { $gt: cursor } } : {}) }, 'id', BATCH_SIZE));
    const groups = new Map();
    for (const user of assigned) {
      const companyId = await selectedCompanyId(entities, user);
      if (!allowedId(companyId)) continue;
      if (!groups.has(companyId)) groups.set(companyId, []);
      groups.get(companyId).push(user);
    }
    const counts = { seen: assigned.length, sent: 0, pending: 0, unavailable: 0 };
    for (const [companyId, users] of groups) {
      try {
        const company = await optionalRecord(entities.Company, companyId);
        if (!company || isSynthetic(company) || !(await eligibleCompanyUsers(entities, company, users)).length) continue;
        const profile = await reviewedProfile(entities, companyId, today);
        const reminder = getMonthlyReminder(today, company, profile);
        if (!reminder) continue;
        const status = await dispatchCompany(entities, company, users, reminder, send, clock);
        if (status === 'sent') counts.sent++;
        if (status === 'pending' || status === null) counts.pending++;
        if (['uncertain', 'rejected', 'reserved', 'no_email'].includes(status)) counts.unavailable++;
      } catch {
        counts.pending++;
      }
    }
    const complete = assigned.length < BATCH_SIZE;
    await entities.MonthlyDocumentReminderSettings.update(config.id, {
      batch_date: today, batch_cursor: assigned.at(-1)?.id || cursor || '', complete,
    });
    return { state: complete ? 'done' : 'continue', counts };
  });
  return json({ ok: true, ...(run ?? { state: 'running' }) });
}

export async function handleMonthlyDocumentReminders({ request, makeClient, clock = Date.now, sendEmail: send }) {
  if (request.method !== 'POST') return failed('Método no permitido.', 405);
  const sdk = makeClient(request);
  const actor = await retryRead(() => sdk.auth.me()).catch(error => {
    if (httpStatus(error) === 401 || httpStatus(error) === 403) return null;
    throw error;
  });
  if (!allowedId(actor?.id) || isDisabled(actor)) return failed('Inicia sesión.', 401);
  const body = await request.json().catch(() => null);
  const notificationAction = notificationActions.has(body?.action);
  const profileTestAction = ['profile_demo', 'profile_email_test'].includes(body?.action);
  if (!notificationAction && !profileTestAction && !['claim_popup', 'demo', 'scheduled_dispatch'].includes(body?.action)) return failed('Solicitud no válida.', 400);
  const { entities } = sdk.asServiceRole;
  const currentUser = await optionalRecord(entities.User, actor.id);
  const today = canaryDate(new Date(clock()));
  if (body.action === 'scheduled_dispatch') {
    const virtual = !currentUser && actor.is_service === true && /^service\+[a-f0-9-]+@no-reply\.base44\.com$/i.test(actor.email || '');
    // Base44 manual workflow runs may execute under the operator's app user.
    // Re-check the stored role and apply the same start date and delivery gates.
    const operator = currentUser?.id === actor.id && adminRoles.has(currentUser.role) && !isDisabled(currentUser) &&
      normalizeMailbox(currentUser.email) && normalizeMailbox(currentUser.email) === normalizeMailbox(actor.email);
    if (!virtual && !operator) {
      console.info('monthly_reminder_dispatch_denied', { registered: Boolean(currentUser), service: actor.is_service === true });
      return failed('La automatización requiere un operador autorizado.', 403);
    }
    return runSweep(entities, today, clock, send);
  }
  if (!currentUser || currentUser.id !== actor.id || isDisabled(currentUser) ||
      emailKey(currentUser.email) !== emailKey(actor.email) || !allowedId(body.companyId)) return failed('Acceso no disponible.', 403);
  if ((profileTestAction || body.action === 'demo') && !adminRoles.has(currentUser.role)) return failed('Prueba reservada a administración.', 403);
  if ((notificationAction || body.action === 'claim_popup') && currentUser.role !== 'user') return failed('Aviso reservado a la cuenta de cliente.', 403);

  const company = await optionalRecord(entities.Company, body.companyId);
  if (!company || company.id !== body.companyId || company.activa === false) return failed('Empresa no disponible.', 404);
  if (notificationAction) return companyNotifications(entities, currentUser, company, body.action, body.notificationId);
  if (body.action === 'claim_popup') return claimPopup(entities, currentUser, company, today, clock);
  if (profileTestAction) {
    const config = await getConfig(entities);
    if (!allowedId(config?.test_user_id) || normalizeMailbox(config.test_recipient) !== normalizeMailbox(currentUser.email)) {
      return failed('Perfil de prueba no autorizado.', 403);
    }
    const testUser = await optionalRecord(entities.User, config.test_user_id);
    if (!isProfileTest(config, company, testUser, today) || !(await eligibleCompanyUsers(entities, company, [testUser])).length) {
      return failed('Perfil de prueba no autorizado.', 403);
    }
    const profile = await reviewedProfile(entities, company.id, today);
    const reminder = getMonthlyReminder(config.starts_on, company, profile);
    if (!reminder) return failed('La fecha de prueba no está disponible.', 422);
    const delivery = await dispatchCompany(entities, company, [testUser], {
      ...reminder, demo: true, profileDemo: true, emailOnly: body.action === 'profile_email_test',
    }, send, clock);
    if (!delivery) return failed('Ya hay una prueba en curso.', 409, 'delivery_busy');
    return json({ ok: true, delivery, period: reminder.period, includeBank: reminder.includeBank });
  }
  if (!isDemoCompany(company)) return failed('La prueba solo está disponible para la empresa ficticia autorizada.', 403);
  const clients = await retryRead(() => entities.User.filter({ email: DEMO_MAILBOX }, 'id', 2));
  if (clients.length !== 1 || !activeCompanyUsers(company, clients).length || normalizeMailbox(company.email) !== DEMO_MAILBOX) {
    return failed('La cuenta ficticia no está vinculada a la empresa de prueba.', 409);
  }
  const reminder = getMonthlyReminder(demoDay(today), company, null);
  if (!reminder || !reminder.includeBank) return failed('La empresa ficticia necesita un encuadramiento mercantil.', 422);
  const delivery = await dispatchCompany(entities, company, clients, { ...reminder, demo: true }, send, clock);
  if (!delivery) return failed('Ya hay una prueba en curso.', 409, 'delivery_busy');
  return json({ ok: true, delivery, period: reminder.period });
}
