/**
 * Product C — Private Invite-Only Authentication, Dual-Scope RBAC,
 * AES-256-GCM PII Protection & Time-Boxed Support Access Enforcement.
 *
 * Security Invariants (Sections 5.1, 5.4, 12, 17):
 *  - ZERO public registration or unrestricted account creation.
 *  - Separate cryptographic keys (FARMERS_ENCRYPTION_KEY, FARMERS_JWT_SECRET) never shared with Product A/B.
 *  - 8 authorized participant categories with strict least-privilege permissions.
 *  - INVITED_FARMER is strictly restricted to their own farmerId (profile, consent, invoice notifications).
 *  - CLIENT_FINANCE_OFFICER views financial summaries without unnecessary farmer National ID / PIN PII.
 *  - AKUBRECAH_PROJECT_ADMIN cannot view unmasked farmer PII unless a Client Org Admin grants a
 *    time-boxed, audit-logged SupportAccessGrant.
 */

import crypto from 'crypto';

export type EnterpriseRole =
  | 'AKUBRECAH_PROJECT_ADMIN'
  | 'CLIENT_ORG_ADMIN'
  | 'CLIENT_FIELD_OFFICER'
  | 'CLIENT_PROCUREMENT_OFFICER'
  | 'CLIENT_FINANCE_OFFICER'
  | 'CLIENT_COMPLIANCE_OFFICER'
  | 'AUTHORIZED_AUDITOR'
  | 'INVITED_FARMER';

export type EnterpriseAdminScope =
  | 'AKUBRECAH_PROJECT_ADMIN'
  | 'CLIENT_ORG_ADMIN'
  | 'CLIENT_OPERATIONS'
  | 'FARMER_SELF_SERVICE';

export interface EnterpriseActor {
  userId: string;
  email: string;
  fullName: string;
  role: EnterpriseRole;
  adminScope: EnterpriseAdminScope;
  /** Strictly populated when role === INVITED_FARMER */
  farmerId?: string | null;
  mfaVerified: boolean;
  /** Active time-boxed SupportAccessGrant ID for Akubrecah technical support */
  activeSupportGrantId?: string | null;
}

export interface SupportGrantContext {
  id: string;
  granteeUserId: string;
  scope: 'FARMER_PII_READ' | 'BATCH_IMPORT_ASSIST' | 'ETIMS_DIAGNOSTICS';
  expiresAt: Date;
  revokedAt?: Date | null;
}

export const FARMERS_PORTAL_COOKIE = 'akubrecah_farmers_client_session';
export const FARMERS_ADMIN_COOKIE = 'akubrecah_farmers_admin_session';

// -----------------------------------------------------------------------------
// 1. DEDICATED ENTERPRISE CRYPTOGRAPHY (SCRYPT + AES-256-GCM + DETERMINISTIC HASH)
// -----------------------------------------------------------------------------

function getEnterpriseKeyBuffer(): Buffer {
  const raw = process.env.FARMERS_ENCRYPTION_KEY?.trim();
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FARMERS_ENCRYPTION_KEY is mandatory in production.');
    }
    return crypto
      .createHash('sha256')
      .update('dev-only-farmers-enterprise-key-override-in-production-64chars')
      .digest();
  }
  return crypto.createHash('sha256').update(raw).digest();
}

function getEnterpriseSessionSecret(): Buffer {
  const raw = process.env.FARMERS_JWT_SECRET?.trim();
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FARMERS_JWT_SECRET is mandatory in production.');
    }
    return crypto
      .createHash('sha256')
      .update('dev-only-farmers-session-secret-override-in-production-64chars')
      .digest();
  }
  return crypto.createHash('sha256').update(raw).digest();
}

function getStorageSigningSecret(): string {
  const raw = process.env.FARMERS_STORAGE_SIGNING_SECRET?.trim();
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FARMERS_STORAGE_SIGNING_SECRET is mandatory in production.');
    }
    return 'dev-farmers-storage-signing-secret';
  }
  return raw;
}

export function hashEnterprisePassword(plain: string): string {
  if (!plain || plain.length < 10) {
    throw new Error('Enterprise password must be at least 10 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt}$${derived.toString('hex')}`;
}

export function verifyEnterprisePassword(plain: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  try {
    const expected = Buffer.from(parts[5]!, 'hex');
    const derived = crypto.scryptSync(plain, parts[4]!, expected.length, {
      N: Number(parts[1]),
      r: Number(parts[2]),
      p: Number(parts[3]),
    });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function encryptEnterprisePii(plaintext: string): string {
  const key = getEnterpriseKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `fenc1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptEnterprisePii(ciphertext: string): string | null {
  if (!ciphertext || !ciphertext.startsWith('fenc1:')) return null;
  const parts = ciphertext.split(':');
  if (parts.length !== 4) return null;
  try {
    const key = getEnterpriseKeyBuffer();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1]!, 'hex'));
    decipher.setAuthTag(Buffer.from(parts[2]!, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(parts[3]!, 'hex')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

/** Deterministic keyed HMAC-SHA256 for duplicate National ID / KRA PIN detection without exposing plaintext */
export function hashDeterministicIdentifier(rawIdentifier: string): string {
  const normalized = String(rawIdentifier || '').trim().toUpperCase();
  return crypto
    .createHmac('sha256', getEnterpriseKeyBuffer())
    .update(`farmer-id-hash:${normalized}`)
    .digest('hex');
}

export function maskNationalId(nationalId: string): string {
  const clean = String(nationalId || '').replace(/\s+/g, '');
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

export function maskKraPin(pin: string | null | undefined): string | null {
  if (!pin) return null;
  const clean = String(pin).trim().toUpperCase();
  if (clean.length < 6) return '***********';
  return `${clean.slice(0, 3)}*****${clean.slice(-3)}`;
}

// -----------------------------------------------------------------------------
// 2. INVITE TOKENS & EXPIRING FARMER OTP VERIFICATION
// -----------------------------------------------------------------------------

export function createExpiringInvitation(ttlHours = 48): {
  rawInviteToken: string;
  tokenHash: string;
  otpCode: string;
  otpHash: string;
  expiresAt: Date;
} {
  const rawInviteToken = `finv_${crypto.randomBytes(24).toString('hex')}`;
  const otpCode = String(crypto.randomInt(100000, 999999));
  return {
    rawInviteToken,
    tokenHash: crypto.createHash('sha256').update(rawInviteToken).digest('hex'),
    otpCode,
    otpHash: crypto.createHash('sha256').update(otpCode).digest('hex'),
    expiresAt: new Date(Date.now() + ttlHours * 60 * 60 * 1000),
  };
}

export function verifyInviteAndOtp(params: {
  rawInviteToken: string;
  otpCode: string;
  storedTokenHash: string;
  storedOtpHash: string;
  expiresAt: Date;
  acceptedAt?: Date | null;
  revokedAt?: Date | null;
  nowMs?: number;
}): { valid: boolean; reason?: string } {
  const now = params.nowMs ?? Date.now();
  if (params.revokedAt) return { valid: false, reason: 'Invitation has been revoked.' };
  if (params.acceptedAt) return { valid: false, reason: 'Invitation has already been used.' };
  if (new Date(params.expiresAt).getTime() <= now) {
    return { valid: false, reason: 'Invitation link has expired.' };
  }
  const tokenHash = crypto.createHash('sha256').update(params.rawInviteToken).digest('hex');
  const otpHash = crypto.createHash('sha256').update(params.otpCode.trim()).digest('hex');
  const tokenMatch =
    tokenHash.length === params.storedTokenHash.length &&
    crypto.timingSafeEqual(Buffer.from(tokenHash), Buffer.from(params.storedTokenHash));
  const otpMatch =
    otpHash.length === params.storedOtpHash.length &&
    crypto.timingSafeEqual(Buffer.from(otpHash), Buffer.from(params.storedOtpHash));
  if (!tokenMatch || !otpMatch) {
    return { valid: false, reason: 'Invalid invitation token or OTP verification code.' };
  }
  return { valid: true };
}

// -----------------------------------------------------------------------------
// 3. SIGNED ENTERPRISE SESSION TOKENS & DUAL-SCOPE AUTHORIZATION MATRIX
// -----------------------------------------------------------------------------

export interface EnterpriseSessionPayload {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  role: EnterpriseRole;
  adminScope: EnterpriseAdminScope;
  surface: 'FARMERS_PORTAL' | 'FARMERS_ADMIN';
  farmerId?: string | null;
  mfaVerified: boolean;
  exp: number;
}

export function signEnterpriseSession(payload: EnterpriseSessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getEnterpriseSessionSecret())
    .update(`${payload.surface}:${body}`)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyEnterpriseSession(
  token: string | undefined | null,
  expectedSurface: 'FARMERS_PORTAL' | 'FARMERS_ADMIN',
  nowMs = Date.now()
): EnterpriseSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getEnterpriseSessionSecret())
    .update(`${expectedSurface}:${body}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as EnterpriseSessionPayload;
    if (parsed.surface !== expectedSurface || parsed.exp <= nowMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Evaluates whether an actor can read unmasked farmer PII (National ID / full KRA PIN).
 * Enforces Section 5.1, 5.4, 7.3, 9, and 17:
 *  - INVITED_FARMER: ONLY their own farmerId.
 *  - CLIENT_FINANCE_OFFICER: FALSE (financial summaries only; never unnecessary identity PII).
 *  - AKUBRECAH_PROJECT_ADMIN: FALSE by default; ONLY true when holding a valid, unexpired,
 *    unrevoked SupportAccessGrant with scope 'FARMER_PII_READ'.
 *  - CLIENT_ORG_ADMIN / CLIENT_COMPLIANCE_OFFICER: TRUE.
 */
export function canViewUnmaskedFarmerPii(
  actor: EnterpriseActor,
  targetFarmerId: string,
  activeSupportGrant?: SupportGrantContext | null,
  nowMs = Date.now()
): boolean {
  if (actor.role === 'INVITED_FARMER') {
    return Boolean(actor.farmerId) && actor.farmerId === targetFarmerId;
  }
  if (actor.role === 'CLIENT_FINANCE_OFFICER') {
    return false;
  }
  if (actor.role === 'AKUBRECAH_PROJECT_ADMIN') {
    if (!activeSupportGrant) return false;
    return (
      activeSupportGrant.granteeUserId === actor.userId &&
      activeSupportGrant.scope === 'FARMER_PII_READ' &&
      !activeSupportGrant.revokedAt &&
      new Date(activeSupportGrant.expiresAt).getTime() > nowMs
    );
  }
  return (
    actor.role === 'CLIENT_ORG_ADMIN' ||
    actor.role === 'CLIENT_COMPLIANCE_OFFICER'
  );
}

export function canBrowseFarmerDirectory(actor: EnterpriseActor): boolean {
  return actor.role !== 'INVITED_FARMER';
}

export function canManageClientUsers(actor: EnterpriseActor): boolean {
  return actor.role === 'CLIENT_ORG_ADMIN';
}

export function canConfigureEnterpriseInfrastructure(actor: EnterpriseActor): boolean {
  return actor.role === 'AKUBRECAH_PROJECT_ADMIN';
}

export function canRecordPurchases(actor: EnterpriseActor): boolean {
  return (
    actor.role === 'CLIENT_ORG_ADMIN' ||
    actor.role === 'CLIENT_PROCUREMENT_OFFICER'
  );
}

export function canApproveCreditNotes(actor: EnterpriseActor): boolean {
  return (
    actor.role === 'CLIENT_ORG_ADMIN' ||
    actor.role === 'CLIENT_FINANCE_OFFICER' ||
    actor.role === 'CLIENT_COMPLIANCE_OFFICER'
  );
}

export function canExportSensitiveReports(actor: EnterpriseActor): boolean {
  return (
    actor.role === 'CLIENT_ORG_ADMIN' ||
    actor.role === 'CLIENT_COMPLIANCE_OFFICER' ||
    actor.role === 'AUTHORIZED_AUDITOR'
  );
}

/**
 * Generates an HMAC-signed expiring URL for private farmer document downloads (Section 12).
 */
export function createSignedDocumentUrl(params: {
  documentId: string;
  storageKey: string;
  ttlSeconds?: number;
}): { signedUrl: string; expiresAtEpoch: number } {
  const ttl = params.ttlSeconds ?? 300; // 5 minutes default
  const expiresAtEpoch = Math.floor(Date.now() / 1000) + ttl;
  const signingSecret = getStorageSigningSecret();
  const sig = crypto
    .createHmac('sha256', signingSecret)
    .update(`${params.documentId}:${params.storageKey}:${expiresAtEpoch}`)
    .digest('hex');
  return {
    signedUrl: `/api/documents/${encodeURIComponent(params.documentId)}?exp=${expiresAtEpoch}&sig=${sig}`,
    expiresAtEpoch,
  };
}

export function verifySignedDocumentSignature(params: {
  documentId: string;
  storageKey: string;
  exp: number;
  sig: string;
  nowEpochSec?: number;
}): boolean {
  const now = params.nowEpochSec ?? Math.floor(Date.now() / 1000);
  if (params.exp <= now) return false;
  const signingSecret = getStorageSigningSecret();
  const expected = crypto
    .createHmac('sha256', signingSecret)
    .update(`${params.documentId}:${params.storageKey}:${params.exp}`)
    .digest('hex');
  const a = Buffer.from(params.sig || '');
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
