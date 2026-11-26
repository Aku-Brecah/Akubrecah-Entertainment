import crypto from 'crypto';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { farmersDb } from './db';
import {
  FARMERS_ADMIN_COOKIE,
  FARMERS_PORTAL_COOKIE,
  verifyEnterpriseSession,
  type EnterpriseActor,
  type EnterpriseAdminScope,
  type EnterpriseRole,
  type SupportGrantContext,
} from './auth';

// =============================================================================
// 1. RFC 6238 TOTP MFA (ENTERPRISE ISOLATED — ZERO SHARED STATE WITH A/B)
// =============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const usedTotpWindows = new Map<string, number>();

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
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

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateEnterpriseTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function generateEnterpriseTotpCode(secretBase32: string, nowMs = Date.now()): string {
  const counter = Math.floor(nowMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const key = base32Decode(secretBase32);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyEnterpriseTotpCode(
  secretBase32: string,
  code: string,
  opts?: { userId?: string; nowMs?: number }
): { valid: boolean; reason?: string } {
  const clean = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) {
    return { valid: false, reason: 'TOTP code must be 6 digits.' };
  }
  const nowMs = opts?.nowMs ?? Date.now();
  const currentStep = Math.floor(nowMs / 1000 / 30);

  for (const drift of [-1, 0, 1]) {
    const step = currentStep + drift;
    const expected = generateEnterpriseTotpCode(secretBase32, step * 30 * 1000);
    const a = Buffer.from(clean);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const replayKey = `${opts?.userId || secretBase32.slice(0, 8)}:${step}:${clean}`;
      if (usedTotpWindows.has(replayKey)) {
        return { valid: false, reason: 'This 6-digit TOTP code was already used. Wait for the next 30-second window.' };
      }
      usedTotpWindows.set(replayKey, nowMs);
      if (usedTotpWindows.size > 2000) {
        const cutoff = nowMs - 120_000;
        for (const [k, ts] of usedTotpWindows.entries()) {
          if (ts < cutoff) usedTotpWindows.delete(k);
        }
      }
      return { valid: true };
    }
  }
  return { valid: false, reason: 'Invalid TOTP verification code.' };
}

export function buildEnterpriseTotpUri(params: {
  email: string;
  secretBase32: string;
  issuer?: string;
}): string {
  const issuer = encodeURIComponent(params.issuer || 'Akubrecah Farmers Enterprise');
  const label = encodeURIComponent(`${params.issuer || 'Akubrecah Farmers Enterprise'}:${params.email}`);
  return `otpauth://totp/${label}?secret=${params.secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// =============================================================================
// 2. DB-BACKED SESSION RESOLUTION & AUDIT LOGGING
// =============================================================================

export interface ResolvedEnterpriseSession {
  sessionId: string;
  surface: 'FARMERS_PORTAL' | 'FARMERS_ADMIN';
  actor: EnterpriseActor;
  clientId: string;
  activeSupportGrant: SupportGrantContext | null;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function getActiveSupportGrantForUser(
  userId: string
): Promise<SupportGrantContext | null> {
  const now = new Date();
  const grant = await farmersDb.supportAccessGrant.findFirst({
    where: {
      granteeUserId: userId,
      revokedAt: null,
      startsAt: { lte: now },
      expiresAt: { gt: now },
    },
    orderBy: { expiresAt: 'desc' },
  });
  if (!grant) return null;
  return {
    id: grant.id,
    granteeUserId: grant.granteeUserId,
    scope: grant.scope as SupportGrantContext['scope'],
    expiresAt: grant.expiresAt,
    revokedAt: grant.revokedAt,
  };
}

async function resolveFromTokens(
  adminToken: string | undefined,
  portalToken: string | undefined,
  requiredSurface?: 'FARMERS_PORTAL' | 'FARMERS_ADMIN'
): Promise<ResolvedEnterpriseSession | null> {
  const candidates: Array<{ token: string; surface: 'FARMERS_PORTAL' | 'FARMERS_ADMIN' }> = [];
  if (requiredSurface === 'FARMERS_ADMIN') {
    if (adminToken) candidates.push({ token: adminToken, surface: 'FARMERS_ADMIN' });
  } else if (requiredSurface === 'FARMERS_PORTAL') {
    if (portalToken) candidates.push({ token: portalToken, surface: 'FARMERS_PORTAL' });
    if (adminToken) candidates.push({ token: adminToken, surface: 'FARMERS_ADMIN' });
  } else {
    if (adminToken) candidates.push({ token: adminToken, surface: 'FARMERS_ADMIN' });
    if (portalToken) candidates.push({ token: portalToken, surface: 'FARMERS_PORTAL' });
  }

  for (const candidate of candidates) {
    const payload = verifyEnterpriseSession(candidate.token, candidate.surface);
    if (!payload) continue;

    const tokenHash = hashSessionToken(candidate.token);
    const dbSession = await farmersDb.enterpriseSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !dbSession ||
      dbSession.revokedAt ||
      dbSession.expiresAt.getTime() <= Date.now() ||
      !dbSession.user ||
      !dbSession.user.isActive
    ) {
      continue;
    }

    const user = dbSession.user;
    const activeSupportGrant =
      user.role === 'AKUBRECAH_PROJECT_ADMIN'
        ? await getActiveSupportGrantForUser(user.id)
        : null;

    return {
      sessionId: dbSession.id,
      surface: candidate.surface,
      clientId: user.clientId,
      activeSupportGrant,
      actor: {
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role as EnterpriseRole,
        adminScope: user.adminScope as EnterpriseAdminScope,
        farmerId: user.farmerId,
        mfaVerified: Boolean(dbSession.mfaVerifiedAt),
        activeSupportGrantId: activeSupportGrant?.id ?? null,
      },
    };
  }

  return null;
}

export async function resolveEnterpriseRequestSession(
  req: NextRequest,
  requiredSurface?: 'FARMERS_PORTAL' | 'FARMERS_ADMIN'
): Promise<ResolvedEnterpriseSession | null> {
  const adminToken = req.cookies.get(FARMERS_ADMIN_COOKIE)?.value;
  const portalToken = req.cookies.get(FARMERS_PORTAL_COOKIE)?.value;
  return resolveFromTokens(adminToken, portalToken, requiredSurface);
}

export async function resolveEnterpriseServerSession(
  requiredSurface?: 'FARMERS_PORTAL' | 'FARMERS_ADMIN'
): Promise<ResolvedEnterpriseSession | null> {
  const cookieStore = await cookies();
  const adminToken = cookieStore.get(FARMERS_ADMIN_COOKIE)?.value;
  const portalToken = cookieStore.get(FARMERS_PORTAL_COOKIE)?.value;
  return resolveFromTokens(adminToken, portalToken, requiredSurface);
}

export async function writeEnterpriseAuditLog(params: {
  actorUserId?: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  resource: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await farmersDb.enterpriseAuditLog.create({
      data: {
        actorUserId: params.actorUserId ?? null,
        actorEmail: params.actorEmail,
        actorRole: params.actorRole,
        action: params.action,
        resource: params.resource,
        resourceId: params.resourceId ?? null,
        ipAddress: params.ipAddress ?? null,
        details: (params.details ?? {}) as object,
      },
    });
  } catch (err) {
    console.error('[EnterpriseAuditLog] failed to persist audit entry:', err);
  }
}
