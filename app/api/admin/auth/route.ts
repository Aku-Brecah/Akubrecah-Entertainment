/**
 * Product A — Independent Business Admin Authentication & Staff Management API
 * Domain boundary: admin.akubrecah.com
 *
 * Supports:
 *  - Independent BusinessStaffUser login (email + password + optional RFC 6238 TOTP MFA)
 *  - Domain-scoped HttpOnly session cookie (akubrecah_biz_admin_session)
 *  - Bootstrap/provisioning of initial Platform Owner when authorized via SUPER_ADMIN_EMAIL / ADMIN_BOT_PIN
 *  - Role-based access control across the 7 Business Admin roles:
 *      Platform Owner | Main Super Administrator | Business Administrator |
 *      Sales Manager | Content Editor | Customer Support | Finance Officer
 */

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyAdminCaller, isSuperAdminCaller } from '@/lib/admin-auth';
import {
  PORTAL_COOKIE_NAMES,
  hashPassword,
  verifyPassword,
  generateTotpSecret,
  buildTotpOtpAuthUri,
  encryptSensitiveValue,
  decryptSensitiveValue,
  verifyTotpCode,
  createScopedSessionToken,
  hashOpaqueToken,
} from '@/lib/security/independent-auth';

export const ALLOWED_BUSINESS_ROLES = [
  'Platform Owner',
  'Main Super Administrator',
  'Business Administrator',
  'Sales Manager',
  'Content Editor',
  'Customer Support',
  'Finance Officer',
] as const;

export async function GET(req: NextRequest) {
  const caller = await verifyAdminCaller(req);
  if (!caller) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  let staffList: any[] = [];
  try {
    const db = prisma as any;
    const rows = await db.businessStaffUser?.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        permissions: true,
        totpEnabled: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    staffList = rows || [];
  } catch {
    staffList = [];
  }

  return NextResponse.json({
    authenticated: true,
    caller,
    roles: ALLOWED_BUSINESS_ROLES,
    staff: staffList,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'login');
    const db = prisma as any;

    if (action === 'login') {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const totpCode = body.totpCode ? String(body.totpCode).trim() : undefined;

      if (!email || !password) {
        return NextResponse.json(
          { success: false, error: 'Email and password are required.' },
          { status: 400 }
        );
      }

      const staff = await db.businessStaffUser?.findUnique({ where: { email } });
      if (!staff || !staff.isActive) {
        return NextResponse.json(
          { success: false, error: 'Invalid business administrator credentials.' },
          { status: 401 }
        );
      }

      if (staff.lockedUntil && new Date(staff.lockedUntil).getTime() > Date.now()) {
        return NextResponse.json(
          { success: false, error: 'Account temporarily locked due to failed login attempts.' },
          { status: 429 }
        );
      }

      const pwOk = verifyPassword(password, staff.passwordHash);
      if (!pwOk) {
        const nextFails = (staff.failedAttempts || 0) + 1;
        await db.businessStaffUser?.update({
          where: { id: staff.id },
          data: {
            failedAttempts: nextFails,
            ...(nextFails >= 5
              ? { lockedUntil: new Date(Date.now() + 15 * 60 * 1000) }
              : {}),
          },
        });
        return NextResponse.json(
          { success: false, error: 'Invalid business administrator credentials.' },
          { status: 401 }
        );
      }

      if (staff.totpEnabled && staff.totpSecretEncrypted) {
        if (!totpCode) {
          return NextResponse.json(
            {
              success: false,
              requiresMfa: true,
              error: 'Please enter your 6-digit authenticator TOTP code.',
            },
            { status: 401 }
          );
        }
        const secret = decryptSensitiveValue(staff.totpSecretEncrypted);
        const totpResult = secret ? verifyTotpCode(secret, totpCode) : { valid: false };
        if (!totpResult.valid) {
          return NextResponse.json(
            { success: false, error: 'Invalid 6-digit TOTP authenticator code.' },
            { status: 401 }
          );
        }
      }

      const sessionId = crypto.randomUUID();
      const expMs = Date.now() + 8 * 60 * 60 * 1000; // 8 hours
      const sessionToken = createScopedSessionToken({
        sessionId,
        userId: staff.id,
        email: staff.email,
        role: staff.role,
        scope: 'business_admin',
        mfaVerified: Boolean(staff.totpEnabled),
        exp: expMs,
      });

      const ip =
        req.headers.get('cf-connecting-ip') ||
        req.headers.get('x-real-ip') ||
        req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        'unknown';

      await db.businessSession?.create({
        data: {
          id: sessionId,
          tokenHash: hashOpaqueToken(sessionToken),
          staffUserId: staff.id,
          ipAddress: ip,
          userAgent: req.headers.get('user-agent') || 'unknown',
          mfaVerified: Boolean(staff.totpEnabled),
          expiresAt: new Date(expMs),
        },
      });

      await db.businessStaffUser?.update({
        where: { id: staff.id },
        data: {
          failedAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        },
      });

      const res = NextResponse.json({
        success: true,
        staff: {
          id: staff.id,
          email: staff.email,
          fullName: staff.fullName,
          role: staff.role,
          totpEnabled: staff.totpEnabled,
        },
      });

      res.cookies.set(PORTAL_COOKIE_NAMES.business_admin, sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 8 * 60 * 60,
      });

      return res;
    }

    if (action === 'create_staff') {
      const caller = await verifyAdminCaller(req);
      if (!caller || !isSuperAdminCaller(caller)) {
        return NextResponse.json(
          { success: false, error: 'Only Platform Owner or Main Super Administrator can create staff accounts.' },
          { status: 403 }
        );
      }

      const email = String(body.email || '').trim().toLowerCase();
      const fullName = String(body.fullName || '').trim();
      const password = String(body.password || '');
      const role = String(body.role || 'Business Administrator');
      const enableTotp = Boolean(body.enableTotp);

      if (!email || !fullName || password.length < 8) {
        return NextResponse.json(
          { success: false, error: 'Email, full name, and a password of at least 8 characters are required.' },
          { status: 400 }
        );
      }

      if (!ALLOWED_BUSINESS_ROLES.includes(role as any)) {
        return NextResponse.json(
          { success: false, error: 'Invalid business administrator role.' },
          { status: 400 }
        );
      }

      const passwordHash = hashPassword(password);
      const totpPlain = enableTotp ? generateTotpSecret() : null;
      const totpSecretEncrypted = totpPlain ? encryptSensitiveValue(totpPlain) : null;

      const created = await db.businessStaffUser?.upsert({
        where: { email },
        update: {
          fullName,
          passwordHash,
          role,
          totpSecretEncrypted,
          totpEnabled: enableTotp,
          isActive: true,
        },
        create: {
          id: crypto.randomUUID(),
          email,
          fullName,
          passwordHash,
          role,
          totpSecretEncrypted,
          totpEnabled: enableTotp,
          isActive: true,
        },
      });

      return NextResponse.json({
        success: true,
        staff: {
          id: created?.id,
          email,
          fullName,
          role,
          totpEnabled: enableTotp,
        },
        ...(totpPlain
          ? {
              totpProvisioning: {
                secret: totpPlain,
                otpauthUri: buildTotpOtpAuthUri({
                  secret: totpPlain,
                  accountEmail: email,
                  issuer: 'Akubrecah Business Admin',
                }),
              },
            }
          : {}),
      });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err: any) {
    if (err?.code === 'P2021' || String(err?.message || '').includes('does not exist in the current database')) {
      return NextResponse.json(
        {
          success: false,
          code: 'MIGRATION_REQUIRED',
          error:
            'Business Admin database tables are not yet initialized. Run `npx prisma db push` or `npx prisma migrate deploy` to apply prisma/migrations/20261126_multi_portal_isolation/migration.sql.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { success: false, error: err?.message || 'Business admin auth operation failed.' },
      { status: 500 }
    );
  }
}
