const PBKDF2_ITERATIONS = 100_000;
const APP_CRYPTO_PEPPER = 'SavdoFlow::v2::SecureLocalStorage::2026';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(hashBuffer));
  }
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
}

async function pbkdf2Hex(password: string, salt: Uint8Array): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBuffer = new Uint8Array(salt).buffer;
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function hashPassword(password: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const derived = await pbkdf2Hex(password, salt);
    return `pbkdf2$${bytesToHex(salt)}$${derived}`;
  }
  return sha256Hex(password);
}

export async function verifyPassword(password: string, expectedHash: string): Promise<boolean> {
  if (expectedHash.startsWith('pbkdf2$')) {
    const parts = expectedHash.split('$');
    if (parts.length !== 3 || typeof crypto === 'undefined' || !crypto.subtle) return false;
    const salt = hexToBytes(parts[1]);
    const derived = await pbkdf2Hex(password, salt);
    // Constant-time-style comparison
    if (derived.length !== parts[2].length) return false;
    let diff = 0;
    for (let i = 0; i < derived.length; i++) {
      diff |= derived.charCodeAt(i) ^ parts[2].charCodeAt(i);
    }
    return diff === 0;
  }
  const legacy = await sha256Hex(password);
  return legacy === expectedHash;
}

async function getStorageAesKey(): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const originSeed =
    typeof window !== 'undefined' ? window.location.origin : 'savdoflow-offline';
  const rawHash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${APP_CRYPTO_PEPPER}::${originSeed}`)
  );
  return crypto.subtle.importKey('raw', rawHash, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptText(plain: string): Promise<string> {
  try {
    const key = await getStorageAesKey();
    if (!key) return plain;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plain);
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    return `aes1$${bytesToBase64(iv)}$${bytesToBase64(new Uint8Array(cipherBuf))}`;
  } catch {
    return plain;
  }
}

export async function decryptText(cipher: string): Promise<string | null> {
  if (!cipher.startsWith('aes1$')) return cipher;
  try {
    const key = await getStorageAesKey();
    if (!key) return null;
    const parts = cipher.split('$');
    if (parts.length !== 3) return null;
    const iv = new Uint8Array(base64ToBytes(parts[1]));
    const data = new Uint8Array(base64ToBytes(parts[2]));
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

export function encodeProtectedBlob(plain: string): string {
  try {
    const bytes = new TextEncoder().encode(plain);
    const key = new TextEncoder().encode(APP_CRYPTO_PEPPER);
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      out[i] = bytes[i] ^ key[i % key.length];
    }
    return `sf1$${bytesToBase64(out)}`;
  } catch {
    return plain;
  }
}

export function decodeProtectedBlob(encoded: string): string | null {
  if (!encoded.startsWith('sf1$')) return encoded;
  try {
    const raw = base64ToBytes(encoded.slice(4));
    const key = new TextEncoder().encode(APP_CRYPTO_PEPPER);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      out[i] = raw[i] ^ key[i % key.length];
    }
    return new TextDecoder().decode(out);
  } catch {
    return null;
  }
}
