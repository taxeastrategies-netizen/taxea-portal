const ENVELOPE_PREFIX = 'TAXEA-ARCHIVE-1\n';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const FORMATS = {
  word: ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  pdf: ['.pdf', 'application/pdf'],
};

function base64(value) {
  if (typeof value !== 'string' || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
    throw new Error('No se pudo verificar el archivo privado.');
  }
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function loadEnvelope(url, size, signal) {
  const response = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal });
  if (!response.ok || !response.body) throw new Error('El original ya no está disponible. Intenta descargarlo de nuevo.');
  const expected = ENVELOPE_PREFIX.length + 4 * Math.ceil((size + IV_LENGTH + TAG_LENGTH) / 3);
  const bytes = new Uint8Array(expected);
  const reader = response.body.getReader();
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > expected) throw new Error('El archivo privado tiene un tamaño inesperado.');
      bytes.set(value, length);
      length += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (length !== expected) throw new Error('El archivo privado está incompleto.');
  const envelope = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (!envelope.startsWith(ENVELOPE_PREFIX)) throw new Error('El formato de archivo privado no es válido.');
  const packed = base64(envelope.slice(ENVELOPE_PREFIX.length));
  if (packed.length !== size + IV_LENGTH + TAG_LENGTH) throw new Error('El archivo privado está incompleto.');
  return packed;
}

export async function recoverPortalContract(grant, format, signal) {
  const family = FORMATS[format];
  if (!family || grant.format !== format) throw new Error('Formato no disponible.');
  const [extension, type] = family;
  const { signedUrl, name, size, sha256, key: encodedKey, requestId, archiveContext } = grant;
  const url = new URL(signedUrl);
  if (url.origin !== 'https://media.base44.com' || !url.pathname.startsWith('/files/private/6a2b2f4f37eff72355967f1a/') ||
      typeof name !== 'string' || !name.toLowerCase().endsWith(extension) || /[/\\]/u.test(name) ||
      !Number.isSafeInteger(size) || size < 1 || size > MAX_FILE_BYTES || !/^[a-f0-9]{64}$/u.test(sha256 || '') ||
      !requestId || !archiveContext) throw new Error('El original no está disponible.');
  const rawKey = base64(encodedKey);
  if (rawKey.length !== 32) throw new Error('No se pudo verificar el archivo privado.');
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  const packed = await loadEnvelope(url, size, signal);
  const additionalData = new TextEncoder().encode(`onboarding:v1:${requestId}:${archiveContext}:${format}`);
  const original = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: packed.subarray(0, IV_LENGTH), additionalData, tagLength: TAG_LENGTH * 8,
  }, key, packed.subarray(IV_LENGTH));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', original));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (original.byteLength !== size || hex !== sha256) throw new Error('El archivo privado no coincide con el original.');
  signal?.throwIfAborted();
  return { blob: new Blob([original], { type }), name };
}

export function savePortalContract({ blob, name }) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  try { anchor.click(); }
  finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
