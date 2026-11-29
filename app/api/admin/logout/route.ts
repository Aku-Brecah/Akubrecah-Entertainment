import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  PORTAL_COOKIE_NAMES,
  hashOpaqueToken,
} from '@/lib/security/independent-auth';

export async function POST(req: NextRequest) {
  const token = req.cookies.get(PORTAL_COOKIE_NAMES.business_admin)?.value;
  if (token) {
    try {
      const db = prisma as any;
      await db.businessSession?.updateMany({
        where: { tokenHash: hashOpaqueToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {
      // Non-fatal if session row unavailable or DB mocked
    }
  }

  const host = req.headers.get('host') || '';
  const isProdDomain = host.includes('akubrecah.com');
  const cookieDomain =
    process.env.NODE_ENV === 'production' && isProdDomain ? '.akubrecah.com' : undefined;

  const response = NextResponse.json({
    success: true,
    message: 'Business Admin session cleared successfully.',
  });

  response.cookies.set(PORTAL_COOKIE_NAMES.business_admin, '', {
    path: '/',
    maxAge: 0,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  });

  // Clear legacy magic-login cookies if any remain on client browsers
  response.cookies.delete('admin_magic_auth');
  response.cookies.delete('admin_magic_client');
  if (cookieDomain) {
    response.cookies.set('admin_magic_auth', '', {
      domain: cookieDomain,
      path: '/',
      maxAge: 0,
      httpOnly: true,
      secure: true,
    });
  }

  return response;
}

export async function GET() {
  return NextResponse.json(
    { success: false, error: 'Method Not Allowed. Use POST to sign out.' },
    { status: 405, headers: { Allow: 'POST' } }
  );
}
