import assert from 'node:assert/strict';
import {
  deliveryErrorMessage, modelReviewMessage, normalizeModelExtraction, readTaxModel, taxModelDelivery, uploadTaxModel,
} from '../src/lib/subidaModelos.mjs';

const reference = 'https://taxeaportal.com/private-document/asset-test-a';
const fixture = new File(['%PDF-1.4\n%%EOF'], 'justificante-ficticio.pdf');
const calls = [];
const api = {
  functions: {
    async invoke(name, body) {
      calls.push({ name, body });
      if (name === 'documentStorage') {
        return { data: { ok: true, assetId: 'asset-test-a', file_url: reference } };
      }
      return { data: { ok: true, eligible: true, company: { id: 'qa-company-a', name: 'Entidad de prueba' } } };
    },
  },
  controlledCore: {
    async InvokeLLM(options) {
      assert.deepEqual(options.file_urls, [reference]);
      assert.equal(options.prompt.includes(fixture.name), false);
      return {
        nif: '00000000T', nombre: 'Entidad de prueba', modelo: 'modelo_420_igic',
        periodo: 'T3', anio: 2026, fechaPresentacion: '2026-10-19',
        csv: 'TX2026QA001', justificante: true, confianza: 'alta',
      };
    },
  },
};

const staged = await uploadTaxModel(api, fixture);
assert.deepEqual(staged, { assetId: 'asset-test-a', reference });
assert.equal(calls[0].name, 'documentStorage');
assert.equal(calls[0].body.action, 'upload_staging');
assert.equal(calls[0].body.file.type, 'application/pdf');
await assert.rejects(uploadTaxModel(api, new File(['no es pdf'], 'invoice.pdf')), /PDF válido/);
await assert.rejects(uploadTaxModel(api, new File(['%PDF-1.4'], 'invoice.png')), /Selecciona un PDF/);
await assert.rejects(readTaxModel(api, 'https://files.example.invalid/archivo.pdf'), /área privada/);

const result = await readTaxModel(api, reference);
assert.equal(result.confidence, 'alta');
assert.equal(result.extraction.modelo, '420');
assert.equal(result.extraction.periodo, '3T');
assert.equal(result.extraction.anio, '2026');
assert.equal(normalizeModelExtraction({ justificante: 'true', periodo: 'anual' }).justificante, false);
assert.equal(normalizeModelExtraction({ periodo: 'anual' }).periodo, '0A');
assert.equal(normalizeModelExtraction({ periodo: 'Q2' }).periodo, '2T');
assert.equal(normalizeModelExtraction({ numeroJustificante: '4200000000001' }).numeroJustificante, '4200000000001');
const match = await taxModelDelivery(api, { action: 'inspect', assetId: staged.assetId, extraction: result.extraction });
assert.equal(match.company.id, 'qa-company-a');

const wrongReference = { functions: { invoke: async () => ({ ok: true, assetId: 'asset-test-b', file_url: reference }) } };
await assert.rejects(uploadTaxModel(wrongReference, fixture), /subida privada/);
const unavailable = { functions: { invoke: async () => ({ ok: false, error: 'Sin autorización' }) } };
await assert.rejects(taxModelDelivery(unavailable, { action: 'publish' }), /Sin autorización/);
assert.equal(deliveryErrorMessage({ response: { data: { error: 'Límite de OCR' } } }, 'Error'), 'Límite de OCR');
assert.equal(deliveryErrorMessage(new Error('Request failed with status code 502'), 'Error'), 'Error');
assert.match(modelReviewMessage('DUPLICATE_NIF'), /varias empresas/);
assert.match(modelReviewMessage('NAME_MISMATCH'), /titular del justificante/);
assert.equal(modelReviewMessage('INTERNAL_ERROR', 'Revisa el justificante.'), 'Revisa el justificante.');

console.log('Subida Modelos: PDF válido, almacenamiento privado, OCR en formato lista y revisión comprobados con servicios simulados.');
