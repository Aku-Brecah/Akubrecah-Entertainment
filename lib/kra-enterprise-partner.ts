/**
 * Product B — Enterprise Partner M2M Authentication, HMAC Request Signing,
 * Replay Protection, Per-Partner Rate Limiting & Signed Activation Webhooks.
 *
 * Allows standalone enterprise platforms (such as Akubrecah Farmers Enterprise)
 * to link to kra.akubrecah.com and be activated, rotated, or suspended in real time
 * from kra-admin.akubrecah.com.
 */

import crypto from 'crypto';
import Redis from 'ioredis';
import type { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { log } from '@/lib/monitoring/logger';
import {
  decryptSensitiveValue,
  encryptSensitiveValue,
  hashOpaqueToken,
} from '@/lib/security/independent-auth';
import { isSafeExternalUrl } from '@/lib/security/ssrf';
import { maskPin } from '@/lib/masking';
import { extractClientIp } from '@/lib/rate-limit/ip';

export const PARTNER_SCOPES = [
  'kra:status:read',
  'kra:pin:verify',
  'kra:id:resolve',
  'kra:certificate:status',
  'kra:etims:sync',
] as const;

export type PartnerScope = (typeof PARTNER_SCOPES)[number];
export type PartnerStatus = 'ACTIVE' | 'SUSPENDED' | 'REVOKED';

export interface EnterprisePartnerRecord {
  id: string;
  partnerCode: string;
  name: string;
  portalUrl: string | null;
  webhookUrl: string | null;
  apiKeyId: string;
  apiKeyHash: string;
  hmacSecretEncrypted: string;
  status: PartnerStatus | string;
  scopes: string[];
  rateLimitPerMin: number;
  leaseTtlSeconds: number;
  lastHeartbeatAt?: Date | null;
  activatedAt?: Date | null;
  suspendedAt?: Date | null;
  updatedByEmail?: string | null;
}

export interface PartnerVerificationResult {
  ok: boolean;
  statusCode: number;
  errorCode?:
    | 'MISSING_CREDENTIALS'
    | 'INVALID_TIMESTAMP'
    | 'REPLAY_DETECTED'
    | 'UNKNOWN_PARTNER'
    | 'INVALID_SIGNATURE'
    | 'PARTNER_DEACTIVATED'
    | 'INSUFFICIENT_SCOPE'
    | 'RATE_LIMITED';
  error?: string;
  partner?: EnterprisePartnerRecord;
  correlationId: string;
}

const TIMESTAMP_SKEW_SECONDS = 300;
const NONCE_TTL_SECONDS = 360;

// In-memory replay & rate-limit stores (used when Redis is absent or in unit tests)
const seenNonces = new Map<string, number>();
const partnerRateBuckets = new Map<string, { count: number; resetAtMs: number }>();

let partnerRedis: Redis | null = null;
let partnerRedisDownUntil = 0;

function getPartnerRedis(): Redis | null {
  if (Date.now() < partnerRedisDownUntil) return null;
  if (partnerRedis) return partnerRedis;
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return null;

  try {
    const client = new Redis(redisUrl, {
      connectTimeout: 400,
      commandTimeout: 400,
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      enableOfflineQueue: false,
    });
    client.on('error', () => {
      partnerRedisDownUntil = Date.now() + 30_000;
    });
    partnerRedis = client;
    return client;
  } catch {
    partnerRedisDownUntil = Date.now() + 30_000;
    return null;
  }
}

export function resetEnterprisePartnerStateForTests(): void {
  seenNonces.clear();
  partnerRateBuckets.clear();
}

export function generatePartnerCredentials(): {
  apiKeyId: string;
  hmacSecret: string;
  apiKeyHash: string;
  hmacSecretEncrypted: string;
} {
  const apiKeyId = `akp_${crypto.randomBytes(12).toString('hex')}`;
  const hmacSecret = crypto.randomBytes(32).toString('hex');
  return {
    apiKeyId,
    hmacSecret,
    apiKeyHash: hashOpaqueToken(apiKeyId),
    hmacSecretEncrypted: encryptSensitiveValue(hmacSecret),
  };
}

export function computePartnerHmacSignature(params: {
  hmacSecret: string;
  timestamp: string;
  nonce: string;
  method: string;
  pathname: string;
  rawBody: string;
}): string {
  const bodyHash = crypto.createHash('sha256').update(params.rawBody, 'utf8').digest('hex');
  const canonical = [
    params.timestamp,
    params.nonce,
    params.method.toUpperCase(),
    params.pathname,
    bodyHash,
  ].join('.');

  return crypto.createHmac('sha256', params.hmacSecret).update(canonical, 'utf8').digest('hex');
}

export function computeWebhookHmacSignature(params: {
  hmacSecret: string;
  timestamp: string;
  rawBody: string;
}): string {
  const payload = `${params.timestamp}.${params.rawBody}`;
  return crypto.createHmac('sha256', params.hmacSecret).update(payload, 'utf8').digest('hex');
}

export function maskTargetIdentifier(params: { pin?: string; nationalId?: string }): string | null {
  if (params.pin) {
    return maskPin(params.pin);
  }
  if (params.nationalId) {
    const clean = params.nationalId.trim();
    return clean.length >= 4 ? `****${clean.slice(-4)}` : '****';
  }
  return null;
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

async function consumeNonceOnce(apiKeyId: string, nonce: string, nowMs: number): Promise<boolean> {
  const key = `kra:partner:nonce:${apiKeyId}:${nonce}`;
  const redis = getPartnerRedis();
  if (redis) {
    try {
      const res = await redis.set(key, '1', 'EX', NONCE_TTL_SECONDS, 'NX');
      return res === 'OK';
    } catch {
      partnerRedisDownUntil = Date.now() + 30_000;
    }
  }

  for (const [k, exp] of seenNonces.entries()) {
    if (exp <= nowMs) seenNonces.delete(k);
  }
  if (seenNonces.has(key)) {
    return false;
  }
  seenNonces.set(key, nowMs + NONCE_TTL_SECONDS * 1000);
  return true;
}

async function checkPartnerRateLimit(
  apiKeyId: string,
  limitPerMin: number,
  nowMs: number
): Promise<boolean> {
  const limit = Math.max(1, limitPerMin || 120);
  const key = `kra:partner:rl:${apiKeyId}`;
  const redis = getPartnerRedis();
  if (redis) {
    try {
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.pexpire(key, 60_000);
      }
      return count <= limit;
    } catch {
      partnerRedisDownUntil = Date.now() + 30_000;
    }
  }

  const bucket = partnerRateBuckets.get(key);
  if (!bucket || nowMs > bucket.resetAtMs) {
    partnerRateBuckets.set(key, { count: 1, resetAtMs: nowMs + 60_000 });
    return true;
  }
  if (bucket.count >= limit) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export async function recordEnterpriseApiAudit(params: {
  partnerId: string;
  endpoint: string;
  action: string;
  maskedTarget?: string | null;
  statusCode: number;
  outcome: 'ALLOWED' | 'BLOCKED_INACTIVE' | 'AUTH_FAILED' | 'RATE_LIMITED' | 'UPSTREAM_ERROR';
  correlationId: string;
  ipAddress?: string | null;
  durationMs?: number;
}): Promise<void> {
  try {
    const db = prisma as unknown as {
      kraEnterpriseApiAudit?: {
        create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
      };
    };
    await db.kraEnterpriseApiAudit?.create({
      data: {
        partnerId: params.partnerId,
        endpoint: params.endpoint,
        action: params.action,
        maskedTarget: params.maskedTarget ?? null,
        statusCode: params.statusCode,
        outcome: params.outcome,
        correlationId: params.correlationId,
        ipAddress: params.ipAddress ?? null,
        durationMs: params.durationMs ?? null,
      },
    });
  } catch (err) {
    log.warn('[recordEnterpriseApiAudit] Audit write warning:', (err as Error)?.message);
  }
}

export async function verifyEnterprisePartnerRequest(
  req: NextRequest,
  rawBody: string,
  options?: {
    requiredScope?: PartnerScope;
    allowInactiveForStatusCheck?: boolean;
    nowMs?: number;
    testPartnerFixture?: EnterprisePartnerRecord | null;
  }
): Promise<PartnerVerificationResult> {
  const correlationId = `kra_m2m_${crypto.randomBytes(6).toString('hex')}`;
  const nowMs = options?.nowMs ?? Date.now();
  const ip = extractClientIp(req);

  const apiKeyId = req.headers.get('x-akubrecah-key-id')?.trim() || '';
  const timestamp = req.headers.get('x-akubrecah-timestamp')?.trim() || '';
  const nonce = req.headers.get('x-akubrecah-nonce')?.trim() || '';
  const signature = req.headers.get('x-akubrecah-signature')?.trim().toLowerCase() || '';

  if (!apiKeyId || !timestamp || !nonce || !signature) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'MISSING_CREDENTIALS',
      error: 'Missing required X-Akubrecah-* authentication headers.',
      correlationId,
    };
  }

  const tsSec = Number(timestamp);
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > TIMESTAMP_SKEW_SECONDS) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'INVALID_TIMESTAMP',
      error: 'Request timestamp is missing or outside the 300-second clock skew window.',
      correlationId,
    };
  }

  let partner: EnterprisePartnerRecord | null = null;
  if (options?.testPartnerFixture !== undefined) {
    partner =
      options.testPartnerFixture && options.testPartnerFixture.apiKeyId === apiKeyId
        ? options.testPartnerFixture
        : null;
  } else {
    try {
      const db = prisma as unknown as {
        kraEnterprisePartner?: {
          findUnique: (args: { where: { apiKeyId: string } }) => Promise<EnterprisePartnerRecord | null>;
          update: (args: {
            where: { id: string };
            data: { lastHeartbeatAt: Date };
          }) => Promise<unknown>;
        };
      };
      partner = (await db.kraEnterprisePartner?.findUnique({ where: { apiKeyId } })) ?? null;
    } catch (err) {
      log.warn('[verifyEnterprisePartnerRequest] DB partner lookup warning:', (err as Error)?.message);
    }
  }

  if (!partner) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'UNKNOWN_PARTNER',
      error: 'Unrecognized enterprise partner API key.',
      correlationId,
    };
  }

  const expectedKeyHash = hashOpaqueToken(apiKeyId);
  if (partner.apiKeyHash !== expectedKeyHash) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'UNKNOWN_PARTNER',
      error: 'Enterprise partner API key hash mismatch.',
      correlationId,
    };
  }

  const hmacSecretPlain = decryptSensitiveValue(partner.hmacSecretEncrypted);
  if (!hmacSecretPlain) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'INVALID_SIGNATURE',
      error: 'Unable to decrypt partner HMAC secret.',
      correlationId,
    };
  }

  const expectedSignature = computePartnerHmacSignature({
    hmacSecret: hmacSecretPlain,
    timestamp,
    nonce,
    method: req.method,
    pathname: req.nextUrl.pathname,
    rawBody,
  });

  if (!timingSafeHexEqual(signature, expectedSignature)) {
    if (options?.testPartnerFixture === undefined) {
      await recordEnterpriseApiAudit({
        partnerId: partner.id,
        endpoint: req.nextUrl.pathname,
        action: 'HMAC_VERIFY',
        statusCode: 401,
        outcome: 'AUTH_FAILED',
        correlationId,
        ipAddress: ip,
      });
    }
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'INVALID_SIGNATURE',
      error: 'Invalid HMAC-SHA256 request signature.',
      correlationId,
    };
  }

  if (nonce.length < 8 || nonce.length > 128) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'REPLAY_DETECTED',
      error: 'Invalid request nonce format.',
      correlationId,
    };
  }

  const nonceFresh = await consumeNonceOnce(apiKeyId, nonce, nowMs);
  if (!nonceFresh) {
    return {
      ok: false,
      statusCode: 401,
      errorCode: 'REPLAY_DETECTED',
      error: 'Request nonce replay detected.',
      correlationId,
    };
  }

  const withinRate = await checkPartnerRateLimit(apiKeyId, partner.rateLimitPerMin, nowMs);
  if (!withinRate) {
    if (options?.testPartnerFixture === undefined) {
      await recordEnterpriseApiAudit({
        partnerId: partner.id,
        endpoint: req.nextUrl.pathname,
        action: 'RATE_LIMIT',
        statusCode: 429,
        outcome: 'RATE_LIMITED',
        correlationId,
        ipAddress: ip,
      });
    }
    return {
      ok: false,
      statusCode: 429,
      errorCode: 'RATE_LIMITED',
      error: 'Partner API rate limit exceeded.',
      correlationId,
    };
  }

  if (partner.status !== 'ACTIVE' && !options?.allowInactiveForStatusCheck) {
    if (options?.testPartnerFixture === undefined) {
      await recordEnterpriseApiAudit({
        partnerId: partner.id,
        endpoint: req.nextUrl.pathname,
        action: 'STATUS_GATE',
        statusCode: 403,
        outcome: 'BLOCKED_INACTIVE',
        correlationId,
        ipAddress: ip,
      });
    }
    return {
      ok: false,
      statusCode: 403,
      errorCode: 'PARTNER_DEACTIVATED',
      error: 'Farmers Enterprise integration is currently deactivated in KRA Admin.',
      partner,
      correlationId,
    };
  }

  if (options?.requiredScope && !partner.scopes.includes(options.requiredScope)) {
    return {
      ok: false,
      statusCode: 403,
      errorCode: 'INSUFFICIENT_SCOPE',
      error: `Partner key lacks required scope '${options.requiredScope}'.`,
      partner,
      correlationId,
    };
  }

  if (options?.testPartnerFixture === undefined) {
    try {
      const db = prisma as unknown as {
        kraEnterprisePartner?: {
          update: (args: {
            where: { id: string };
            data: { lastHeartbeatAt: Date };
          }) => Promise<unknown>;
        };
      };
      await db.kraEnterprisePartner?.update({
        where: { id: partner.id },
        data: { lastHeartbeatAt: new Date(nowMs) },
      });
    } catch {
      // Best-effort heartbeat timestamp update
    }
  }

  return {
    ok: true,
    statusCode: 200,
    partner,
    correlationId,
  };
}

export function isAllowedPartnerWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol === 'http:' &&
      parsed.hostname === 'farmers-enterprise' &&
      (parsed.port === '3010' || parsed.port === '')
    ) {
      return parsed.pathname.startsWith('/api/');
    }
    return isSafeExternalUrl(rawUrl, { allowHttp: false });
  } catch {
    return false;
  }
}

export async function dispatchPartnerActivationWebhook(
  partner: Pick<EnterprisePartnerRecord, 'partnerCode' | 'status' | 'scopes' | 'leaseTtlSeconds' | 'webhookUrl'>,
  hmacSecretPlain: string
): Promise<{ delivered: boolean; statusCode?: number; error?: string }> {
  if (!partner.webhookUrl) {
    return { delivered: false, error: 'No webhookUrl configured for partner.' };
  }

  if (!isAllowedPartnerWebhookUrl(partner.webhookUrl)) {
    return {
      delivered: false,
      error: 'Webhook URL rejected by SSRF policy (requires HTTPS or internal farmers-enterprise:3010).',
    };
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify({
    event: 'partner.status_changed',
    partnerCode: partner.partnerCode,
    status: partner.status,
    scopes: partner.scopes,
    leaseTtlSeconds: partner.leaseTtlSeconds,
    issuedAt: new Date().toISOString(),
  });
  const signature = computeWebhookHmacSignature({
    hmacSecret: hmacSecretPlain,
    timestamp,
    rawBody,
  });

  try {
    const res = await fetch(partner.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Akubrecah-Webhook-Timestamp': timestamp,
        'X-Akubrecah-Webhook-Signature': signature,
      },
      body: rawBody,
      signal: AbortSignal.timeout(5000),
    });
    return {
      delivered: res.ok,
      statusCode: res.status,
      ...(res.ok ? {} : { error: `Webhook returned HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      delivered: false,
      error: (err as Error)?.message || 'Webhook delivery failed.',
    };
  }
}
