import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, extractClientIp } from '@/lib/rate-limit';
import { validateCsrfRequest } from '@/lib/security/csrf';
import {
  classifyHost,
  canonicalTargetForLegacyVercelHost,
} from '@/lib/edge/routing';

const BLOCKED_SCANNERS = [/sqlmap/i, /nikto/i, /nessus/i, /dirbuster/i, /acunetix/i, /havij/i];

const ADMIN_CLEAN_PATHS = [
  '/login',
  '/crm',
  '/customers',
  '/leads',
  '/sales',
  '/catalogue',
  '/orders',
  '/quotations',
  '/invoices',
  '/reports',
  '/staff',
  '/notifications',
  '/contracts',
  '/articles',
  '/projects',
  '/inquiries',
  '/messages',
  '/brand',
  '/system-health',
  '/system-logs',
  '/user-management',
  '/role-access',
  '/settings',
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const ip = extractClientIp(request);
  const userAgent = request.headers.get('user-agent') || '';

  // 1. Block known vulnerability scanners
  if (BLOCKED_SCANNERS.some((p) => p.test(userAgent))) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  // 2. CSRF protection for state-changing API requests (Origin & Sec-Fetch-Site verification)
  if (pathname.startsWith('/api/')) {
    const csrfCheck = validateCsrfRequest(request);
    if (!csrfCheck.allowed) {
      return new NextResponse(
        JSON.stringify({
          error: 'Forbidden: Cross-site request blocked by CSRF policy.',
        }),
        {
          status: 403,
          headers: {
            'Content-Type': 'application/json',
            'X-Content-Type-Options': 'nosniff',
          },
        }
      );
    }
  }

  // 3. Rate limiting for API routes
  let rateLimitHeaders: Record<string, string> | null = null;
  if (pathname.startsWith('/api/')) {
    const rate = await checkRateLimit(ip, pathname);
    rateLimitHeaders = {
      'X-RateLimit-Limit': String(rate.limit),
      'X-RateLimit-Remaining': String(rate.remaining),
      'X-RateLimit-Reset': String(rate.resetSec),
      'X-RateLimit-Engine': rate.engine,
    };

    if (!rate.allowed) {
      return new NextResponse(
        JSON.stringify({
          error: 'Too many requests. Please slow down and try again later.',
          retryAfterSeconds: rate.resetSec,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(rate.resetSec),
            ...rateLimitHeaders,
          },
        }
      );
    }
  }

  // 4. Path traversal protection
  if (pathname.includes('..') || pathname.includes('%2e')) {
    return new NextResponse('Bad Request', { status: 400 });
  }

  // 5. Host routing & Standalone Repo Isolation
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').toLowerCase();
  const hostInfo = classifyHost(host);
  const {
    isWwwDomain,
    isAdminSubdomain,
    isKraSubdomain,
    isKraAdminSubdomain,
    isFarmersSubdomain,
    isFarmersAdminSubdomain,
    isLocalhost,
    isLegacyVercelHost,
  } = hostInfo;

  if (isWwwDomain) {
    const canonicalUrl = new URL(pathname + request.nextUrl.search, 'https://akubrecah.com');
    return NextResponse.redirect(canonicalUrl, 301);
  }

  if (isLegacyVercelHost) {
    const targetBase = canonicalTargetForLegacyVercelHost(host);
    const redirectUrl = new URL(pathname + request.nextUrl.search, targetBase);
    const redirectResponse = NextResponse.redirect(redirectUrl, 301);
    redirectResponse.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return redirectResponse;
  }

  // Misdirected standalone portals fail closed with 421 if ever routed here
  if (isFarmersSubdomain || isFarmersAdminSubdomain || isKraSubdomain || isKraAdminSubdomain) {
    return new NextResponse(
      JSON.stringify({
        error: 'Misdirected Request: This domain is served by its own dedicated standalone deployment.',
      }),
      {
        status: 421,
        headers: {
          'Content-Type': 'application/json',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        },
      }
    );
  }

  // Hand off KRA portal & KRA admin paths to standalone KRA deployment
  if (pathname === '/retrieval-portal' || pathname.startsWith('/retrieval-portal/') || pathname.startsWith('/pin-checker') || pathname.startsWith('/sign-in') || pathname.startsWith('/sign-up')) {
    const kraUrl = new URL(
      pathname.startsWith('/sign-in') || pathname.startsWith('/sign-up') ? pathname : '/',
      'https://kra.akubrecah.com'
    );
    kraUrl.search = request.nextUrl.search;
    return NextResponse.redirect(kraUrl, 307);
  }
  if (pathname === '/kra-admin' || pathname.startsWith('/kra-admin/')) {
    const kraAdminUrl = new URL(
      pathname === '/kra-admin' ? '/' : pathname.replace(/^\/kra-admin/, '') || '/',
      'https://kra-admin.akubrecah.com'
    );
    kraAdminUrl.search = request.nextUrl.search;
    return NextResponse.redirect(kraAdminUrl, 307);
  }

  // Route /admin on non-admin production hosts to https://admin.akubrecah.com
  if (!isAdminSubdomain && !isLocalhost) {
    if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      const targetAdminUrl = new URL(
        pathname === '/admin' ? '/' : pathname.replace(/^\/admin/, '') || '/',
        'https://admin.akubrecah.com'
      );
      targetAdminUrl.search = request.nextUrl.search;
      return NextResponse.redirect(targetAdminUrl, 307);
    }
  }

  let response: NextResponse;
  if (isAdminSubdomain) {
    if (pathname === '/') {
      response = NextResponse.rewrite(new URL('/admin', request.url));
    } else if (pathname === '/admin' || pathname === '/admin/' || pathname === '/dashboard' || pathname === '/dashboard/') {
      const cleanUrl = new URL('/', request.url);
      cleanUrl.search = request.nextUrl.search;
      return NextResponse.redirect(cleanUrl, 307);
    } else if (ADMIN_CLEAN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
      response = NextResponse.rewrite(new URL('/admin' + pathname, request.url));
    } else if (
      pathname.startsWith('/about') ||
      pathname.startsWith('/services') ||
      pathname.startsWith('/careers') ||
      pathname.startsWith('/products') ||
      pathname === '/faq' ||
      pathname === '/contact'
    ) {
      const agencyUrl = new URL(pathname + request.nextUrl.search, 'https://akubrecah.com');
      return NextResponse.redirect(agencyUrl, 307);
    } else {
      response = NextResponse.next();
    }
  } else {
    response = NextResponse.next();
  }

  if (isAdminSubdomain || pathname.startsWith('/admin')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }

  if (rateLimitHeaders) {
    for (const [headerKey, headerVal] of Object.entries(rateLimitHeaders)) {
      response.headers.set(headerKey, headerVal);
    }
  }
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-XSS-Protection', '1; mode=block');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  return response;
}

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
