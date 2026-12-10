import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import { PublicDomainError, publicServiceFailure } from './publicServiceError.mjs';
import { fiscalActor, recordForActor, requireCompany, validId } from './assistantAccess.mjs';
import { trustedKnowledge } from './knowledgePolicy.mjs';
import { verifyOfficialFiscalSources } from './officialFiscalEvidence.mjs';
import { fiscalFallbackCandidates } from './officialFallbackSources.mjs';
import { deriveDetectorProfile } from '../../shared/fiscalDetector/profile.mjs';
import {
  answerSchema, buildAnswerPrompt, buildSearchPrompt, detectTax, exactProvisionEvidence, finalAnswer,
  needsAdvisor, partialOrientation, readProviderJson, REVIEW_MODEL, safeQuestion, sourceSchema, supplementalStatutes, WEB_MODEL,
} from './answerPolicy.mjs';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const advisorText = 'Esta consulta requiere revisar las circunstancias del caso. Para que Taxea pueda valorar la aplicación, indica el territorio, el ejercicio y el trámite o la operación de que se trata.';
const normalizeText = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[?¿]+/g, '');

async function changeReviewState(actor, body, dateTime) {
  const record = await recordForActor(actor, body.consulta_id, body.company_id);
  if (!record.revision_solicitada_en) {
    await actor.entities.AIConsulta.updateMany({
      id: record.id,
      company_id: body.company_id,
      solicitante_id: actor.user.id,
      revision_solicitada_en: { $in: [null, ''] },
    }, { $set: { estado: 'derivada_asesor', revision_solicitada_en: dateTime } });
    const updated = await recordForActor(actor, body.consulta_id, body.company_id);
    if (!updated.revision_solicitada_en) throw new PublicDomainError('No se pudo solicitar la revisión. Reintenta.', 409);
  }
  return json({ ok: true, reviewRequested: true });
}

async function internalAnswer(actor, question, now) {
  const records = await actor.entities.AIRespuestaBase
    .filter({ activa: true, aprobada: true }, '-approved_at', 100)
    .catch(() => []);
  const match = records.find(row => normalizeText(row.pregunta_tipo) === normalizeText(question));
  if (!match || match.nivel_riesgo !== 'verde' || !safeQuestion(match.respuesta) ||
      now - Date.parse(match.approved_at || '') > 90 * 86400000 ||
      Date.parse(match.approved_at || '') > now || !await trustedKnowledge(match)) return null;
  try {
    await actor.entities.AIRespuestaBase.update(match.id, { veces_usada: (match.veces_usada || 0) + 1 });
  } catch {
    // The popularity count does not affect the approval of an existing answer.
  }
  return {
    respuesta: match.respuesta,
    fuente: 'preaprobada',
    nivel_riesgo: 'verde',
    nivel_confianza: 'media',
    derivar_asesor: false,
    estado_evidencia: 'criterio_interno',
    fuentes_usadas: [],
  };
}

async function callModel(base44, actor, companyId, prompt, schema, model, dateTime) {
  const internetContext = model === WEB_MODEL;
  const minuteKey = dateTime.slice(0, 16);
  const dayKey = dateTime.slice(0, 10);
  const monthKey = dateTime.slice(0, 7);
  const userId = actor.user.id;
  const events = actor.entities.AIUsageEvent;
  const limits = actor.admin
    ? { minute: 20, day: 200, month: 2000, tokensDay: 500000 }
    : { minute: 4, day: 40, month: 300, tokensDay: 80000 };
  const counted = rows => (rows || []).filter(event => event.status !== 'blocked');
  const [minute, day, month] = await Promise.all([
    events.filter({ userId, minuteKey }, '-created_date', limits.minute + 1),
    events.filter({ userId, dayKey }, '-created_date', limits.day + 1),
    events.filter({ userId, monthKey }, '-created_date', limits.month + 1),
  ]).then(groups => groups.map(counted));
  const estimatedInputTokens = Math.max(1, Math.ceil(prompt.length / 4));
  const tokensUsedToday = day.reduce((sum, event) => sum + Number(event.estimatedInputTokens || 0), 0);
  if (minute.length >= limits.minute || day.length >= limits.day || month.length >= limits.month ||
      tokensUsedToday + estimatedInputTokens > limits.tokensDay) {
    throw new PublicDomainError('Has alcanzado el límite de consultas. Inténtalo más tarde.', 429);
  }

  const usage = await events.create({
    userId, userEmail: actor.user.email || '', companyId, minuteKey, dayKey, monthKey,
    requestId: crypto.randomUUID(), operation: 'fiscal_assistant', status: 'reserved',
    model, promptChars: prompt.length, estimatedInputTokens, internetContext, fileCount: 0,
  });
  let timer;
  try {
    const value = await Promise.race([
      base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt,
        model,
        add_context_from_internet: internetContext,
        response_json_schema: schema,
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('PROVIDER_TIMEOUT')), internetContext ? 15000 : 10000);
      }),
    ]);
    await events.update(usage.id, {
      status: 'success',
      estimatedOutputTokens: Math.ceil(JSON.stringify(value ?? '').length / 4),
      completedAt: new Date().toISOString(),
    }).catch(() => null);
    return readProviderJson(value);
  } catch (error) {
    await events.update(usage.id, {
      status: 'error',
      errorCode: error instanceof Error && error.message === 'PROVIDER_TIMEOUT' ? 'provider_timeout' : 'provider_or_internal_error',
      completedAt: new Date().toISOString(),
    }).catch(() => null);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fiscalTerritory(actor, company, companyId, question, date) {
  if (!company.id || !/auton[oó]mic|bonifica|deducc|deducir|mi (?:comunidad|regi[oó]n)|territorial/i.test(question)) return {};
  const profiles = await actor.entities.FiscalProfile?.filter({ company_id: companyId, active: true }, '-effectiveFrom', 30).catch(() => []);
  const currentYear = Number(date.slice(0, 4));
  const years = [...new Set(question.match(/\b20\d{2}\b/g) || [])].map(Number);
  const year = years.length === 1 && years[0] <= currentYear ? years[0] : currentYear;
  const profile = deriveDetectorProfile({ company, profiles: profiles || [], year, today: date });
  return profile.regionName ? { regionName: profile.regionName, regionCode: profile.region, tax: profile.tax } : {};
}

async function webAnswer(base44, actor, companyId, question, prior, dateTime, needsReview, sourceUrl, territory) {
  const date = dateTime.slice(0, 10);
  const statutes = supplementalStatutes(question);
  const officialFallbacks = fiscalFallbackCandidates(question, { currentYear: Number(date.slice(0, 4)), ...territory });
  const hinted = typeof sourceUrl === 'string' && sourceUrl.length <= 640 ? [{ url: sourceUrl }] : [];
  const exactStatutes = statutes.filter(statute => statute.url.includes('#'));
  const checks = {};
  const recordDiagnostic = code => {
    if (typeof code === 'string' && /^[a-z0-9_]{1,48}$/.test(code)) checks[code] = (checks[code] || 0) + 1;
  };
  let sources = officialFallbacks.length || hinted.length || exactStatutes.length
    ? await verifyOfficialFiscalSources([...hinted, ...exactStatutes], { question, officialFallbacks, onDiagnostic: recordDiagnostic })
    : [];
  let searchCandidateCount = 0;
  if (!sources.length) {
    const evidence = await callModel(base44, actor, companyId, buildSearchPrompt(question, prior, date, territory.regionName), sourceSchema, WEB_MODEL, dateTime);
    const candidates = Array.isArray(evidence?.fuentes_usadas) ? evidence.fuentes_usadas.slice(0, 5) : [];
    searchCandidateCount = candidates.length;
    sources = await verifyOfficialFiscalSources([...exactStatutes, ...candidates, ...statutes], {
      question, onDiagnostic: recordDiagnostic,
    });
  }
  const missing = [
    !/\b20\d{2}\b/.test(question) && 'ejercicio fiscal',
    !territory.regionName && !/canarias|ceuta|melilla|pen[ií]nsula|baleares|navarra|pa[ií]s vasco|madrid|catalu[nñ]|galicia/i.test(question) && 'territorio',
    detectTax(question) === 'general' && 'impuesto o trámite concreto',
  ].filter(Boolean);
  const fallback = {
    respuesta: missing.length
      ? 'Para localizar la norma aplicable, indica ' + missing.join(', ') + '. Puedes pedir a Taxea que revise la consulta.'
      : 'No he encontrado un documento oficial que resuelva la consulta con los datos indicados. Si conoces el modelo, artículo o régimen, añádelo para acotar la búsqueda.',
    nivel_riesgo: needsReview ? 'rojo' : 'amarillo',
    nivel_confianza: 'baja',
    fuente: 'ia_generada',
    derivar_asesor: true,
    estado_evidencia: 'insuficiente',
    fuentes_usadas: [],
  };
  if (!sources.length) {
    console.info('taxea_fiscal_evidence_missing', {
      searchCandidates: searchCandidateCount, knownCandidates: officialFallbacks.length + exactStatutes.length, checks,
    });
    return fallback;
  }
  const draft = await callModel(
    base44, actor, companyId, buildAnswerPrompt(question, prior, date, sources, needsReview, territory.regionName),
    answerSchema, REVIEW_MODEL, new Date().toISOString(),
  ).catch(error => {
    if (error instanceof PublicDomainError && error.status === 429) return null;
    throw error;
  });
  const reply = finalAnswer(draft);
  if (!reply) {
    const citation = exactProvisionEvidence(question, sources) || sources.find(source => source.curated) || sources[0];
    const partial = partialOrientation(citation);
    if (partial) {
      return {
        ...fallback,
        respuesta: partial,
        estado_evidencia: 'verificada',
        fuentes_usadas: [{ nombre: citation.nombre, url: citation.url, tipo: citation.tipo }],
      };
    }
    console.info('taxea_fiscal_answer_unconfirmed', { verifiedSources: sources.length });
    return fallback;
  }
  const review = needsReview || draft.derivar_asesor !== false;
  return {
    ...fallback,
    respuesta: needsReview ? (partialOrientation(sources[0]) || advisorText) : reply,
    nivel_riesgo: review ? 'rojo' : 'verde',
    nivel_confianza: review ? 'baja' : 'media',
    derivar_asesor: review,
    estado_evidencia: 'verificada',
    fuentes_usadas: sources.map(({ nombre, url, tipo }) => ({ nombre, url, tipo })),
  };
}

Deno.serve(async req => {
  try {
    if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);
    const base44 = createClientFromRequest(req);
    const actor = await fiscalActor(base44);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Consulta no válida.' }, 400);
    if (body.action && !['ask', 'request_review'].includes(body.action)) return json({ error: 'Acción no válida.' }, 400);
    const company = await requireCompany(actor, body.company_id, {
      fromDetector: body.context === 'detector_fiscal' && body.action !== 'request_review',
    });
    const dateTime = new Date().toISOString();
    if (body.action === 'request_review') return await changeReviewState(actor, body, dateTime);
    if (typeof body.pregunta !== 'string' || !body.pregunta.trim()) return json({ error: 'Escribe una pregunta.' }, 400);
    const history = body.historial ?? [];
    if (body.pregunta.length > 4000 || !Array.isArray(history) || history.length > 20) {
      return json({ error: 'La consulta supera el tamaño permitido.' }, 413);
    }

    const question = safeQuestion(body.pregunta);
    const date = dateTime.slice(0, 10);
    if (!question) return json({
      respuesta: 'Formula la pregunta sin nombres, documentos, NIF, correos, direcciones ni datos bancarios. Puedes indicar el territorio, el ejercicio, el régimen y el tipo de operación.',
      estado_evidencia: 'insuficiente',
      fecha_consulta: date,
      fuentes_usadas: [],
      nivel_riesgo: 'amarillo',
      derivar_asesor: false,
    });

    const prior = history.filter(message => message?.rol === 'user' && typeof message.contenido === 'string' &&
      message.contenido.length <= 4000).slice(-2).map(message => safeQuestion(message.contenido).slice(0, 320)).filter(Boolean);
    const scope = [question, ...prior].join(' ');
    const tax = detectTax(scope);
    const review = needsAdvisor(scope);
    const timeSensitive = /\b20\d{2}\b|\b(?:hoy|ahora|actual|vigente|nuevo|plazo|fecha|cu[aá]ndo)\b/i.test(question);
    const internal = !review && !timeSensitive && !prior.length
      ? await internalAnswer(actor, question, Date.parse(dateTime))
      : null;
    const sourceUrl = body.context === 'detector_fiscal' ? body.source_url : undefined;
    const territory = internal ? {} : await fiscalTerritory(actor, company, body.company_id, question, date);
    const result = internal || await webAnswer(base44, actor, body.company_id, question, prior, dateTime, review, sourceUrl, territory);
    const response = {
      ...result,
      fecha_consulta: date,
      impuesto_detectado: tax,
      etiquetas: [tax],
      sugerencias: [],
    };
    const saved = await actor.entities.AIConsulta.create({
      company_id: body.company_id,
      solicitante_id: actor.user.id,
      pregunta: question,
      respuesta: response.respuesta,
      impuesto_detectado: tax,
      nivel_riesgo: response.nivel_riesgo,
      fuente: response.fuente,
      estado: response.derivar_asesor ? 'pendiente_revision' : 'respondida',
      estado_evidencia: response.estado_evidencia,
      fuentes_usadas: response.fuentes_usadas,
      fecha_consulta: date,
      etiquetas: response.etiquetas,
      sesion_id: validId(body.sesion_id) ? body.sesion_id : crypto.randomUUID(),
      requiere_entrenamiento: response.nivel_confianza === 'baja',
    });
    return json({ ...response, consulta_id: saved.id });
  } catch (error) {
    return publicServiceFailure(error, 'asistenteFiscal');
  }
});
