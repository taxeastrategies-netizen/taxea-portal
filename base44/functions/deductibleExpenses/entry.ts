import { createClientFromRequest } from 'npm:@base44/sdk@0.8.53';
import { handleDeductibleExpenses, httpStatus } from './handler.mjs';

export default async function (request: Request): Promise<Response> {
  try {
    return await handleDeductibleExpenses({ request, makeClient: createClientFromRequest });
  } catch (error) {
    const reference = crypto.randomUUID();
    const status = httpStatus(error) || 500;
    console.error('expense_guide_request_failed', { reference, status });
    if (status === 429) {
      return Response.json({
        ok: false,
        error: 'El servicio está recibiendo demasiadas peticiones. Espera unos segundos y vuelve a intentarlo.',
      }, { status: 429, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '3' } });
    }
    return Response.json({
      ok: false,
      error: 'No se pudo cargar la guía de gastos. Reintenta en unos minutos.',
      reference,
    }, { status: 500, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
