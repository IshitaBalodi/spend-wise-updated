const PBKDF2_ITERATIONS = 120_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
const PIN_REGEX = /^[0-9]{4}$/;
export const PIN_HASH_REGEX = /^pbkdf2_sha256\$[0-9]{5,6}\$[0-9a-f]{32}\$[0-9a-f]{64}$/;

export function isValidPinDigits(pin: string): boolean {
  return PIN_REGEX.test(pin);
}

export function isValidPinHash(hash: string): boolean {
  return PIN_HASH_REGEX.test(hash);
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(hex.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Secure cryptographic hashing is unavailable in this browser context.');
  }

  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    HASH_BITS,
  );

  return bytesToHex(new Uint8Array(derivedBits));
}

/**
 * Hashes a 4-digit PIN using PBKDF2-HMAC-SHA256 with a random 16-byte salt
 * and 120,000 iterations. Never stores or returns the plaintext PIN.
 */
export async function hashPin(pin: string): Promise<string> {
  if (!isValidPinDigits(pin)) {
    throw new Error('PIN must be exactly 4 digits.');
  }
  const saltBuffer = new ArrayBuffer(SALT_BYTES);
  const salt = new Uint8Array(saltBuffer);
  crypto.getRandomValues(salt);
  const derivedHex = await derivePbkdf2Hex(pin, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${derivedHex}`;
}

/**
 * Verifies a 4-digit PIN against a stored PBKDF2-HMAC-SHA256 hash
 * using constant-time comparison.
 */
export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  if (!isValidPinDigits(pin) || !isValidPinHash(storedHash)) {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 600_000) {
    return false;
  }

  const salt = hexToBytes(parts[2]);
  const expectedHex = parts[3];
  const candidateHex = await derivePbkdf2Hex(pin, salt, iterations);
  return constantTimeEqualHex(candidateHex, expectedHex);
}
