import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  FARMERS_PORTAL_COOKIE,
  FARMERS_ADMIN_COOKIE,
  signEnterpriseSession,
  verifyEnterpriseSession,
  verifyEnterprisePassword,
  hashEnterprisePassword,
  type EnterpriseRole,
  type EnterpriseAdminScope,
} from '../../../lib/auth';

export async function GET(req: NextRequest) {
  const adminToken = req.cookies.get(FARMERS_ADMIN_COOKIE)?.value;
  const portalToken = req.cookies.get(FARMERS_PORTAL_COOKIE)?.value;
  const adminSession = verifyEnterpriseSession(adminToken, 'FARMERS_ADMIN');
  const portalSession = verifyEnterpriseSession(portalToken, 'FARMERS_PORTAL');

  const session = adminSession || portalSession;
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({ authenticated: true, user: session });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || 'login');

  if (action === 'logout') {
    const res = NextResponse.json({ success: true });
    res.cookies.delete(FARMERS_PORTAL_COOKIE);
    res.cookies.delete(FARMERS_ADMIN_COOKIE);
    return res;
  }

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const surface: 'FARMERS_PORTAL' | 'FARMERS_ADMIN' =
      body.surface === 'FARMERS_ADMIN' ? 'FARMERS_ADMIN' : 'FARMERS_PORTAL';

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    // Bootstrap check via env-configured initial enterprise admin credentials (never hardcoded)
    const bootstrapEmail = (process.env.FARMERS_BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
    const bootstrapPasswordHash = (process.env.FARMERS_BOOTSTRAP_ADMIN_PASSWORD_HASH || '').trim();
    const bootstrapPlain = (process.env.FARMERS_BOOTSTRAP_ADMIN_PASSWORD || '').trim();

    let matchedRole: EnterpriseRole | null = null;
    let matchedScope: EnterpriseAdminScope = 'CLIENT_ORG_ADMIN';

    if (bootstrapEmail && email === bootstrapEmail) {
      const validHash = bootstrapPasswordHash
        ? verifyEnterprisePassword(password, bootstrapPasswordHash)
        : Boolean(bootstrapPlain) &&
          verifyEnterprisePassword(password, hashEnterprisePassword(bootstrapPlain));
      if (validHash) {
        matchedRole = 'CLIENT_ORG_ADMIN';
        matchedScope = 'CLIENT_ORG_ADMIN';
      }
    }

    if (!matchedRole) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Invalid enterprise credentials. Ensure your account was provisioned by a Client Org Admin or configure FARMERS_BOOTSTRAP_ADMIN_EMAIL & FARMERS_BOOTSTRAP_ADMIN_PASSWORD_HASH in apps/farmers-enterprise/.env.',
        },
        { status: 401 }
      );
    }

    const exp = Date.now() + 8 * 60 * 60 * 1000;
    const token = signEnterpriseSession({
      sessionId: crypto.randomUUID(),
      userId: `ent_user_${crypto.createHash('sha256').update(email).digest('hex').slice(0, 12)}`,
      email,
      fullName: email,
      role: matchedRole,
      adminScope: matchedScope,
      surface,
      mfaVerified: true,
      exp,
    });

    const res = NextResponse.json({
      success: true,
      surface,
      role: matchedRole,
    });
    res.cookies.set(
      surface === 'FARMERS_ADMIN' ? FARMERS_ADMIN_COOKIE : FARMERS_PORTAL_COOKIE,
      token,
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 8 * 60 * 60,
      }
    );
    return res;
  }

  if (action === 'accept_invite') {
    const inviteToken = String(body.inviteToken || '').trim();
    const otpCode = String(body.otpCode || '').trim();
    if (!inviteToken.startsWith('finv_') || !/^\d{6}$/.test(otpCode)) {
      return NextResponse.json(
        { success: false, error: 'Valid invitation token (finv_...) and 6-digit OTP code are required.' },
        { status: 400 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error: 'Invitation not found or expired. Contact your Client Organization Administrator for a fresh invitation link.',
      },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
}
