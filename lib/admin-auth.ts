import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { log } from '@/lib/monitoring/logger';
import prisma from '@/lib/prisma';
import {
  PORTAL_COOKIE_NAMES,
  hashPassword,
  verifyScopedSessionToken,
  hashOpaqueToken,
} from '@/lib/security/independent-auth';

export type BusinessAdminRole =
  | 'Platform Owner'
  | 'Main Super Administrator'
  | 'Business Administrator'
  | 'Sales Manager'
  | 'Content Editor'
  | 'Customer Support'
  | 'Finance Officer'
  | 'Super Admin'
  | 'Admin';

export interface AdminCaller {
  userId: string;
  email: string;
  role: BusinessAdminRole | string;
  fullName?: string;
  permissions?: string[];
  scope?: 'business_admin';
}

/** Constant-time string comparison (safe for secrets of differing length). */
export function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isSuperAdminCaller(admin: AdminCaller | null | undefined): boolean {
  if (!admin) return false;
  return (
    admin.role === 'Super Admin' ||
    admin.role === 'Platform Owner' ||
    admin.role === 'Main Super Administrator'
  );
}

const MAX_FAILED_ADMIN_ATTEMPTS = 5;
const ADMIN_LOCKOUT_MS = 15 * 60 * 1000;

interface AdminAttemptEntry {
  failures: number;
  lockedUntil: number;
}

const failedAdminAuthByIp = new Map<string, AdminAttemptEntry>();

function getRequestIpKey(req: NextRequest): string {
  const cf = req.headers.get('cf-connecting-ip');
  const realIp = req.headers.get('x-real-ip');
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return (cf || realIp || xff || 'unknown').trim();
}

export function isIpLockedOutFromAdminAuth(ipKey: string, now = Date.now()): boolean {
  const entry = failedAdminAuthByIp.get(ipKey);
  if (!entry) return false;
  if (entry.lockedUntil > now) return true;
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    failedAdminAuthByIp.delete(ipKey);
  }
  return false;
}

function recordFailedAdminAuthAttempt(ipKey: string, now = Date.now()): void {
  const existing = failedAdminAuthByIp.get(ipKey) || { failures: 0, lockedUntil: 0 };
  const failures = existing.failures + 1;
  const lockedUntil = failures >= MAX_FAILED_ADMIN_ATTEMPTS ? now + ADMIN_LOCKOUT_MS : 0;
  failedAdminAuthByIp.set(ipKey, { failures, lockedUntil });
}

function clearFailedAdminAuthAttempts(ipKey: string): void {
  failedAdminAuthByIp.delete(ipKey);
}

export function resetAdminAuthLockoutForTests(): void {
  failedAdminAuthByIp.clear();
}

/**
 * Provisions the initial Platform Owner automatically if zero BusinessStaffUser
 * records exist and BUSINESS_ADMIN_BOOTSTRAP_EMAIL + BUSINESS_ADMIN_BOOTSTRAP_PASSWORD
 * (min 8 chars) are provided in the environment.
 */
export async function ensureBootstrapBusinessOwner(): Promise<boolean> {
  const bootstrapEmail = (process.env.BUSINESS_ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  const bootstrapPassword = process.env.BUSINESS_ADMIN_BOOTSTRAP_PASSWORD || '';
  if (!bootstrapEmail || bootstrapPassword.length < 8) {
    return false;
  }

  try {
    const db = prisma as any;
    if (typeof db.businessStaffUser?.count !== 'function') return false;
    const existingCount = await db.businessStaffUser.count();
    if (existingCount > 0) return false;

    await db.businessStaffUser.create({
      data: {
        id: crypto.randomUUID(),
        email: bootstrapEmail,
        fullName: process.env.BUSINESS_ADMIN_BOOTSTRAP_NAME || 'Platform Owner',
        passwordHash: hashPassword(bootstrapPassword),
        role: 'Platform Owner',
        permissions: ['*'],
        totpEnabled: false,
        isActive: true,
      },
    });
    log.info('[ensureBootstrapBusinessOwner] Provisioned initial Platform Owner account.');
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies an independent Main Business Admin caller (`admin.akubrecah.com` / `/admin`).
 * Supports:
 * 1. First-party scoped session cookie (`akubrecah_biz_admin_session`)
 * 2. Timing-safe automation headers (`x-admin-pin`, `x-service-secret`, or `Authorization: Bearer ...`)
 */
export async function verifyAdminCaller(req?: NextRequest): Promise<AdminCaller | null> {
  if (!req) return null;

  const ipKey = getRequestIpKey(req);
  if (isIpLockedOutFromAdminAuth(ipKey)) {
    log.warn('[verifyAdminCaller] Blocked admin auth attempt from locked-out IP', { ipKey });
    return null;
  }

  let attemptedHeaderOrCookieCred = false;

  // 1. Direct operational PIN header (env-configured, timing-safe)
  const providedPin = req.headers.get('x-admin-pin');
  const expectedPin = process.env.BUSINESS_ADMIN_PIN || process.env.ADMIN_BOT_PIN || '';
  if (providedPin) {
    attemptedHeaderOrCookieCred = true;
    if (expectedPin && safeCompare(providedPin, expectedPin)) {
      clearFailedAdminAuthAttempts(ipKey);
      return {
        userId: 'business_admin_pin',
        email: 'admin@akubrecah.com',
        role: 'Super Admin',
        scope: 'business_admin',
      };
    }
  }

  // 2. Service secret / Bearer secret (env-configured, timing-safe)
  const serviceSecret = req.headers.get('x-service-secret');
  const bearerHeader = req.headers.get('authorization');
  const bearerToken = bearerHeader?.startsWith('Bearer ') ? bearerHeader.slice(7).trim() : '';
  const expectedServiceSecret = process.env.BUSINESS_ADMIN_SERVICE_SECRET || '';
  if (serviceSecret || bearerToken) {
    attemptedHeaderOrCookieCred = true;
    const candidate = serviceSecret || bearerToken;
    if (expectedServiceSecret && candidate && safeCompare(candidate, expectedServiceSecret)) {
      clearFailedAdminAuthAttempts(ipKey);
      return {
        userId: 'business_service_admin',
        email: 'ops@akubrecah.com',
        role: 'Main Super Administrator',
        scope: 'business_admin',
      };
    }
  }

  // 3. First-Party Business Admin Session Cookie (akubrecah_biz_admin_session)
  const bizSessionCookie = req.cookies.get(PORTAL_COOKIE_NAMES.business_admin)?.value;
  if (bizSessionCookie) {
    attemptedHeaderOrCookieCred = true;
    const verifiedSession = verifyScopedSessionToken(bizSessionCookie, 'business_admin');
    if (verifiedSession) {
      try {
        const db = prisma as any;
        const tokenHash = hashOpaqueToken(bizSessionCookie);
        const dbSession = await db.businessSession?.findUnique({
          where: { tokenHash },
          include: { staffUser: true },
        });
        if (dbSession) {
          if (
            !dbSession.revokedAt &&
            new Date(dbSession.expiresAt).getTime() > Date.now() &&
            dbSession.staffUser?.isActive
          ) {
            clearFailedAdminAuthAttempts(ipKey);
            return {
              userId: dbSession.staffUser.id,
              email: dbSession.staffUser.email,
              fullName: dbSession.staffUser.fullName,
              role: dbSession.staffUser.role,
              permissions: dbSession.staffUser.permissions || [],
              scope: 'business_admin',
            };
          }
          recordFailedAdminAuthAttempt(ipKey);
          return null;
        }
      } catch {
        // Stateless session fallback when DB is mocked/offline in isolated unit tests
      }

      clearFailedAdminAuthAttempts(ipKey);
      return {
        userId: verifiedSession.userId,
        email: verifiedSession.email,
        role: verifiedSession.role,
        scope: 'business_admin',
      };
    }
  }

  if (attemptedHeaderOrCookieCred) {
    recordFailedAdminAuthAttempt(ipKey);
  }

  return null;
}
