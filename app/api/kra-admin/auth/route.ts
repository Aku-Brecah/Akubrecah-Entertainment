/**
 * Product B — Independent KRA Administration Authentication & Staff Provisioning API
 * Domain boundary: kra-admin.akubrecah.com
 *
 * Completely separate from Product A (admin.akubrecah.com) and Product C (farmers-admin.akubrecah.com).
 */

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyKraAdminCaller } from '@/lib/kra-admin-auth';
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
  generateRotatingAdminDownloadCode,
} from '@/lib/security/independent-auth';

export const ALLOWED_KRA_ADMIN_ROLES = [
  'KRA Super Administrator',
  'KRA Operations Admin',
  'KRA Finance Auditor',
  'KRA Support Officer',
] as const;

export async function GET(req: NextRequest) {
  const admin = await verifyKraAdminCaller(req);
  if (!admin) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  let admins: any[] = [];
  try {
    const db = prisma as any;
    admins =
      (await db.kraAdminUser?.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          totpEnabled: true,
          downloadCodeRotatedAt: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
      })) || [];
  } catch {
    admins = [];
  }

  return NextResponse.json({
    authenticated: true,
    admin,
    roles: ALLOWED_KRA_ADMIN_ROLES,
    administrators: admins,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'login');
    const db = prisma as any;

    // 1. Independent KRA Admin Login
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

      const kraAdmin = await db.kraAdminUser?.findUnique({ where: { email } });
      if (!kraAdmin || !kraAdmin.isActive) {
        return NextResponse.json(
          { success: false, error: 'Invalid KRA administrator credentials.' },
          { status: 401 }
        );
      }

      if (kraAdmin.lockedUntil && new Date(kraAdmin.lockedUntil).getTime() > Date.now()) {
        return NextResponse.json(
          { success: false, error: 'KRA administrator account is temporarily locked. Try again in 15 minutes.' },
          { status: 429 }
        );
      }

      if (!verifyPassword(password, kraAdmin.passwordHash)) {
        const nextFails = (kraAdmin.failedLoginAttempts || 0) + 1;
        await db.kraAdminUser?.update({
          where: { id: kraAdmin.id },
          data: {
            failedLoginAttempts: nextFails,
            ...(nextFails >= 5 ? { lockedUntil: new Date(Date.now() + 15 * 60 * 1000) } : {}),
          },
        });
        return NextResponse.json(
          { success: false, error: 'Invalid KRA administrator credentials.' },
          { status: 401 }
        );
      }

      if (kraAdmin.totpEnabled && kraAdmin.totpSecretEncrypted) {
        if (!totpCode) {
          return NextResponse.json(
            {
              success: false,
              requiresMfa: true,
              error: 'Enter your 6-digit TOTP authenticator code to complete KRA Admin login.',
            },
            { status: 401 }
          );
        }
        const secretPlain = decryptSensitiveValue(kraAdmin.totpSecretEncrypted);
        const verifiedTotp = secretPlain
          ? verifyTotpCode(secretPlain, totpCode, { preventReplay: false })
          : { valid: false };
        if (!verifiedTotp.valid) {
          return NextResponse.json(
            { success: false, error: 'Invalid 6-digit TOTP authenticator code.' },
            { status: 401 }
          );
        }
      }

      const sessionId = crypto.randomUUID();
      const expMs = Date.now() + 6 * 60 * 60 * 1000; // 6 hours
      const sessionToken = createScopedSessionToken({
        sessionId,
        userId: kraAdmin.id,
        email: kraAdmin.email,
        role: kraAdmin.role,
        scope: 'kra_admin',
        mfaVerified: Boolean(kraAdmin.totpEnabled),
        exp: expMs,
      });

      const ip =
        req.headers.get('cf-connecting-ip') ||
        req.headers.get('x-real-ip') ||
        req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        'unknown';

      await db.kraAdminSession?.create({
        data: {
          id: sessionId,
          tokenHash: hashOpaqueToken(sessionToken),
          kraAdminId: kraAdmin.id,
          ipAddress: ip,
          userAgent: req.headers.get('user-agent') || 'unknown',
          mfaVerifiedAt: kraAdmin.totpEnabled ? new Date() : null,
          expiresAt: new Date(expMs),
        },
      });

      await db.kraAdminUser?.update({
        where: { id: kraAdmin.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        },
      });

      const res = NextResponse.json({
        success: true,
        admin: {
          id: kraAdmin.id,
          email: kraAdmin.email,
          fullName: kraAdmin.fullName,
          role: kraAdmin.role,
          totpEnabled: kraAdmin.totpEnabled,
        },
      });

      res.cookies.set(PORTAL_COOKIE_NAMES.kra_admin, sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 6 * 60 * 60,
      });

      return res;
    }

    // 2. Logout
    if (action === 'logout') {
      const cookieToken = req.cookies.get(PORTAL_COOKIE_NAMES.kra_admin)?.value;
      if (cookieToken) {
        try {
          await db.kraAdminSession?.updateMany({
            where: { tokenHash: hashOpaqueToken(cookieToken) },
            data: { revokedAt: new Date() },
          });
        } catch {}
      }
      const res = NextResponse.json({ success: true });
      res.cookies.delete(PORTAL_COOKIE_NAMES.kra_admin);
      return res;
    }

    // 3. Provision / Bootstrap KRA Administrator
    if (action === 'create_kra_admin') {
      const caller = await verifyKraAdminCaller(req);
      const bootstrapSecret = req.headers.get('x-admin-pin') || '';
      const expectedBootstrap = process.env.ADMIN_BOT_PIN || '';
      const isBootstrapAllowed =
        Boolean(expectedBootstrap) &&
        bootstrapSecret.length === expectedBootstrap.length &&
        crypto.timingSafeEqual(Buffer.from(bootstrapSecret), Buffer.from(expectedBootstrap));

      if ((!caller || caller.role !== 'KRA Super Administrator') && !isBootstrapAllowed) {
        return NextResponse.json(
          { success: false, error: 'Only a KRA Super Administrator can provision KRA admin accounts.' },
          { status: 403 }
        );
      }

      const email = String(body.email || '').trim().toLowerCase();
      const fullName = String(body.fullName || '').trim();
      const password = String(body.password || '');
      const role = String(body.role || 'KRA Operations Admin');

      if (!email || !fullName || password.length < 8) {
        return NextResponse.json(
          { success: false, error: 'Email, full name, and password (min 8 chars) are required.' },
          { status: 400 }
        );
      }

      if (!ALLOWED_KRA_ADMIN_ROLES.includes(role as any)) {
        return NextResponse.json({ success: false, error: 'Invalid KRA Admin role.' }, { status: 400 });
      }

      const passwordHash = hashPassword(password);
      const totpPlain = generateTotpSecret();
      const totpSecretEncrypted = encryptSensitiveValue(totpPlain);
      const rotatedCode = generateRotatingAdminDownloadCode();

      const saved = await db.kraAdminUser?.upsert({
        where: { email },
        update: {
          fullName,
          passwordHash,
          role,
          totpSecretEncrypted,
          totpEnabled: true,
          downloadCodeHash: rotatedCode.codeHash,
          downloadCodeRotatedAt: rotatedCode.rotatedAt,
          isActive: true,
        },
        create: {
          id: crypto.randomUUID(),
          email,
          fullName,
          passwordHash,
          role,
          totpSecretEncrypted,
          totpEnabled: true,
          downloadCodeHash: rotatedCode.codeHash,
          downloadCodeRotatedAt: rotatedCode.rotatedAt,
          isActive: true,
        },
      });

      // Security requirement 4.3: Only return the initial enrollment secret once during interactive provisioning
      return NextResponse.json({
        success: true,
        admin: {
          id: saved?.id,
          email,
          fullName,
          role,
          totpEnabled: true,
        },
        totpEnrollment: {
          secret: totpPlain,
          otpauthUri: buildTotpOtpAuthUri({
            secret: totpPlain,
            accountEmail: email,
            issuer: 'Akubrecah KRA Admin',
          }),
        },
      });
    }

    // 4. Rotate One-Time Download Verification Code (requires live TOTP verification)
    if (action === 'rotate_download_code') {
      const caller = await verifyKraAdminCaller(req);
      if (!caller) {
        return NextResponse.json({ success: false, error: 'KRA Admin login required.' }, { status: 401 });
      }
      const totpCode = String(body.totpCode || '').trim();
      const dbAdmin = await db.kraAdminUser?.findUnique({ where: { id: caller.id } });
      const totpSecret = dbAdmin?.totpSecretEncrypted
        ? decryptSensitiveValue(dbAdmin.totpSecretEncrypted)
        : null;

      if (!totpSecret || !verifyTotpCode(totpSecret, totpCode).valid) {
        return NextResponse.json(
          { success: false, error: 'A valid 6-digit TOTP code is required to rotate your backup download code.' },
          { status: 401 }
        );
      }

      const rotated = generateRotatingAdminDownloadCode();
      await db.kraAdminUser?.update({
        where: { id: caller.id },
        data: {
          downloadCodeHash: rotated.codeHash,
          downloadCodeRotatedAt: rotated.rotatedAt,
        },
      });

      return NextResponse.json({
        success: true,
        rotatedAt: rotated.rotatedAt.toISOString(),
        expiresInMinutes: 15,
        oneTimeCode: rotated.plainCode,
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
            'KRA Admin database tables are not yet initialized. Run `npx prisma db push` or `npx prisma migrate deploy` to apply prisma/migrations/20261126_multi_portal_isolation/migration.sql.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { success: false, error: err?.message || 'KRA Admin authentication error.' },
      { status: 500 }
    );
  }
}
