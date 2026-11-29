import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  hashPassword,
  verifyPassword,
  encryptSensitiveValue,
  decryptSensitiveValue,
  generateTotpSecret,
  generateCurrentTotpCode,
  verifyTotpCode,
  resetTotpReplayCacheForTests,
  createScopedSessionToken,
  verifyScopedSessionToken,
  generateRotatingAdminDownloadCode,
  verifyRotatingAdminDownloadCode,
} from '@/lib/security/independent-auth';
import {
  authorizeKraAdminCertificateDownload,
  consumeKraAdminDownloadToken,
  resetKraDownloadLockoutsForTests,
} from '@/lib/kra-admin-auth';
import { classifyHost } from '@/lib/edge/routing';

describe('Akubrecah Multi-Portal Ecosystem (Products A & B)', () => {
  beforeEach(() => {
    resetTotpReplayCacheForTests();
    resetKraDownloadLockoutsForTests();
  });

  describe('1. Independent Auth, TOTP MFA & Cross-Domain Session Isolation', () => {
    it('hashes and verifies passwords with scrypt and encrypts TOTP secrets with AES-256-GCM', () => {
      const hash = hashPassword('StrongPass!2026');
      expect(hash.startsWith('scrypt$')).toBe(true);
      expect(verifyPassword('StrongPass!2026', hash)).toBe(true);
      expect(verifyPassword('WrongPass!2026', hash)).toBe(false);

      const secret = generateTotpSecret();
      const encrypted = encryptSensitiveValue(secret);
      expect(encrypted.startsWith('enc1:')).toBe(true);
      expect(decryptSensitiveValue(encrypted)).toBe(secret);
    });

    it('enforces RFC 6238 TOTP verification and blocks replay within the same 30s window', () => {
      const secret = generateTotpSecret();
      const now = 1_795_000_000_000;
      const code = generateCurrentTotpCode(secret, now);
      expect(code).toMatch(/^\d{6}$/);

      expect(verifyTotpCode(secret, code, { nowMs: now }).valid).toBe(true);
      // Replay of same code in same 30s window must fail
      expect(verifyTotpCode(secret, code, { nowMs: now }).valid).toBe(false);
    });

    it('rejects Product A admin session tokens when presented to Product B KRA Admin', () => {
      const bizToken = createScopedSessionToken({
        sessionId: 'sess_1',
        userId: 'staff_1',
        email: 'owner@akubrecah.com',
        role: 'Platform Owner',
        scope: 'business_admin',
        mfaVerified: true,
        exp: Date.now() + 3_600_000,
      });

      expect(verifyScopedSessionToken(bizToken, 'business_admin')).not.toBeNull();
      expect(verifyScopedSessionToken(bizToken, 'kra_admin')).toBeNull();
      expect(verifyScopedSessionToken(bizToken, 'farmers_admin')).toBeNull();
    });
  });

  describe('2. Product B — KRA Admin Step-Up Download Verification & Lockouts', () => {
    it('requires TOTP or rotating code, binds token to target PIN, blocks reuse, and locks out after 5 failures', async () => {
      const secret = generateTotpSecret();
      const validTotp = generateCurrentTotpCode(secret);
      const req = new NextRequest('https://kra-admin.akubrecah.com/api/kra-admin/download-authorize', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.44' },
      });

      const opsAdmin = {
        id: 'kra_adm_1',
        email: 'ops@kra-admin.akubrecah.com',
        fullName: 'KRA Ops',
        role: 'KRA Operations Admin',
        permissions: [],
        mfaVerified: true,
        totpEnabled: true,
      };

      // Finance Auditor cannot download certificates
      const auditorAttempt = await authorizeKraAdminCertificateDownload({
        req,
        admin: { ...opsAdmin, id: 'kra_aud_1', role: 'KRA Finance Auditor' },
        targetPin: 'A012345678B',
        totpCode: validTotp,
        testFixtures: { totpSecretPlain: secret },
      });
      expect(auditorAttempt.authorized).toBe(false);
      expect(auditorAttempt.statusCode).toBe(403);

      // Authorized Operations Admin succeeds with valid TOTP
      const ok = await authorizeKraAdminCertificateDownload({
        req,
        admin: opsAdmin,
        targetPin: 'A012345678B',
        totpCode: validTotp,
        testFixtures: { totpSecretPlain: secret },
      });
      expect(ok.authorized).toBe(true);
      expect(ok.downloadAuthToken).toMatch(/^kradl_/);

      // PIN mismatch must fail
      const wrongPin = await consumeKraAdminDownloadToken({
        rawToken: ok.downloadAuthToken,
        targetPin: 'A999999999Z',
      });
      expect(wrongPin.valid).toBe(false);

      // Matching PIN succeeds once, then replay fails
      const firstConsume = await consumeKraAdminDownloadToken({
        rawToken: ok.downloadAuthToken,
        targetPin: 'A012345678B',
      });
      expect(firstConsume.valid).toBe(true);

      const secondConsume = await consumeKraAdminDownloadToken({
        rawToken: ok.downloadAuthToken,
        targetPin: 'A012345678B',
      });
      expect(secondConsume.valid).toBe(false);

      // 5 consecutive invalid attempts trigger temporary 429 lockout
      const rotated = generateRotatingAdminDownloadCode();
      expect(verifyRotatingAdminDownloadCode(rotated.plainCode, rotated.codeHash, rotated.rotatedAt).valid).toBe(true);
      for (let i = 0; i < 5; i++) {
        await authorizeKraAdminCertificateDownload({
          req: new NextRequest('https://kra-admin.akubrecah.com/api/kra-admin/download-authorize', {
            headers: { 'x-forwarded-for': '203.0.113.88' },
          }),
          admin: { ...opsAdmin, id: 'kra_adm_lock' },
          targetPin: 'A012345678B',
          rotatingCode: 'KRA-ADM-WRONG-CODE',
          testFixtures: { downloadCodeHash: rotated.codeHash, downloadCodeRotatedAt: rotated.rotatedAt },
        });
      }
      const lockedOut = await authorizeKraAdminCertificateDownload({
        req: new NextRequest('https://kra-admin.akubrecah.com/api/kra-admin/download-authorize', {
          headers: { 'x-forwarded-for': '203.0.113.88' },
        }),
        admin: { ...opsAdmin, id: 'kra_adm_lock' },
        targetPin: 'A012345678B',
        rotatingCode: rotated.plainCode,
        testFixtures: { downloadCodeHash: rotated.codeHash, downloadCodeRotatedAt: rotated.rotatedAt },
      });
      expect(lockedOut.authorized).toBe(false);
      expect(lockedOut.statusCode).toBe(429);
    });

    it('requires an admin who does NOT enter the Admin PIN to pay KES 20 on /api/certificate/check-access', async () => {
      const { vi } = await import('vitest');
      vi.resetModules();
      process.env.ADMIN_BOT_PIN = '654321';

      vi.doMock('@clerk/nextjs/server', () => ({
        auth: vi.fn().mockResolvedValue({ userId: 'clerk_admin_1' }),
      }));
      vi.doMock('@/lib/subscription', () => ({
        isAdminUser: vi.fn().mockResolvedValue(true),
        getUserSubscriptionStatus: vi.fn().mockResolvedValue({ isSubscribed: false, subscription: null, userId: 'clerk_admin_1' }),
      }));
      vi.doMock('@/lib/kra-pricing', () => ({
        getPublicKraCertificatePriceKes: vi.fn().mockResolvedValue(20),
      }));

      const { GET } = await import('@/app/api/certificate/check-access/route');

      // 1. Admin WITHOUT x-admin-pin MUST pay KES 20
      const reqWithoutPin = new NextRequest('https://kra.akubrecah.com/api/certificate/check-access');
      const resNoPin = await GET(reqWithoutPin);
      const bodyNoPin = await resNoPin.json();
      expect(bodyNoPin.access).toBe('pay_per_download');
      expect(bodyNoPin.feeKes).toBe(20);
      expect(bodyNoPin.requiresAdminPinForFreeDownload).toBe(true);

      // 2. Admin WITH valid x-admin-pin gets KES 0 access
      const reqWithPin = new NextRequest('https://kra.akubrecah.com/api/certificate/check-access', {
        headers: { 'x-admin-pin': '654321' },
      });
      const resWithPin = await GET(reqWithPin);
      const bodyWithPin = await resWithPin.json();
      expect(bodyWithPin.access).toBe('admin');
      expect(bodyWithPin.feeKes).toBe(0);

      vi.doUnmock('@clerk/nextjs/server');
      vi.doUnmock('@/lib/subscription');
      vi.doUnmock('@/lib/kra-pricing');
    });

    it('classifies farmers.akubrecah.com and farmers-admin.akubrecah.com as isolated Product C hosts', () => {
      const portalHost = classifyHost('farmers.akubrecah.com');
      expect(portalHost.isFarmersSubdomain).toBe(true);
      expect(portalHost.isKraSubdomain).toBe(false);

      const adminHost = classifyHost('farmers-admin.akubrecah.com');
      expect(adminHost.isFarmersAdminSubdomain).toBe(true);
      expect(adminHost.isKraAdminSubdomain).toBe(false);
    });
  });
});
