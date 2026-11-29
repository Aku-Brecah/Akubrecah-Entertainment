/**
 * Independent Authentication, Memory-Hard Password Hashing, AES-256-GCM Secret Storage,
 * RFC 6238 TOTP MFA, Rotating Administrator Download Authorization & Domain-Scoped Sessions.
 *
 * Isolates authentication boundaries between:
 *  - Product A Main Business Admin (admin.akubrecah.com)
 *  - Product B Independent KRA Admin (kra-admin.akubrecah.com)
 *  - Product C Private Enterprise Platform (farmers.akubrecah.com & farmers-admin.akubrecah.com)
 */

import crypto from 'crypto';

export type AuthPortalScope =
  | 'business_admin'
  | 'kra_admin'
  | 'farmers_portal'
  | 'farmers_admin';

export const PORTAL_COOKIE_NAMES: Record<AuthPortalScope, string> = {
  business_admin: 'akubrecah_biz_admin_session',
  kra_admin: 'akubrecah_kra_admin_session',
  farmers_portal: 'akubrecah_farmers_client_session',
  farmers_admin: 'akubrecah_farmers_admin_session',
};

// =============================================================================
// 1. MEMORY-HARD PASSWORD HASHING (SCRYPT N=16384, r=8, p=1 + TIMING-SAFE VERIFY)
// =============================================================================

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

export function hashPassword(plainPassword: string): string {
  if (!plainPassword || plainPassword.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  if (!plainPassword || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4] || '';
  const expectedHex = parts[5] || '';
  if (!N || !r || !p || !salt || !expectedHex) return false;

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derived = crypto.scryptSync(plainPassword, salt, expectedBuf.length, { N, r, p });
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

// =============================================================================
// 2. AES-256-GCM ENCRYPTION FOR TOTP SECRETS & SENSITIVE FIELD STORAGE
// =============================================================================

function getMasterKeyBuffer(customSecret?: string): Buffer {
  const rawSecret =
    customSecret ||
    process.env.ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'akubrecah-dev-fallback-key-must-override-in-prod-32b';
  return crypto.createHash('sha256').update(String(rawSecret)).digest();
}

export function encryptSensitiveValue(plaintext: string, customSecret?: string): string {
  const key = getMasterKeyBuffer(customSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitiveValue(ciphertext: string, customSecret?: string): string | null {
  if (!ciphertext || !ciphertext.startsWith('enc1:')) return null;
  const parts = ciphertext.split(':');
  if (parts.length !== 4) return null;
  try {
    const key = getMasterKeyBuffer(customSecret);
    const iv = Buffer.from(parts[1]!, 'hex');
    const tag = Buffer.from(parts[2]!, 'hex');
    const encrypted = Buffer.from(parts[3]!, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

// =============================================================================
// 3. RFC 6238 TOTP MFA (BASE32 + HMAC-SHA1 + REPLAY PREVENTION)
// =============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i]!;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(encoded: string): Buffer {
  const cleaned = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]!);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength));
}

export function buildTotpOtpAuthUri(params: {
  secret: string;
  accountEmail: string;
  issuer: string;
}): string {
  const issuer = encodeURIComponent(params.issuer);
  const account = encodeURIComponent(params.accountEmail);
  return `otpauth://totp/${issuer}:${account}?secret=${params.secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCodeAtStep(base32Secret: string, counterStep: number): string {
  const key = base32Decode(base32Secret);
  const counterBuf = Buffer.alloc(8);
  let step = Math.floor(counterStep);
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = step & 0xff;
    step = Math.floor(step / 256);
  }
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  const otp = binary % 1_000_000;
  return String(otp).padStart(6, '0');
}

export function generateCurrentTotpCode(base32Secret: string, nowMs = Date.now()): string {
  const step = Math.floor(nowMs / 1000 / 30);
  return computeTotpCodeAtStep(base32Secret, step);
}

// Tracks consumed (secretHash, timeStep) pairs to block TOTP replay within the 30-second window
const consumedTotpSteps = new Map<string, number>();

export function resetTotpReplayCacheForTests(): void {
  consumedTotpSteps.clear();
}

export function verifyTotpCode(
  base32Secret: string,
  submittedCode: string,
  options?: { nowMs?: number; windowSteps?: number; preventReplay?: boolean }
): { valid: boolean; matchedStep?: number; reason?: string } {
  const cleanCode = String(submittedCode || '').trim();
  if (!/^\d{6}$/.test(cleanCode) || !base32Secret) {
    return { valid: false, reason: 'Invalid 6-digit TOTP format.' };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const windowSteps = options?.windowSteps ?? 1;
  const preventReplay = options?.preventReplay ?? true;
  const currentStep = Math.floor(nowMs / 1000 / 30);
  const secretFingerprint = crypto
    .createHash('sha256')
    .update(base32Secret)
    .digest('hex')
    .slice(0, 16);

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const candidateStep = currentStep + offset;
    const expectedCode = computeTotpCodeAtStep(base32Secret, candidateStep);
    const bufA = Buffer.from(cleanCode);
    const bufB = Buffer.from(expectedCode);
    if (bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)) {
      const replayKey = `${secretFingerprint}:${candidateStep}`;
      if (preventReplay && consumedTotpSteps.has(replayKey)) {
        return { valid: false, reason: 'TOTP code already used in this time window.' };
      }
      if (preventReplay) {
        consumedTotpSteps.set(replayKey, nowMs);
        // Prune old entries (>5 minutes)
        if (consumedTotpSteps.size > 500) {
          for (const [k, ts] of consumedTotpSteps.entries()) {
            if (nowMs - ts > 5 * 60 * 1000) consumedTotpSteps.delete(k);
          }
        }
      }
      return { valid: true, matchedStep: candidateStep };
    }
  }

  return { valid: false, reason: 'TOTP verification code did not match.' };
}

// =============================================================================
// 4. DOMAIN-SCOPED SIGNED SESSION TOKENS & ROTATING ADMIN DOWNLOAD CODES
// =============================================================================

export interface ScopedSessionPayload {
  sessionId: string;
  userId: string;
  email: string;
  role: string;
  scope: AuthPortalScope;
  mfaVerified: boolean;
  exp: number;
}

function getScopeSigningKey(scope: AuthPortalScope): Buffer {
  const baseSecret =
    process.env.JWT_SECRET ||
    process.env.HMAC_SECRET ||
    process.env.ENCRYPTION_KEY ||
    'akubrecah-scoped-session-secret-override-in-prod';
  // Domain separation: each portal scope derives a cryptographically distinct HMAC key
  return crypto
    .createHmac('sha256', baseSecret)
    .update(`portal-scope-key:${scope}`)
    .digest();
}

export function createScopedSessionToken(payload: ScopedSessionPayload): string {
  const bodyB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getScopeSigningKey(payload.scope))
    .update(bodyB64)
    .digest('base64url');
  return `${bodyB64}.${sig}`;
}

export function verifyScopedSessionToken(
  token: string | undefined | null,
  expectedScope: AuthPortalScope,
  nowMs = Date.now()
): ScopedSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [bodyB64, providedSig] = token.split('.');
  if (!bodyB64 || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getScopeSigningKey(expectedScope))
    .update(bodyB64)
    .digest('base64url');

  const sigBufA = Buffer.from(providedSig);
  const sigBufB = Buffer.from(expectedSig);
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as ScopedSessionPayload;
    if (parsed.scope !== expectedScope) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= nowMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

/**
 * Generates a rotating one-time administrator download code (e.g., AKU-KRA-8F4C-92B1)
 * and its SHA-256 hash. Never store or log the plaintext code in the database.
 */
export function generateRotatingAdminDownloadCode(): {
  plainCode: string;
  codeHash: string;
  rotatedAt: Date;
} {
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const plainCode = `KRA-ADM-${part1}-${part2}`;
  return {
    plainCode,
    codeHash: hashOpaqueToken(plainCode),
    rotatedAt: new Date(),
  };
}

export function verifyRotatingAdminDownloadCode(
  submittedCode: string,
  storedCodeHash: string | null | undefined,
  rotatedAt?: Date | null,
  maxAgeMs = 15 * 60 * 1000,
  nowMs = Date.now()
): { valid: boolean; reason?: string } {
  if (!submittedCode || !storedCodeHash) {
    return { valid: false, reason: 'No active rotating download code is provisioned.' };
  }
  if (rotatedAt && nowMs - new Date(rotatedAt).getTime() > maxAgeMs) {
    return { valid: false, reason: 'Rotating download code has expired. Please rotate a fresh code.' };
  }
  const submittedHash = hashOpaqueToken(submittedCode.trim().toUpperCase());
  const bufA = Buffer.from(submittedHash);
  const bufB = Buffer.from(storedCodeHash);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return { valid: false, reason: 'Invalid administrator download code.' };
  }
  return { valid: true };
}
