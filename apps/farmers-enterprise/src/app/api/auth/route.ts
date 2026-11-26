import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { farmersDb } from '../../../lib/db';
import { ensureEnterpriseBootstrap } from '../../../lib/bootstrap';
import {
  FARMERS_PORTAL_COOKIE,
  FARMERS_ADMIN_COOKIE,
  signEnterpriseSession,
  verifyEnterprisePassword,
  hashEnterprisePassword,
  decryptEnterprisePii,
  verifyInviteAndOtp,
  type EnterpriseRole,
  type EnterpriseAdminScope,
} from '../../../lib/auth';
import {
  hashSessionToken,
  resolveEnterpriseRequestSession,
  verifyEnterpriseTotpCode,
  writeEnterpriseAuditLog,
} from '../../../lib/session';
import { checkEnterpriseRateLimit, extractClientIp } from '../../../lib/rate-limit';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

const loginSchema = z.object({
  action: z.literal('login').optional(),
  email: z.string().email(),
  password: z.string().min(1),
  surface: z.enum(['FARMERS_PORTAL', 'FARMERS_ADMIN']).default('FARMERS_PORTAL'),
  totpCode: z.string().optional(),
});

const acceptInviteSchema = z.object({
  action: z.literal('accept_invite'),
  inviteToken: z.string().startsWith('finv_'),
  otpCode: z.string().regex(/^\d{6}$/, 'OTP code must be 6 digits'),
  password: z.string().min(10, 'Password must be at least 10 characters long'),
});

const ADMIN_ELIGIBLE_ROLES: EnterpriseRole[] = [
  'CLIENT_ORG_ADMIN',
  'AKUBRECAH_PROJECT_ADMIN',
];

function roleToAdminScope(role: EnterpriseRole): EnterpriseAdminScope {
  if (role === 'AKUBRECAH_PROJECT_ADMIN') return 'AKUBRECAH_PROJECT_ADMIN';
  if (role === 'CLIENT_ORG_ADMIN') return 'CLIENT_ORG_ADMIN';
  if (role === 'INVITED_FARMER') return 'FARMER_SELF_SERVICE';
  return 'CLIENT_OPERATIONS';
}

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    surface: session.surface,
    user: session.actor,
    activeSupportGrant: session.activeSupportGrant,
  });
}

export async function POST(req: NextRequest) {
  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || 'login');

  if (action === 'logout') {
    const adminToken = req.cookies.get(FARMERS_ADMIN_COOKIE)?.value;
    const portalToken = req.cookies.get(FARMERS_PORTAL_COOKIE)?.value;
    const session = await resolveEnterpriseRequestSession(req);

    const hashes = [adminToken, portalToken]
      .filter((t): t is string => Boolean(t))
      .map(hashSessionToken);

    if (hashes.length > 0) {
      await farmersDb.enterpriseSession
        .updateMany({
          where: { tokenHash: { in: hashes }, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        .catch(() => undefined);
    }

    if (session) {
      await writeEnterpriseAuditLog({
        actorUserId: session.actor.userId,
        actorEmail: session.actor.email,
        actorRole: session.actor.role,
        action: 'LOGOUT',
        resource: 'EnterpriseSession',
        resourceId: session.sessionId,
        ipAddress: ip,
      });
    }

    const res = NextResponse.json({ success: true });
    res.cookies.delete(FARMERS_PORTAL_COOKIE);
    res.cookies.delete(FARMERS_ADMIN_COOKIE);
    return res;
  }

  // Rate limit login & invite acceptance strictly
  const rl = await checkEnterpriseRateLimit({
    key: `auth:${action}:${ip}`,
    limit: 15,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many authentication attempts. Please wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': '60' } }
    );
  }

  if (action === 'login') {
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Valid email and password are required.' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const { password, surface, totpCode } = parsed.data;

    // Ensure bootstrap client/project/admin exist before lookup
    await ensureEnterpriseBootstrap().catch((err) => {
      console.error('[EnterpriseAuth] bootstrap warning:', err);
    });

    const user = await farmersDb.enterpriseUser.findUnique({
      where: { email },
    });

    if (!user || !user.isActive) {
      return NextResponse.json(
        { success: false, error: 'Invalid enterprise credentials or inactive account.' },
        { status: 401 }
      );
    }

    // Brute-force lockout enforcement
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutesLeft = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      return NextResponse.json(
        {
          success: false,
          error: `Account temporarily locked due to repeated failed logins. Try again in ${minutesLeft} minute(s).`,
        },
        { status: 423 }
      );
    }

    const passwordValid = verifyEnterprisePassword(password, user.passwordHash);
    if (!passwordValid) {
      const nextAttempts = user.failedAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      await farmersDb.enterpriseUser.update({
        where: { id: user.id },
        data: {
          failedAttempts: nextAttempts,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) : null,
        },
      });
      await writeEnterpriseAuditLog({
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'LOGIN_FAILED',
        resource: 'EnterpriseUser',
        resourceId: user.id,
        ipAddress: ip,
        details: { failedAttempts: nextAttempts, locked: shouldLock },
      });
      return NextResponse.json(
        { success: false, error: 'Invalid enterprise credentials.' },
        { status: 401 }
      );
    }

    // Enforce admin surface role restriction
    const userRole = user.role as EnterpriseRole;
    if (surface === 'FARMERS_ADMIN' && !ADMIN_ELIGIBLE_ROLES.includes(userRole)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Forbidden: Only Client Organization Administrators and Akubrecah Project Administrators may access the Enterprise Admin surface.',
        },
        { status: 403 }
      );
    }

    // Verify TOTP MFA if enabled on the account
    if (user.totpEnabled && user.totpSecretEncrypted) {
      if (!totpCode) {
        return NextResponse.json(
          {
            success: false,
            requiresTotp: true,
            error: 'Enter your 6-digit authenticator TOTP code to complete sign-in.',
          },
          { status: 200 }
        );
      }
      const secret = decryptEnterprisePii(user.totpSecretEncrypted);
      const totpCheck = secret
        ? verifyEnterpriseTotpCode(secret, totpCode, { userId: user.id })
        : { valid: false, reason: 'TOTP secret decryption error.' };
      if (!totpCheck.valid) {
        return NextResponse.json(
          { success: false, requiresTotp: true, error: totpCheck.reason || 'Invalid TOTP code.' },
          { status: 401 }
        );
      }
    }

    const exp = Date.now() + SESSION_TTL_MS;
    const sessionId = crypto.randomUUID();
    const token = signEnterpriseSession({
      sessionId,
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      role: userRole,
      adminScope: user.adminScope as EnterpriseAdminScope,
      surface,
      farmerId: user.farmerId,
      mfaVerified: true,
      exp,
    });

    await farmersDb.$transaction([
      farmersDb.enterpriseUser.update({
        where: { id: user.id },
        data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
      farmersDb.enterpriseSession.create({
        data: {
          id: sessionId,
          tokenHash: hashSessionToken(token),
          userId: user.id,
          surface,
          ipAddress: ip,
          userAgent: req.headers.get('user-agent')?.slice(0, 255) || null,
          mfaVerifiedAt: new Date(),
          expiresAt: new Date(exp),
        },
      }),
    ]);

    await writeEnterpriseAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'LOGIN',
      resource: 'EnterpriseSession',
      resourceId: sessionId,
      ipAddress: ip,
      details: { surface, totpUsed: user.totpEnabled },
    });

    const redirectTo =
      userRole === 'INVITED_FARMER'
        ? '/farmer'
        : surface === 'FARMERS_ADMIN'
          ? '/admin'
          : '/';

    const res = NextResponse.json({
      success: true,
      surface,
      role: userRole,
      redirectTo,
    });
    res.cookies.set(
      surface === 'FARMERS_ADMIN' ? FARMERS_ADMIN_COOKIE : FARMERS_PORTAL_COOKIE,
      token,
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      }
    );
    return res;
  }

  if (action === 'accept_invite') {
    const parsed = acceptInviteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Valid invitation token, 6-digit OTP, and password (min 10 chars) are required.',
        },
        { status: 400 }
      );
    }

    const { inviteToken, otpCode, password } = parsed.data;
    const tokenHash = crypto.createHash('sha256').update(inviteToken).digest('hex');

    const invite = await farmersDb.enterpriseInvite.findUnique({
      where: { tokenHash },
    });

    if (!invite) {
      return NextResponse.json(
        { success: false, error: 'Invitation not found or invalid.' },
        { status: 404 }
      );
    }

    const check = verifyInviteAndOtp({
      rawInviteToken: inviteToken,
      otpCode,
      storedTokenHash: invite.tokenHash,
      storedOtpHash: invite.otpHash || '',
      expiresAt: invite.expiresAt,
      acceptedAt: invite.acceptedAt,
      revokedAt: invite.revokedAt,
    });

    if (!check.valid) {
      return NextResponse.json({ success: false, error: check.reason }, { status: 400 });
    }

    const role = invite.role as EnterpriseRole;
    const adminScope = roleToAdminScope(role);
    const email = (invite.email || `farmer.${invite.farmerId || invite.id}@invited.local`).toLowerCase();
    const passwordHash = hashEnterprisePassword(password);

    const user = await farmersDb.enterpriseUser.upsert({
      where: { email },
      update: {
        fullName: invite.fullName,
        phone: invite.phone,
        passwordHash,
        role,
        adminScope,
        farmerId: invite.farmerId,
        isActive: true,
        failedAttempts: 0,
        lockedUntil: null,
      },
      create: {
        clientId: invite.clientId,
        email,
        phone: invite.phone,
        fullName: invite.fullName,
        passwordHash,
        role,
        adminScope,
        farmerId: invite.farmerId,
        invitedByUserId: invite.createdById,
        isActive: true,
      },
    });

    await farmersDb.enterpriseInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });

    const surface: 'FARMERS_PORTAL' | 'FARMERS_ADMIN' = ADMIN_ELIGIBLE_ROLES.includes(role)
      ? 'FARMERS_ADMIN'
      : 'FARMERS_PORTAL';
    const exp = Date.now() + SESSION_TTL_MS;
    const sessionId = crypto.randomUUID();
    const token = signEnterpriseSession({
      sessionId,
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      role,
      adminScope,
      surface,
      farmerId: user.farmerId,
      mfaVerified: true,
      exp,
    });

    await farmersDb.enterpriseSession.create({
      data: {
        id: sessionId,
        tokenHash: hashSessionToken(token),
        userId: user.id,
        surface,
        ipAddress: ip,
        userAgent: req.headers.get('user-agent')?.slice(0, 255) || null,
        mfaVerifiedAt: new Date(),
        expiresAt: new Date(exp),
      },
    });

    await writeEnterpriseAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'INVITE_ACCEPTED',
      resource: 'EnterpriseInvite',
      resourceId: invite.id,
      ipAddress: ip,
      details: { role, farmerId: invite.farmerId },
    });

    const redirectTo =
      role === 'INVITED_FARMER'
        ? '/farmer'
        : surface === 'FARMERS_ADMIN'
          ? '/admin'
          : '/';

    const res = NextResponse.json({ success: true, role, surface, redirectTo });
    res.cookies.set(
      surface === 'FARMERS_ADMIN' ? FARMERS_ADMIN_COOKIE : FARMERS_PORTAL_COOKIE,
      token,
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      }
    );
    return res;
  }

  return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
}
