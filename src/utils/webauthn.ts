export interface BiometricEnrollmentResult {
  credentialId: string;
  publicKey: string;
  publicKeyAlg: number;
  deviceLabel: string;
}

export interface BiometricSupportInfo {
  supported: boolean;
  platformAvailable: boolean;
  label: string;
  reason?: string;
}

export const BIOMETRIC_ID_REGEX = /^[A-Za-z0-9_-]{16,512}$/;
export const BIOMETRIC_PUBKEY_REGEX = /^[A-Za-z0-9_-]{32,1024}$/;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64Url.length + 3) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Converts an ASN.1 DER encoded ECDSA signature (returned by WebAuthn authenticators for ES256)
 * into raw IEEE P1363 (r || s) 64-byte format expected by Web Crypto API crypto.subtle.verify.
 */
function derEcdsaToP1363(der: Uint8Array, partLength = 32): Uint8Array<ArrayBuffer> | null {
  if (der.length < 8 || der[0] !== 0x30) return null;
  let offset = 2;
  if (der[1] & 0x80) {
    const lenBytes = der[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (offset >= der.length || der[offset] !== 0x02) return null;
  const rLen = der[offset + 1];
  const rStart = offset + 2;
  const rEnd = rStart + rLen;
  if (rEnd >= der.length || der[rEnd] !== 0x02) return null;
  const sLen = der[rEnd + 1];
  const sStart = rEnd + 2;
  const sEnd = sStart + sLen;
  if (sEnd > der.length) return null;

  const rRaw = der.slice(rStart, rEnd);
  const sRaw = der.slice(sStart, sEnd);

  const outBuf = new ArrayBuffer(partLength * 2);
  const out = new Uint8Array(outBuf);

  const rTrim = rRaw.length > partLength ? rRaw.slice(rRaw.length - partLength) : rRaw;
  const sTrim = sRaw.length > partLength ? sRaw.slice(sRaw.length - partLength) : sRaw;

  out.set(rTrim, partLength - rTrim.length);
  out.set(sTrim, partLength * 2 - sTrim.length);
  return out;
}

export function detectBiometricLabel(): string {
  if (typeof navigator === 'undefined') return 'Touch ID / Face ID';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Face ID / Touch ID';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Touch ID';
  if (/Windows/i.test(ua)) return 'Windows Hello';
  if (/Android/i.test(ua)) return 'Fingerprint / Face Unlock';
  return 'Biometric Unlock';
}

export async function getBiometricSupport(): Promise<BiometricSupportInfo> {
  const label = detectBiometricLabel();

  if (typeof window === 'undefined' || !window.isSecureContext) {
    return {
      supported: false,
      platformAvailable: false,
      label,
      reason: 'Biometric authentication requires a secure HTTPS context.',
    };
  }

  if (
    typeof window.PublicKeyCredential === 'undefined' ||
    !navigator.credentials ||
    typeof navigator.credentials.create !== 'function'
  ) {
    return {
      supported: false,
      platformAvailable: false,
      label,
      reason: 'Web Authentication API is not supported by this browser.',
    };
  }

  try {
    const platformAvailable =
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
        ? await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        : false;

    if (!platformAvailable) {
      return {
        supported: true,
        platformAvailable: false,
        label,
        reason: 'No built-in Touch ID, Face ID, or device biometric sensor was detected on this device.',
      };
    }

    return {
      supported: true,
      platformAvailable: true,
      label,
    };
  } catch {
    return {
      supported: true,
      platformAvailable: false,
      label,
      reason: 'Could not verify platform biometric sensor availability.',
    };
  }
}

function getEffectiveRpId(): string {
  const host = window.location.hostname;
  return host || 'localhost';
}

function formatWebAuthnError(err: unknown, context: 'register' | 'verify'): string {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : '';

  if (name === 'NotAllowedError') {
    if (/permissions policy|not enabled in this document|publickey-credentials/i.test(msg)) {
      return 'Biometrics are blocked inside an embedded frame. Open SpendWise directly in its own browser tab or installed PWA to use Touch ID / Face ID.';
    }
    return context === 'register'
      ? 'Biometric setup was cancelled or timed out. Try again when ready.'
      : 'Biometric verification was cancelled or did not match this device. Try again or use your PIN.';
  }
  if (name === 'SecurityError') {
    return 'Biometric authentication cannot run on this origin. Open the app over HTTPS in a standalone tab.';
  }
  if (name === 'InvalidStateError') {
    return 'A biometric passkey is already registered on this device.';
  }
  if (name === 'NotSupportedError') {
    return 'This device or browser does not support platform biometric verification.';
  }
  return msg || 'Biometric authentication failed. Please try again.';
}

/**
 * Registers a platform biometric credential (Touch ID / Face ID / Windows Hello / Android Biometrics)
 * using the Web Authentication API and returns the credential ID + SPKI public key for Firestore storage.
 */
export async function registerBiometricCredential(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<BiometricEnrollmentResult> {
  const support = await getBiometricSupport();
  if (!support.supported || !support.platformAvailable) {
    throw new Error(support.reason || 'Platform biometrics are unavailable on this device.');
  }

  const challengeBuf = new ArrayBuffer(32);
  const challenge = new Uint8Array(challengeBuf);
  crypto.getRandomValues(challenge);

  const userIdBytes = new TextEncoder().encode(params.uid);
  const rpId = getEffectiveRpId();

  let cred: Credential | null = null;
  try {
    cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'SpendWise',
          id: rpId,
        },
        user: {
          id: userIdBytes,
          name: params.email || params.uid,
          displayName: params.displayName || 'SpendWise User',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256 (ECDSA P-256)
          { type: 'public-key', alg: -257 }, // RS256 (RSASSA-PKCS1-v1_5)
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60_000,
        attestation: 'none',
      },
    });
  } catch (err) {
    throw new Error(formatWebAuthnError(err, 'register'));
  }

  if (!cred || cred.type !== 'public-key') {
    throw new Error('No biometric credential was returned by the device.');
  }

  const pkCred = cred as PublicKeyCredential;
  const response = pkCred.response as AuthenticatorAttestationResponse;
  const credentialId = bytesToBase64Url(new Uint8Array(pkCred.rawId));

  // Verify clientDataJSON origin and challenge for creation integrity
  const clientDataText = new TextDecoder().decode(response.clientDataJSON);
  const clientData = JSON.parse(clientDataText) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };
  if (
    clientData.type !== 'webauthn.create' ||
    clientData.challenge !== bytesToBase64Url(challenge) ||
    clientData.origin !== window.location.origin
  ) {
    throw new Error('Biometric registration integrity check failed.');
  }

  // Extract SPKI public key bytes (WebAuthn Level 2) for cryptographic signature verification on unlock
  let publicKey = '';
  let publicKeyAlg = 0;
  if (typeof response.getPublicKey === 'function') {
    const spki = response.getPublicKey();
    if (spki) {
      publicKey = bytesToBase64Url(new Uint8Array(spki));
      publicKeyAlg =
        typeof response.getPublicKeyAlgorithm === 'function'
          ? response.getPublicKeyAlgorithm()
          : -7;
    }
  }

  if (!BIOMETRIC_ID_REGEX.test(credentialId)) {
    throw new Error('Generated biometric credential identifier is invalid.');
  }

  return {
    credentialId,
    publicKey: BIOMETRIC_PUBKEY_REGEX.test(publicKey) ? publicKey : '',
    publicKeyAlg: publicKeyAlg === -7 || publicKeyAlg === -257 ? publicKeyAlg : 0,
    deviceLabel: support.label.slice(0, 80),
  };
}

/**
 * Prompts the device's platform biometric sensor (Touch ID / Face ID / Windows Hello)
 * with a fresh random 32-byte challenge and cryptographically verifies the returned assertion.
 */
export async function verifyBiometricAssertion(params: {
  credentialId: string;
  publicKey?: string;
  publicKeyAlg?: number;
}): Promise<boolean> {
  if (!BIOMETRIC_ID_REGEX.test(params.credentialId)) {
    throw new Error('Stored biometric credential is invalid. Please re-enable biometrics.');
  }

  const support = await getBiometricSupport();
  if (!support.supported || !support.platformAvailable) {
    throw new Error(support.reason || 'Platform biometrics are unavailable on this device.');
  }

  const challengeBuf = new ArrayBuffer(32);
  const challenge = new Uint8Array(challengeBuf);
  crypto.getRandomValues(challenge);
  const expectedChallenge = bytesToBase64Url(challenge);
  const rpId = getEffectiveRpId();

  let assertion: Credential | null = null;
  try {
    assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId,
        allowCredentials: [
          {
            id: base64UrlToBytes(params.credentialId),
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
  } catch (err) {
    throw new Error(formatWebAuthnError(err, 'verify'));
  }

  if (!assertion || assertion.type !== 'public-key') {
    return false;
  }

  const pkAssertion = assertion as PublicKeyCredential;
  const response = pkAssertion.response as AuthenticatorAssertionResponse;

  // 1. Credential ID match
  const returnedId = bytesToBase64Url(new Uint8Array(pkAssertion.rawId));
  if (returnedId !== params.credentialId) {
    return false;
  }

  // 2. ClientDataJSON verification (type, fresh challenge, exact origin)
  const clientDataBytes = new Uint8Array(response.clientDataJSON);
  const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes)) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };
  if (
    clientData.type !== 'webauthn.get' ||
    clientData.challenge !== expectedChallenge ||
    clientData.origin !== window.location.origin
  ) {
    return false;
  }

  // 3. AuthenticatorData verification (rpIdHash + UP & UV flags)
  const authData = new Uint8Array(response.authenticatorData);
  if (authData.length < 37) {
    return false;
  }

  const expectedRpHash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)),
  );
  const actualRpHash = authData.slice(0, 32);
  if (!arraysEqual(expectedRpHash, actualRpHash)) {
    return false;
  }

  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  if (!userPresent || !userVerified) {
    return false;
  }

  // 4. Cryptographic signature verification against stored SPKI public key (when available)
  if (params.publicKey && BIOMETRIC_PUBKEY_REGEX.test(params.publicKey) && crypto.subtle) {
    const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes));
    const signedBuf = new ArrayBuffer(authData.length + clientDataHash.length);
    const signedPayload = new Uint8Array(signedBuf);
    signedPayload.set(authData, 0);
    signedPayload.set(clientDataHash, authData.length);

    const spkiBytes = base64UrlToBytes(params.publicKey);
    const sigBytes = new Uint8Array(response.signature);

    if (params.publicKeyAlg === -257) {
      const cryptoKey = await crypto.subtle.importKey(
        'spki',
        spkiBytes,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      return crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, signedPayload);
    }

    // Default ES256 (ECDSA P-256 + SHA-256)
    const p1363Sig = derEcdsaToP1363(sigBytes, 32);
    if (!p1363Sig) return false;
    const cryptoKey = await crypto.subtle.importKey(
      'spki',
      spkiBytes,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      cryptoKey,
      p1363Sig,
      signedPayload,
    );
  }

  return true;
}
