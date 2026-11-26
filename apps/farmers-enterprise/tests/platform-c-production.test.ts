import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import proxy from '../src/proxy';
import {
  FARMERS_ADMIN_COOKIE,
  hashEnterprisePassword,
  verifyEnterprisePassword,
  encryptEnterprisePii,
  decryptEnterprisePii,
  signEnterpriseSession,
  verifyEnterpriseSession,
  canViewUnmaskedFarmerPii,
  createSignedDocumentUrl,
  verifySignedDocumentSignature,
  type EnterpriseActor,
} from '../src/lib/auth';
import {
  generateEnterpriseTotpSecret,
  generateEnterpriseTotpCode,
  verifyEnterpriseTotpCode,
} from '../src/lib/session';
import {
  detectAllowedMimeFromMagicBytes,
  sanitizeStorageFileName,
} from '../src/lib/document-storage';
import {
  checkEnterpriseRateLimit,
  resetRateLimitsForTests,
} from '../src/lib/rate-limit';
import {
  processFarmerBatchInChunks,
  validateOnboardingTransition,
} from '../src/lib/farmer-onboarding';
import { evaluateSupplierInvoiceEligibility } from '../src/lib/consent-engine';
import {
  assertEtimsSubmissionAllowed,
  assertInvoiceMutableOrRequireCreditNote,
  validateAndCalculatePurchase,
} from '../src/lib/etims-reverse-invoicing';
import { maskNotificationRecipient } from '../src/lib/notifications';

describe('Platform C — Production Readiness & Security Verification', () => {
  beforeEach(() => {
    resetRateLimitsForTests();
  });

  it('blocks unauthenticated root access to farmers-admin.akubrecah.com BEFORE rewriting to /admin', () => {
    const req = new NextRequest('https://farmers-admin.akubrecah.com/', {
      headers: { host: 'farmers-admin.akubrecah.com' },
    });
    const res = proxy(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/login?surface=admin');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
  });

  it('blocks public self-registration endpoints with 403', () => {
    const req = new NextRequest('https://farmers.akubrecah.com/register', {
      headers: { host: 'farmers.akubrecah.com' },
    });
    const res = proxy(req);
    expect(res.status).toBe(403);
  });

  it('allows authenticated admin cookie on farmers-admin.akubrecah.com root and rewrites to /admin', () => {
    const req = new NextRequest('https://farmers-admin.akubrecah.com/', {
      headers: {
        host: 'farmers-admin.akubrecah.com',
        cookie: `${FARMERS_ADMIN_COOKIE}=signed.token`,
      },
    });
    const res = proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });

  it('isolates portal vs admin session signatures and validates TOTP with replay protection', () => {
    const hash = hashEnterprisePassword('EnterprisePass!2026');
    expect(verifyEnterprisePassword('EnterprisePass!2026', hash)).toBe(true);
    expect(verifyEnterprisePassword('WrongPassword!2026', hash)).toBe(false);

    const enc = encryptEnterprisePii('28451903');
    expect(decryptEnterprisePii(enc)).toBe('28451903');

    const token = signEnterpriseSession({
      sessionId: 's1',
      userId: 'u1',
      email: 'officer@client.co.ke',
      fullName: 'Field Officer',
      role: 'CLIENT_FIELD_OFFICER',
      adminScope: 'CLIENT_OPERATIONS',
      surface: 'FARMERS_PORTAL',
      mfaVerified: true,
      exp: Date.now() + 60_000,
    });

    expect(verifyEnterpriseSession(token, 'FARMERS_PORTAL')).not.toBeNull();
    expect(verifyEnterpriseSession(token, 'FARMERS_ADMIN')).toBeNull();

    const secret = generateEnterpriseTotpSecret();
    const now = 1_795_500_000_000;
    const code = generateEnterpriseTotpCode(secret, now);
    expect(verifyEnterpriseTotpCode(secret, code, { userId: 'u1', nowMs: now }).valid).toBe(true);
    expect(verifyEnterpriseTotpCode(secret, code, { userId: 'u1', nowMs: now }).valid).toBe(false);
  });

  it('enforces Akubrecah Project Admin PII denial without active SupportAccessGrant', () => {
    const akubrecahAdmin: EnterpriseActor = {
      userId: 'aku_1',
      email: 'ops@akubrecah.com',
      fullName: 'Akubrecah Engineer',
      role: 'AKUBRECAH_PROJECT_ADMIN',
      adminScope: 'AKUBRECAH_PROJECT_ADMIN',
      mfaVerified: true,
    };

    expect(canViewUnmaskedFarmerPii(akubrecahAdmin, 'f1', null)).toBe(false);
    expect(
      canViewUnmaskedFarmerPii(akubrecahAdmin, 'f1', {
        id: 'g1',
        granteeUserId: 'aku_1',
        scope: 'FARMER_PII_READ',
        expiresAt: new Date(Date.now() + 3600_000),
      })
    ).toBe(true);
  });

  it('validates document magic bytes, sanitizes filenames, and verifies HMAC signed URLs', () => {
    expect(detectAllowedMimeFromMagicBytes(Buffer.from('%PDF-1.7\n'))).toBe('application/pdf');
    expect(detectAllowedMimeFromMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(detectAllowedMimeFromMagicBytes(Buffer.from('<script>alert(1)</script>'))).toBeNull();
    expect(sanitizeStorageFileName('../../etc/passwd')).toBe('passwd');

    const signed = createSignedDocumentUrl({ documentId: 'doc_1', storageKey: 'farmers/f1/id.pdf', ttlSeconds: 300 });
    const url = new URL(`https://farmers.akubrecah.com${signed.signedUrl}`);
    expect(
      verifySignedDocumentSignature({
        documentId: 'doc_1',
        storageKey: 'farmers/f1/id.pdf',
        exp: Number(url.searchParams.get('exp')),
        sig: url.searchParams.get('sig') || '',
      })
    ).toBe(true);
  });

  it('enforces sliding-window rate limiting and notification recipient masking', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await checkEnterpriseRateLimit({ key: 'test_ip', limit: 3, windowSeconds: 60 });
      expect(r.allowed).toBe(true);
    }
    const blocked = await checkEnterpriseRateLimit({ key: 'test_ip', limit: 3, windowSeconds: 60 });
    expect(blocked.allowed).toBe(false);

    expect(maskNotificationRecipient('254712345678')).toBe('2547****678');
    expect(maskNotificationRecipient('grace.kamau@example.co.ke')).toBe('gr***@example.co.ke');
  });

  it('enforces dual-purpose consent, 20-state PIN evidence gate, purchase dedup, and production eTIMS KYC gate', async () => {
    const batch = await processFarmerBatchInChunks({
      rows: [
        { rowNumber: 2, fullName: 'Grace Wanjiru', nationalId: '28451903', phoneNumber: '0712345678', county: 'Nyeri' },
        { rowNumber: 3, fullName: 'Grace Wanjiru', nationalId: '28451903', phoneNumber: '0712345678', county: 'Nyeri' },
      ],
    });
    expect(batch.validRows).toBe(1);
    expect(batch.duplicateRows).toBe(1);

    expect(
      validateOnboardingTransition({
        fromStatus: 'PIN_VALIDATED',
        toStatus: 'PIN_CONFIRMED',
        hasEvidence: false,
      }).allowed
    ).toBe(false);

    expect(
      evaluateSupplierInvoiceEligibility({
        pinStatus: 'PIN_CONFIRMED',
        dataProcessingConsent: 'GRANTED',
        reverseInvoicingConsent: 'PENDING',
        hasActiveSupplierAgreement: true,
        secondaryDeviceStatus: 'ACTIVE',
      }).eligible
    ).toBe(false);

    const p1 = validateAndCalculatePurchase({
      supplierId: 'sup_1',
      purchaseDate: '2026-11-26',
      commodity: 'Fresh Milk',
      quantity: 120,
      unitOfMeasurement: 'LITRE',
      unitPriceKes: 55,
      taxClassificationCode: 'A',
      purchaseLocation: 'Nyeri',
      weighingOrDeliveryRef: 'WS-001',
      procurementOfficerId: 'u_proc',
    });
    expect(p1.valid).toBe(true);
    expect(p1.purchase?.grossAmountKes).toBe(6600);

    expect(
      assertEtimsSubmissionAllowed({
        environment: 'production',
        channel: 'OSCU',
        buyerTin: 'P051234567A',
        buyerKycApproved: false,
        tisApproved: false,
        oscuBaseUrl: 'https://etims-api.kra.go.ke',
        vscuBaseUrl: 'http://127.0.0.1:8088',
      }).allowed
    ).toBe(false);

    expect(
      assertInvoiceMutableOrRequireCreditNote({
        lockedImmutable: true,
        lifecycleStatus: 'ACCEPTED',
      }).mutable
    ).toBe(false);
  });
});
