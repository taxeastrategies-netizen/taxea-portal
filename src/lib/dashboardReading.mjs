const MAX_RETRY_WAIT = 60_000;

function responseStatus(error) {
  return Number(error?.response?.status ?? error?.status ?? 0);
}

export function acceptsDashboardRetry(failures, error) {
  return failures === 0 && [0, 429, 500, 502, 503, 504].includes(responseStatus(error));
}

export function dashboardRetryWait(error, now = Date.now()) {
  const headers = error?.response?.headers ?? error?.headers;
  const retryAfter = headers?.get?.('retry-after') ?? headers?.['retry-after'];
  if (retryAfter != null && retryAfter !== '') {
    const seconds = Number(retryAfter);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - now;
    if (Number.isFinite(delay) && delay > 0) return Math.min(delay, MAX_RETRY_WAIT);
  }
  return responseStatus(error) === 429 ? 25_000 : 6_000;
}

export function dashboardReading(response, companyId, year, yearKey) {
  const data = response?.data ?? response;
  if (!data || data.error || data.companyId !== companyId || Number(data[yearKey]) !== year) {
    throw Object.assign(new Error('No hay una lectura válida para la empresa y el ejercicio seleccionados.'), { status: 422 });
  }
  return data;
}
