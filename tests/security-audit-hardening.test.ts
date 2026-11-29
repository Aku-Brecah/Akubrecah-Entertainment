import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { safeJsonLdStringify } from '@/components/seo/site-schema';
import { sanitizeMarkdownHtml } from '@/components/markdown-content';
import { validateCsrfRequest } from '@/lib/security/csrf';
import {
  isPrivateOrMetadataHost,
  isSafeExternalUrl,
  validateProxyUrl,
} from '@/lib/security/ssrf';
import {
  verifyAdminCaller,
  isIpLockedOutFromAdminAuth,
  resetAdminAuthLockoutForTests,
} from '@/lib/admin-auth';
import { getTierForRoute } from '@/lib/rate-limit/tiers';

describe('Security Audit Hardening Suite', () => {
  describe('SEC-03: XSS Prevention (JSON-LD & Markdown HTML Sanitizer)', () => {
    it('escapes </script> breakout payloads in JSON-LD structured data', () => {
      const maliciousPayload = {
        '@context': 'https://schema.org',
        headline: 'Engineering Guide </script><script>window.__xss=1</script>',
        description: 'A & B <img src=x onerror=alert(1)>',
      };
      const serialized = safeJsonLdStringify(maliciousPayload);

      expect(serialized).not.toContain('</script>');
      expect(serialized).not.toContain('<script>');
      expect(serialized).toContain('\\u003c/script\\u003e');
      expect(serialized).toContain('\\u0026');
      expect(JSON.parse(serialized)).toEqual(maliciousPayload);
    });

    it('neutralizes entity-obfuscated javascript:, data:, srcdoc, and CSS expression XSS in markdown HTML', () => {
      const dirty = [
        '<p>Hello</p>',
        '<a href="javascript:alert(1)">Click1</a>',
        '<a href="jav&#x09;ascript:alert(2)">Click2</a>',
        '<a href="&#106;avascript:alert(3)">Click3</a>',
        '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">Click4</a>',
        '<img src="https://akubrecah.com/logo.png" onerror="alert(5)" />',
        '<div srcdoc="<script>alert(6)</script>" style="width: expression(alert(7))">Box</div>',
        '<a href="https://kra.akubrecah.com">SafeLink</a>',
      ].join('\n');

      const clean = sanitizeMarkdownHtml(dirty);

      expect(clean).not.toMatch(/javascript:/i);
      expect(clean).not.toContain('&#x09;');
      expect(clean).not.toContain('&#106;');
      expect(clean).not.toContain('data:text/html');
      expect(clean).not.toContain('onerror=');
      expect(clean).not.toContain('srcdoc=');
      expect(clean).not.toContain('expression(');
      expect(clean).toContain('href="https://kra.akubrecah.com"');
    });
  });

  describe('SEC-04: SSRF & Private/Metadata IP Blocking', () => {
    it('blocks loopback, RFC1918 private networks, and cloud metadata IPs', () => {
      const blockedTargets = [
        'localhost',
        '127.0.0.1',
        '10.0.0.1',
        '172.16.0.10',
        '192.168.1.254',
        '169.254.169.254',
        'metadata.google.internal',
        'service.internal',
      ];

      for (const target of blockedTargets) {
        expect(isPrivateOrMetadataHost(target)).toBe(true);
        expect(isSafeExternalUrl(`http://${target}/latest/meta-data/`, { allowHttp: true })).toBe(false);
        expect(validateProxyUrl(`http://${target}:8080`)).toBeNull();
      }
    });

    it('allows legitimate external HTTPS endpoints and public proxy hosts', () => {
      expect(isPrivateOrMetadataHost('kra.akubrecah.com')).toBe(false);
      expect(isSafeExternalUrl('https://kra.akubrecah.com/api/enterprise/v1/status')).toBe(true);
      expect(validateProxyUrl('https://proxy.akubrecah.com:8443')).toBe('https://proxy.akubrecah.com:8443');
      expect(validateProxyUrl('file:///etc/passwd')).toBeNull();
    });
  });

  describe('SEC-07: CSRF Origin & Sec-Fetch-Site Validation', () => {
    it('allows GET requests and trusted same-origin POST requests', () => {
      const getReq = new NextRequest('https://akubrecah.com/api/articles', {
        method: 'GET',
      });
      expect(validateCsrfRequest(getReq).allowed).toBe(true);

      const postReq = new NextRequest('https://admin.akubrecah.com/api/admin/auth', {
        method: 'POST',
        headers: {
          origin: 'https://admin.akubrecah.com',
          'sec-fetch-site': 'same-origin',
        },
      });
      expect(validateCsrfRequest(postReq).allowed).toBe(true);
    });

    it('blocks cross-site state-changing POST requests from untrusted origins or null origin', () => {
      const evilOriginReq = new NextRequest('https://admin.akubrecah.com/api/admin/settings', {
        method: 'POST',
        headers: {
          origin: 'https://evil-phishing.example.com',
          'sec-fetch-site': 'cross-site',
        },
      });
      expect(validateCsrfRequest(evilOriginReq).allowed).toBe(false);

      const nullOriginReq = new NextRequest('https://akubrecah.com/api/inquiries', {
        method: 'POST',
        headers: { origin: 'null' },
      });
      expect(validateCsrfRequest(nullOriginReq).allowed).toBe(false);
    });
  });

  describe('SEC-08 & SEC-09: Business Admin Brute-Force Lockout & Rate-Limit Tiers', () => {
    beforeEach(() => {
      resetAdminAuthLockoutForTests();
      process.env.BUSINESS_ADMIN_PIN = '987654';
    });

    it('locks out an IP after 5 consecutive failed x-admin-pin attempts even if valid PIN is sent next', async () => {
      const testIp = '203.0.113.77';

      for (let i = 0; i < 5; i++) {
        const badReq = new NextRequest('https://admin.akubrecah.com/api/admin/overview', {
          headers: {
            'x-forwarded-for': testIp,
            'x-admin-pin': `wrong-pin-${i}`,
          },
        });
        expect(await verifyAdminCaller(badReq)).toBeNull();
      }

      expect(isIpLockedOutFromAdminAuth(testIp)).toBe(true);

      const validPinReqFromLockedIp = new NextRequest('https://admin.akubrecah.com/api/admin/overview', {
        headers: {
          'x-forwarded-for': testIp,
          'x-admin-pin': '987654',
        },
      });
      expect(await verifyAdminCaller(validPinReqFromLockedIp)).toBeNull();

      const validPinReqFromCleanIp = new NextRequest('https://admin.akubrecah.com/api/admin/overview', {
        headers: {
          'x-forwarded-for': '198.51.100.12',
          'x-admin-pin': '987654',
        },
      });
      const validCaller = await verifyAdminCaller(validPinReqFromCleanIp);
      expect(validCaller?.role).toBe('Super Admin');
    });

    it('enforces tighter rate-limit tiers on /api/admin/auth and /api/admin/overview', () => {
      expect(getTierForRoute('/api/admin/auth').tierKey).toBe('strict');
      expect(getTierForRoute('/api/admin/overview').tierKey).toBe('lookup');
    });
  });
});
