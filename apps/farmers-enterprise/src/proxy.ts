/**
 * Product C — Next.js 16 Edge Proxy for farmers.akubrecah.com & farmers-admin.akubrecah.com
 *
 * Security Invariants:
 *  - Strictly private: no public registration, no search indexing (X-Robots-Tag: noindex, nofollow, noarchive).
 *  - Separates client operational dashboard (farmers.akubrecah.com / custom client hostname)
 *    from dual-scope enterprise administration (farmers-admin.akubrecah.com).
 *  - Enforces authentication cookie check BEFORE rewriting admin root (defense-in-depth; server routes re-verify DB sessions).
 */

import { NextRequest, NextResponse } from 'next/server';
import { FARMERS_PORTAL_COOKIE, FARMERS_ADMIN_COOKIE } from './lib/auth';

const PUBLIC_PATHS = ['/login', '/invite', '/api/auth', '/api/health'];

function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self';"
  );
  return response;
}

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
    host === 'farmers-admin.akubrecah.com' ||
    host.startsWith('farmers-admin.') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/');

  // Block any attempt at public self-registration
  if (pathname.startsWith('/sign-up') || pathname.startsWith('/register')) {
    return applySecurityHeaders(
      new NextResponse(
        JSON.stringify({
          error:
            'Public registration is disabled. Access is strictly by invitation or administrator provisioning.',
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );
  }

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  // Enforce session cookie presence BEFORE any rewrite on non-public UI routes
  if (!isPublic && !pathname.startsWith('/api/')) {
    const hasAdminCookie = Boolean(request.cookies.get(FARMERS_ADMIN_COOKIE)?.value);
    const hasPortalCookie = Boolean(request.cookies.get(FARMERS_PORTAL_COOKIE)?.value);
    const authorizedCookiePresent = isAdminHost
      ? hasAdminCookie
      : hasPortalCookie || hasAdminCookie;

    if (!authorizedCookiePresent) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('surface', isAdminHost ? 'admin' : 'portal');
      return applySecurityHeaders(NextResponse.redirect(loginUrl, 307));
    }
  }

  // Rewrite root of farmers-admin.akubrecah.com to /admin (only after cookie check passed)
  if (
    (host === 'farmers-admin.akubrecah.com' || host.startsWith('farmers-admin.')) &&
    pathname === '/'
  ) {
    return applySecurityHeaders(NextResponse.rewrite(new URL('/admin', request.url)));
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
