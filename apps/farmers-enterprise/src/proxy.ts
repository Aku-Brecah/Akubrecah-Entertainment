/**
 * Product C — Next.js 16 Edge Proxy for farmers.akubrecah.com & farmers-admin.akubrecah.com
 *
 * Security Invariants:
 *  - Strictly private: no public registration, no search indexing (X-Robots-Tag: noindex, nofollow, noarchive).
 *  - Separates client operational dashboard (farmers.akubrecah.com / custom client hostname)
 *    from dual-scope enterprise administration (farmers-admin.akubrecah.com).
 *  - Enforces authentication cookies on protected pages (defense-in-depth; server routes re-verify).
 */

import { NextRequest, NextResponse } from 'next/server';
import { FARMERS_PORTAL_COOKIE, FARMERS_ADMIN_COOKIE } from './lib/auth';

const PUBLIC_PATHS = ['/login', '/invite', '/api/auth', '/api/health'];

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  )
    .toLowerCase()
    .split(':')[0] || '';

  const isAdminHost =
    host === 'farmers-admin.akubrecah.com' || host.startsWith('farmers-admin.');

  // Block any attempt at public self-registration
  if (pathname.startsWith('/sign-up') || pathname.startsWith('/register')) {
    return new NextResponse(
      JSON.stringify({
        error: 'Public registration is disabled. Access is strictly by invitation or administrator provisioning.',
      }),
      {
        status: 403,
        headers: {
          'Content-Type': 'application/json',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        },
      }
    );
  }

  let response: NextResponse;

  // Rewrite root of farmers-admin.akubrecah.com to /admin
  if (isAdminHost && pathname === '/') {
    response = NextResponse.rewrite(new URL('/admin', request.url));
  } else {
    // Check session cookie presence for non-public UI routes (API routes verify cryptographically)
    const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (!isPublic && !pathname.startsWith('/api/')) {
      const expectedCookie = isAdminHost ? FARMERS_ADMIN_COOKIE : FARMERS_PORTAL_COOKIE;
      const hasCookie = Boolean(request.cookies.get(expectedCookie)?.value);
      if (!hasCookie) {
        const loginUrl = new URL('/login', request.url);
        loginUrl.searchParams.set('surface', isAdminHost ? 'admin' : 'portal');
        return NextResponse.redirect(loginUrl, 307);
      }
    }
    response = NextResponse.next();
  }

  response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
