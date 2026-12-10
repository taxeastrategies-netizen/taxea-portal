import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const userA = { id: 'qa-a', email: 'alex@example.invalid', role: 'user' };
const userB = { id: 'qa-b', email: 'other@example.invalid', role: 'user', data: { company_id: 'qa-company' } };
const colleague = { id: 'qa-colleague', email: 'colleague@example.invalid', role: 'user' };
const company = { id: 'qa-company', owner_email: userA.email, usuarios_autorizados: [colleague.email] };
const records = new Map(), events = new Map();
const calls = [];
const source = {
  url: 'https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740',
  extracto: 'El IVA y la regla de prorrata aparecen en este ejemplo sintético para comprobar el circuito de fuentes.',
};
const riskGuide = {
  url: 'https://www3.gobiernodecanarias.org/tributos/atc/w/faq-requerimientos-igic',
  extracto: 'Si recibe un requerimiento del IGIC, compruebe el motivo y el plazo antes de contestar.',
};
const regionalGuide = {
  url: 'https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025-deducciones-autonomicas/comunidad-autonoma-canarias/alquiler-vivienda-habitual.html',
  extracto: 'Los contribuyentes pueden aplicar la deducción por alquiler de su vivienda habitual si cumplen los requisitos del ejercicio.',
};
let actor = userA, found = [source], replaceAnswer = null, officialFetchCount = 0, reviewWrites = 0;
const qaBase44 = {
  auth: { me: async () => actor },
  asServiceRole: {
    entities: {
      Company: { get: async id => id === 'qa-company' ? company : null },
      AIRespuestaBase: { filter: async () => [] },
      AIUsageEvent: {
        filter: async filter => [...events.values()].filter(row => Object.entries(filter).every(([key, value]) => row[key] === value)),
        create: async row => {
          const id = 'event-' + events.size;
          events.set(id, { ...row, id });
          return events.get(id);
        },
        update: async (id, patch) => Object.assign(events.get(id), patch),
      },
      AIConsulta: {
        get: async id => records.get(id),
        create: async row => {
          const id = 'consulta-' + records.size;
          records.set(id, { ...row, id });
          return records.get(id);
        },
        updateMany: async (query, patch) => {
          const record = records.get(query.id);
          if (!record || record.revision_solicitada_en || record.company_id !== query.company_id ||
              record.solicitante_id !== query.solicitante_id) return { updated: 0 };
          Object.assign(record, patch.$set);
          reviewWrites++;
          return { updated: 1 };
        },
        update: async (id, patch) => Object.assign(records.get(id), patch),
      },
    },
    integrations: { Core: { InvokeLLM: async opts => {
      calls.push(opts);
      if (opts.add_context_from_internet) return { fuentes_usadas: found };
      return replaceAnswer ?? { respuesta: 'Orientación ficticia basada en el extracto de prueba.', respaldada: true, derivar_asesor: false };
    } } },
  },
};

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  assert.equal(opts.redirect, 'manual');
  const document = [source, riskGuide, regionalGuide].find(candidate => candidate.url === url);
  if (!document) return new Response(null, { status: 404 });
  if (document === source) officialFetchCount++;
  return new Response(`<html><body><main>${document.extracto}</main></body></html>`, { headers: { 'Content-Type': 'text/html' } });
};
globalThis.qaBase44 = qaBase44;
let handler;
globalThis.Deno = { serve: callback => { handler = callback; } };
async function loadFunction(name) {
  const { outputFiles } = await build({
    entryPoints: [`base44/functions/${name}/entry.ts`], bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{
      name: 'synthetic-sdk',
      setup(plugin) {
        plugin.onResolve({ filter: /^npm:@base44\/sdk@/ }, args => ({ path: args.path, namespace: 'test' }));
        plugin.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: 'export const createClientFromRequest = () => globalThis.qaBase44;',
        }));
      },
    }],
  });
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
  return handler;
}

const ask = await loadFunction('asistenteFiscal');
const rate = await loadFunction('valorarConsulta');
async function run(payload, target = ask) {
  const res = await target(new Request('https://taxea.invalid/function', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: 'qa-company', ...payload }),
  }));
  return { status: res.status, data: await res.json() };
}
try {
  actor = null;
  assert.equal((await run({ pregunta: '¿Qué es el IVA?' })).status, 401);
  actor = userB;
  assert.equal((await run({ pregunta: '¿Qué es el IVA?' })).status, 404);
  actor = { ...userA, data: { accountAccessStatus: 'suspended' } };
  assert.equal((await run({ pregunta: '¿Qué es el IVA?' })).status, 403);
  actor = userA;
  const privateQuery = await run({ pregunta: 'Consulta para cuenta pruebas@example.invalid' });
  assert.equal(privateQuery.data.consulta_id, undefined);
  assert.equal(calls.length, 0);
  assert.equal(records.size, 0);

  const valid = await run({ pregunta: '¿Qué es el IVA?', historial: [
    { rol: 'user', contenido: 'Mi NIF es X1234567L' },
    { rol: 'assistant', contenido: 'texto previo que se debe excluir' },
  ] });
  assert.equal(valid.status, 200);
  assert.equal(valid.data.impuesto_detectado, 'iva');
  assert.equal(valid.data.estado_evidencia, 'verificada');
  assert.deepEqual(valid.data.fuentes_usadas.map(item => item.url), [source.url]);
  assert.deepEqual(calls.map(call => [call.model, call.add_context_from_internet]), [
    ['gemini_3_8_flash', true], ['gpt_6_luna', false],
  ]);
  assert.ok(calls.every(call => !/X1234567L|texto previo|qa-company|alex@example/.test(call.prompt)));
  assert.equal(officialFetchCount, 2);
  const id = valid.data.consulta_id;
  assert.equal(records.get(id).solicitante_id, userA.id);
  assert.equal(records.get(id).estado, 'respondida');

  actor = colleague;
  assert.equal((await run({ action: 'request_review', consulta_id: id })).status, 404);
  assert.equal((await run({ consulta_id: id, valoracion: 'util' }, rate)).status, 404);
  actor = userB;
  assert.equal((await run({ consulta_id: id, valoracion: 'util' }, rate)).status, 404);
  actor = userA;
  assert.equal((await run({ consulta_id: id, tarea_creada: true }, rate)).status, 404);
  assert.equal((await run({ consulta_id: id, valoracion: 'util' }, rate)).status, 200);
  assert.equal(records.get(id).valoracion, 'util');
  await Promise.all([run({ action: 'request_review', consulta_id: id }), run({ action: 'request_review', consulta_id: id })])
    .then(results => results.forEach(result => assert.deepEqual(result.data, { ok: true, reviewRequested: true })));
  assert.equal(records.get(id).estado, 'derivada_asesor');
  assert.equal(reviewWrites, 1);

  found = [riskGuide];
  const risk = await run({ pregunta: '¿Cómo debo contestar un requerimiento del IGIC?' });
  assert.equal(risk.data.impuesto_detectado, 'igic');
  assert.equal(risk.data.nivel_riesgo, 'rojo');
  assert.equal(records.get(risk.data.consulta_id).estado, 'pendiente_revision');
  assert.doesNotMatch(risk.data.respuesta, /Orientación ficticia/);
  assert.equal((await run({ pregunta: '¿Qué es la prorrata?' })).status, 429);

  events.clear();
  found = [{ ...source, url: 'https://www.boe.es' }];
  const withoutEvidence = await run({ pregunta: '¿Qué es la prorrata?' });
  assert.equal(withoutEvidence.data.estado_evidencia, 'insuficiente');
  assert.deepEqual(withoutEvidence.data.fuentes_usadas, []);
  assert.equal(calls.length, 5);
  found = [source];
  replaceAnswer = { respuesta: 'Criterio sin respaldo.', respaldada: false };
  const partial = await run({ pregunta: '¿Qué es la prorrata?' });
  assert.equal(partial.data.estado_evidencia, 'verificada');
  assert.deepEqual(partial.data.fuentes_usadas.map(item => item.url), [source.url]);
  assert.ok(partial.data.respuesta.includes(source.extracto));
  assert.doesNotMatch(partial.data.respuesta, /Criterio sin respaldo/);
  assert.equal(calls.length, 7);

  events.clear();
  found = [];
  company.direccion_fiscal = 'Domicilio de prueba, 38001 Santa Cruz de Tenerife';
  company.regimen_fiscal = 'autonomo';
  const territorial = await run({ pregunta: '¿Qué deducción autonómica de alquiler de vivienda puedo ver para 2025?' });
  assert.equal(territorial.data.estado_evidencia, 'verificada');
  assert.equal(territorial.data.fuentes_usadas[0].url, regionalGuide.url);
  assert.equal(calls.at(-1).model, 'gpt_6_luna');
  assert.match(calls.at(-1).prompt, /territorio_orientativo":"Canarias"/);
  assert.ok(calls.every(call => !/38001|Domicilio de prueba|qa-company/.test(call.prompt)));

  const schema = JSON.parse(readFileSync('base44/entities/AIConsulta.jsonc', 'utf8'));
  assert.ok(Object.values(schema.rls).every(rule => rule.$or.every(route => ['admin', 'super_admin'].includes(route.user_condition.role))));
  const sidebar = readFileSync('src/components/layout/Sidebar.jsx', 'utf8');
  assert.match(sidebar, /label: 'Calendario y obligaciones'[^\n]*\n[^\n]*label: 'Asistente Fiscal IA'/i);
  console.log('Asistente Fiscal: acceso por empresa y autor, privacidad, búsqueda, contraste, revisión idempotente, valoraciones, cuota y menú verificados con datos ficticios.');
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.qaBase44;
  delete globalThis.Deno;
}
