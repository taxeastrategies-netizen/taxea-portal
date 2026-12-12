const ENCODER = new TextEncoder();
const AUDIENCE = 'taxea:portal:crm:onboardingPortalContracts:v1';
const OWNER_EMAIL_SCOPE = 'taxea:portal:owner-email-scope:v1';
const TIME_HEADER = 'x-taxea-bridge-time';
const SIGNATURE_HEADER = 'x-taxea-bridge-signature';
const MAX_SKEW_SECONDS = 45;
export const MAX_BRIDGE_REQUEST_BYTES = 8192;

function decodeBase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function bridgeKey(secret, usage) {
  if (typeof secret !== 'string' || !/^[A-Za-z0-9+/]{43}=$/u.test(secret)) {
    throw new Error('Clave compartida de contratos no disponible.');
  }
  const key = decodeBase64(secret);
  if (key.length !== 32) throw new Error('Formato de clave compartida no válido.');
  return crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function portalOwnerEmailScope(secret, taxId, email) {
  if (typeof taxId !== 'string' || !/^[A-Z0-9]{9}$/u.test(taxId) || typeof email !== 'string') return '';
  const address = email.normalize('NFC').trim().toLowerCase();
  if (address.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(address) || /[\x00-\x1f\x7f]/u.test(address)) return '';
  const input = ENCODER.encode(`${OWNER_EMAIL_SCOPE}\n${taxId}\n${address}`);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await bridgeKey(secret, 'sign'), input));
  return Array.from(mac, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function canonicalRequest(stamp, rawBody) {
  if (typeof rawBody !== 'string') throw new Error('Cuerpo de integración no válido.');
  const bytes = ENCODER.encode(rawBody);
  if (bytes.length > MAX_BRIDGE_REQUEST_BYTES) throw new Error('Solicitud de integración demasiado extensa.');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  return ENCODER.encode(`${AUDIENCE}\nPOST\n${stamp}\n${hex}`);
}

export async function signContractBridgeRequest(secret, rawBody, now = Date.now()) {
  const stamp = String(Math.floor(now / 1000));
  const mac = new Uint8Array(await crypto.subtle.sign(
    'HMAC', await bridgeKey(secret, 'sign'), await canonicalRequest(stamp, rawBody),
  ));
  return {
    [TIME_HEADER]: stamp,
    [SIGNATURE_HEADER]: btoa(String.fromCharCode(...mac)),
  };
}

export async function verifyContractBridgeRequest(secret, headers, rawBody, now = Date.now()) {
  try {
    const fields = new Headers(headers);
    const stamp = fields.get(TIME_HEADER);
    const signature = fields.get(SIGNATURE_HEADER);
    if (!/^\d{10}$/u.test(stamp || '') || !/^[A-Za-z0-9+/]{43}=$/u.test(signature || '')
      || Math.abs(Number(stamp) - Math.floor(now / 1000)) > MAX_SKEW_SECONDS) return false;
    return await crypto.subtle.verify(
      'HMAC', await bridgeKey(secret, 'verify'), decodeBase64(signature), await canonicalRequest(stamp, rawBody),
    );
  } catch {
    return false;
  }
}
