/**
 * Product A — Independent Business Admin Authentication & Staff Management API
 * Domain boundary: admin.akubrecah.com (and /admin on localhost)
 *
 * Supports:
 *  - Independent BusinessStaffUser login (email + password + optional RFC 6238 TOTP MFA)
 *  - First-boot Platform Owner creation (`action: 'bootstrap_owner'`) when 0 staff exist
 *  - Domain-scoped HttpOnly session cookie (`akubrecah_biz_admin_session`)
 *  - Role-based access control across Business Admin roles
 */

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  verifyAdminCaller,
  isSuperAdminCaller,
  ensureBootstrapBusinessOwner,
} from '@/lib/admin-auth';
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

function issueSessionResponse(
  staff: { id: string; email: string; fullName: string; role: string; totpEnabled: boolean },
  sessionToken: string
) {
  const res = NextResponse.json({
    success: true,
    staff: {
      id: staff.id,
      email: staff.email,
      fullName: staff.fullName,
      role: staff.role,
      totpEnabled: Boolean(staff.totpEnabled),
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

export async function GET(req: NextRequest) {
  const caller = await verifyAdminCaller(req);
  const db = prisma as any;

  if (!caller) {
    let bootstrapAvailable = false;
    try {
      await ensureBootstrapBusinessOwner();
      const count = await db.businessStaffUser?.count();
      bootstrapAvailable = Number(count || 0) === 0;
    } catch {
      bootstrapAvailable = false;
    }

    return NextResponse.json(
      { authenticated: false, bootstrapAvailable },
      { status: 401 }
    );
  }

  let staffList: any[] = [];
  try {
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

    const clientIp =
      req.headers.get('cf-connecting-ip') ||
      req.headers.get('x-real-ip') ||
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'unknown';

    if (action === 'bootstrap_owner') {
      const existingCount = Number((await db.businessStaffUser?.count()) || 0);
      if (existingCount > 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'Initial owner account is already configured. Please sign in with your staff credentials.',
          },
          { status: 403 }
        );
      }

      const email = String(body.email || '').trim().toLowerCase();
      const fullName = String(body.fullName || 'Platform Owner').trim();
      const password = String(body.password || '');

      if (!email || !email.includes('@') || fullName.length < 2 || password.length < 8) {
        return NextResponse.json(
          {
            success: false,
            error: 'Valid email, full name, and a password of at least 8 characters are required.',
          },
          { status: 400 }
        );
      }

      const ownerId = crypto.randomUUID();
      const owner = await db.businessStaffUser.create({
        data: {
          id: ownerId,
          email,
          fullName,
          passwordHash: hashPassword(password),
          role: 'Platform Owner',
          permissions: ['*'],
          totpEnabled: false,
          isActive: true,
          lastLoginAt: new Date(),
        },
      });

      const sessionId = crypto.randomUUID();
      const expMs = Date.now() + 8 * 60 * 60 * 1000;
      const sessionToken = createScopedSessionToken({
        sessionId,
        userId: owner.id,
        email: owner.email,
        role: owner.role,
        scope: 'business_admin',
        mfaVerified: false,
        exp: expMs,
      });

      await db.businessSession?.create({
        data: {
          id: sessionId,
          tokenHash: hashOpaqueToken(sessionToken),
          staffUserId: owner.id,
          ipAddress: clientIp,
          userAgent: req.headers.get('user-agent') || 'unknown',
          mfaVerified: false,
          expiresAt: new Date(expMs),
        },
      });

      return issueSessionResponse(owner, sessionToken);
    }

    if (action === 'login') {
      await ensureBootstrapBusinessOwner();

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
          { success: false, error: 'Invalid credentials.' },
          { status: 401 }
        );
      }

      if (staff.lockedUntil && new Date(staff.lockedUntil).getTime() > Date.now()) {
        return NextResponse.json(
          { success: false, error: 'Account temporarily locked due to failed attempts. Retry later.' },
          { status: 423 }
        );
      }

      if (!verifyPassword(password, staff.passwordHash)) {
        const nextFailed = (staff.failedAttempts || 0) + 1;
        await db.businessStaffUser?.update({
          where: { id: staff.id },
          data: {
            failedAttempts: nextFailed,
            lockedUntil: nextFailed >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
          },
        });
        return NextResponse.json(
          { success: false, error: 'Invalid credentials.' },
          { status: 401 }
        );
      }

      if (staff.totpEnabled && staff.totpSecretEncrypted) {
        if (!totpCode) {
          return NextResponse.json(
            { success: false, requiresMfa: true, error: 'Enter your 6-digit TOTP authenticator code.' },
            { status: 401 }
          );
        }
        const secret = decryptSensitiveValue(staff.totpSecretEncrypted);
        const totpResult = secret ? verifyTotpCode(secret, totpCode) : { valid: false };
        if (!totpResult.valid) {
          return NextResponse.json(
            { success: false, requiresMfa: true, error: 'Invalid authenticator code.' },
            { status: 401 }
          );
        }
      }

      const sessionId = crypto.randomUUID();
      const expMs = Date.now() + 8 * 60 * 60 * 1000;
      const sessionToken = createScopedSessionToken({
        sessionId,
        userId: staff.id,
        email: staff.email,
        role: staff.role,
        scope: 'business_admin',
        mfaVerified: Boolean(staff.totpEnabled),
        exp: expMs,
      });

      await db.businessSession?.create({
        data: {
          id: sessionId,
          tokenHash: hashOpaqueToken(sessionToken),
          staffUserId: staff.id,
          ipAddress: clientIp,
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

      return issueSessionResponse(staff, sessionToken);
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

    if (action === 'update_staff') {
      const caller = await verifyAdminCaller(req);
      if (!caller || !isSuperAdminCaller(caller)) {
        return NextResponse.json(
          { success: false, error: 'Only Platform Owner or Main Super Administrator can update staff roles.' },
          { status: 403 }
        );
      }

      const targetId = String(body.staffId || '').trim();
      if (!targetId) {
        return NextResponse.json({ success: false, error: 'staffId is required.' }, { status: 400 });
      }

      const nextData: Record<string, any> = {};
      if (typeof body.role === 'string') {
        if (!ALLOWED_BUSINESS_ROLES.includes(body.role as any)) {
          return NextResponse.json({ success: false, error: 'Invalid staff role.' }, { status: 400 });
        }
        nextData.role = body.role;
      }
      if (typeof body.isActive === 'boolean') {
        if (targetId === caller.userId && body.isActive === false) {
          return NextResponse.json({ success: false, error: 'You cannot deactivate your own active session.' }, { status: 400 });
        }
        nextData.isActive = body.isActive;
      }

      const updated = await db.businessStaffUser?.update({
        where: { id: targetId },
        data: nextData,
        select: { id: true, email: true, fullName: true, role: true, isActive: true },
      });

      return NextResponse.json({ success: true, staff: updated });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err: any) {
    if (err?.code === 'P2021' || String(err?.message || '').includes('does not exist in the current database')) {
      return NextResponse.json(
        {
          success: false,
          code: 'MIGRATION_REQUIRED',
          error:
            'Business Admin database tables are not yet initialized. Run `npx prisma db push` or `npx prisma migrate deploy`.',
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
