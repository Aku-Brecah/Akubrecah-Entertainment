import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { isSafeRedirectPath } from '@/lib/edge/routing';
import { sanitizeMarkdownHtml } from '@/components/markdown-content';
import { isSuperAdminCaller, safeCompare } from '@/lib/admin-auth';
import { GET as adminLogoutGet } from '@/app/api/admin/logout/route';

describe('Main Business Portal Readiness — Security & Integrity Regressions', () => {
  describe('Open Redirect Protection (isSafeRedirectPath)', () => {
    it('blocks external URLs, protocol-relative URLs, backslashes, and javascript URIs', () => {
      expect(isSafeRedirectPath('https://evil.example/phish')).toBe(false);
      expect(isSafeRedirectPath('http://evil.example')).toBe(false);
      expect(isSafeRedirectPath('//evil.example/dashboard')).toBe(false);
      expect(isSafeRedirectPath('/\\evil.example')).toBe(false);
      expect(isSafeRedirectPath('javascript:alert(1)')).toBe(false);
      expect(isSafeRedirectPath('')).toBe(false);
    });

    it('allows safe same-origin relative paths', () => {
      expect(isSafeRedirectPath('/admin/crm')).toBe(true);
      expect(isSafeRedirectPath('/articles')).toBe(true);
      expect(isSafeRedirectPath('/admin/user-management?page=2')).toBe(true);
    });
  });

  describe('SSR & Initial-Paint Markdown XSS Sanitization', () => {
    it('strips scripts, inline event handlers, svg/iframe tags, and javascript links', () => {
      const malicious = [
        '<h1>Report</h1>',
        '<script>alert("xss")</script>',
        '<img src="https://example.com/a.png" onerror="alert(1)" />',
        '<svg onload=alert(2)><circle /></svg>',
        '<iframe src="https://evil.com"></iframe>',
        '<a href="javascript:alert(3)">Click</a>',
        '<a href="https://akubrecah.com">Safe Link</a>',
      ].join('\n');

      const sanitized = sanitizeMarkdownHtml(malicious);

      expect(sanitized).toContain('<h1>Report</h1>');
      expect(sanitized).toContain('https://akubrecah.com');
      expect(sanitized).not.toMatch(/<script/i);
      expect(sanitized).not.toMatch(/<svg/i);
      expect(sanitized).not.toMatch(/<iframe/i);
      expect(sanitized).not.toMatch(/onerror\s*=/i);
      expect(sanitized).not.toMatch(/onload\s*=/i);
      expect(sanitized).not.toMatch(/javascript:/i);
    });
  });

  describe('Business Admin Auth & RBAC Helpers', () => {
    it('enforces strict Super Admin role check (fails closed for Admin, Content Editor, null)', () => {
      expect(isSuperAdminCaller(null)).toBe(false);
      expect(isSuperAdminCaller(undefined)).toBe(false);
      expect(isSuperAdminCaller({ userId: 'u1', email: 'a@b.com', role: 'Content Editor' })).toBe(false);
      expect(isSuperAdminCaller({ userId: 'u2', email: 'a@b.com', role: 'Admin' })).toBe(false);
      expect(isSuperAdminCaller({ userId: 'u3', email: 'a@b.com', role: '' })).toBe(false);
      expect(isSuperAdminCaller({ userId: 'u4', email: 'a@b.com', role: 'Super Admin' })).toBe(true);
      expect(isSuperAdminCaller({ userId: 'u5', email: 'owner@b.com', role: 'Platform Owner' })).toBe(true);
    });

    it('performs constant-time secret comparison safely across mismatched lengths', () => {
      expect(safeCompare('secret-123', 'secret-123')).toBe(true);
      expect(safeCompare('secret-123', 'secret-124')).toBe(false);
      expect(safeCompare('short', 'much-longer-secret')).toBe(false);
      expect(safeCompare('', '')).toBe(true);
    });
  });

  describe('CSRF-Safe Admin Logout Endpoint', () => {
    it('rejects GET /api/admin/logout with 405 Method Not Allowed', async () => {
      const res = await adminLogoutGet();
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('POST');
    });
  });

  describe('Google Reviews Honest Fallback (Zero Fabricated Ratings)', () => {
    it('returns null rating and empty reviews instead of hardcoded 4.9 when unconfigured', async () => {
      vi.resetModules();
      vi.doMock('@/lib/prisma', () => ({
        default: {
          siteSetting: { findMany: vi.fn().mockResolvedValue([]) },
        },
      }));
      const prevKey = process.env.GOOGLE_PLACES_API_KEY;
      const prevPlace = process.env.GOOGLE_PLACE_ID;
      delete process.env.GOOGLE_PLACES_API_KEY;
      delete process.env.GOOGLE_PLACE_ID;

      try {
        const { GET } = await import('@/app/api/google-reviews/route');
        const req = new NextRequest('https://akubrecah.com/api/google-reviews');
        const res = await GET(req);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.rating).toBeNull();
        expect(body.totalReviews).toBe(0);
        expect(body.reviews).toEqual([]);
        expect(body.source).toBe('pending_sync');
      } finally {
        if (prevKey !== undefined) process.env.GOOGLE_PLACES_API_KEY = prevKey;
        if (prevPlace !== undefined) process.env.GOOGLE_PLACE_ID = prevPlace;
      }
    });
  });
});
