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
import {
  canViewUnmaskedFarmerPii,
  canBrowseFarmerDirectory,
  createExpiringInvitation,
  verifyInviteAndOtp,
  createSignedDocumentUrl,
  verifySignedDocumentSignature,
  type EnterpriseActor,
} from '@/apps/farmers-enterprise/src/lib/auth';
import {
  processFarmerBatchInChunks,
  generateImportErrorReportCsv,
  validateOnboardingTransition,
  verifyFarmerPinViaAuthorizedChannel,
  type RawFarmerImportRow,
} from '@/apps/farmers-enterprise/src/lib/farmer-onboarding';
import {
  buildFarmerConsentNotice,
  evaluateSupplierInvoiceEligibility,
} from '@/apps/farmers-enterprise/src/lib/consent-engine';
import {
  validateAndCalculatePurchase,
  prepareReverseInvoice,
  assertEtimsSubmissionAllowed,
  assertInvoiceMutableOrRequireCreditNote,
  buildEtimsCreditNotePayload,
} from '@/apps/farmers-enterprise/src/lib/etims-reverse-invoicing';
import {
  buildEnterpriseFinancialReport,
  exportReportRowsToCsv,
} from '@/apps/farmers-enterprise/src/lib/enterprise-reports';
import { composeFarmerInvoiceNotificationText } from '@/apps/farmers-enterprise/src/lib/notifications';

describe('Akubrecah Multi-Portal Ecosystem & Private Enterprise Platform', () => {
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
  });

  describe('3. Product C — Private Access, Dual-Scope Isolation & Signed Document URLs', () => {
    it('enforces farmer self-only access, finance PII stripping, and time-boxed Akubrecah support grants', () => {
      const farmerActor: EnterpriseActor = {
        userId: 'u_farmer',
        email: 'farmer1@example.co.ke',
        fullName: 'Grace Wanjiru',
        role: 'INVITED_FARMER',
        adminScope: 'FARMER_SELF_SERVICE',
        farmerId: 'farmer_001',
        mfaVerified: true,
      };
      expect(canBrowseFarmerDirectory(farmerActor)).toBe(false);
      expect(canViewUnmaskedFarmerPii(farmerActor, 'farmer_001')).toBe(true);
      expect(canViewUnmaskedFarmerPii(farmerActor, 'farmer_002')).toBe(false);

      const financeActor: EnterpriseActor = {
        userId: 'u_fin',
        email: 'finance@client.co.ke',
        fullName: 'Finance Officer',
        role: 'CLIENT_FINANCE_OFFICER',
        adminScope: 'CLIENT_OPERATIONS',
        mfaVerified: true,
      };
      expect(canViewUnmaskedFarmerPii(financeActor, 'farmer_001')).toBe(false);

      const akubrecahTechAdmin: EnterpriseActor = {
        userId: 'u_aku_tech',
        email: 'tech@akubrecah.com',
        fullName: 'Akubrecah Support Engineer',
        role: 'AKUBRECAH_PROJECT_ADMIN',
        adminScope: 'AKUBRECAH_PROJECT_ADMIN',
        mfaVerified: true,
      };
      // Denied by default without explicit client-approved SupportAccessGrant
      expect(canViewUnmaskedFarmerPii(akubrecahTechAdmin, 'farmer_001')).toBe(false);
      // Allowed strictly during active grant window
      expect(
        canViewUnmaskedFarmerPii(akubrecahTechAdmin, 'farmer_001', {
          id: 'grant_1',
          granteeUserId: 'u_aku_tech',
          scope: 'FARMER_PII_READ',
          expiresAt: new Date(Date.now() + 600_000),
        })
      ).toBe(true);

      // Expiring invite + OTP verification
      const inv = createExpiringInvitation(24);
      expect(
        verifyInviteAndOtp({
          rawInviteToken: inv.rawInviteToken,
          otpCode: inv.otpCode,
          storedTokenHash: inv.tokenHash,
          storedOtpHash: inv.otpHash,
          expiresAt: inv.expiresAt,
        }).valid
      ).toBe(true);

      // Signed document URL verification
      const signed = createSignedDocumentUrl({ documentId: 'doc_1', storageKey: 'private/farmers/doc_1.pdf', ttlSeconds: 120 });
      const urlObj = new URL(`https://farmers.akubrecah.com${signed.signedUrl}`);
      expect(
        verifySignedDocumentSignature({
          documentId: 'doc_1',
          storageKey: 'private/farmers/doc_1.pdf',
          exp: Number(urlObj.searchParams.get('exp')),
          sig: urlObj.searchParams.get('sig') || '',
        })
      ).toBe(true);
    });
  });

  describe('4. Product C Module 1 & 2 — 10,000-Farmer Bulk Import, 20-State Lifecycle & Dual Consent', () => {
    it('reliably processes 10,000 farmer records in resumable chunks with deduplication and error CSV export', async () => {
      const rows: RawFarmerImportRow[] = [];
      for (let i = 1; i <= 10000; i++) {
        const nationalId = String(20000000 + i);
        const phone = `07${String(10000000 + (i % 89999999)).slice(0, 8)}`;
        rows.push({
          rowNumber: i,
          farmerReference: `COOP-${i}`,
          fullName: `Farmer Test${i}`,
          nationalId: i === 500 ? '20000001' : nationalId, // Intentional duplicate of row 1
          phoneNumber: i === 600 ? 'INVALID' : phone, // Intentional invalid phone
          county: i % 2 === 0 ? 'Nyeri' : 'Meru',
          cooperative: 'Highland Produce Coop',
          existingKraPin: i % 3 === 0 ? `A${String(100000000 + i).slice(0, 9)}B` : '',
        });
      }

      const result = await processFarmerBatchInChunks({ rows, chunkSize: 500 });
      expect(result.totalRows).toBe(10000);
      expect(result.chunksProcessed).toBe(20);
      expect(result.validRows).toBe(9998);
      expect(result.duplicateRows).toBe(1);
      expect(result.invalidRows).toBe(1);
      expect(result.existingPinRows).toBeGreaterThan(3300);

      // Re-importing the first 50 rows must create ZERO duplicates
      const existingHashes = new Set(result.acceptedFarmers.map((f) => f.nationalIdHash));
      const reimport = await processFarmerBatchInChunks({
        rows: rows.slice(0, 50),
        existingNationalIdHashes: existingHashes,
      });
      expect(reimport.validRows).toBe(0);
      expect(reimport.duplicateRows).toBe(50);

      const errorCsv = generateImportErrorReportCsv(result.errors);
      expect(errorCsv).toContain('Original Row Number,Farmer Reference,Invalid Field,Validation Error,Required Correction');
      expect(errorCsv).toContain('500,COOP-500,national_id');
      expect(errorCsv).toContain('600,COOP-600,phone_number');
    });

    it('enforces 20-status transitions, genuine KRA evidence, and separate Reverse Invoicing consent', async () => {
      // Cannot mark PIN_CONFIRMED without genuine KRA evidence
      expect(
        validateOnboardingTransition({
          fromStatus: 'PIN_VALIDATED',
          toStatus: 'PIN_CONFIRMED',
          hasEvidence: false,
        }).allowed
      ).toBe(false);

      // Separate consent notices have distinct hashes
      const c1 = buildFarmerConsentNotice('DATA_PROCESSING_AND_PIN_ASSISTANCE');
      const c2 = buildFarmerConsentNotice('ETIMS_REVERSE_INVOICING');
      expect(c1.wordingHash).not.toBe(c2.wordingHash);

      // PIN registration consent alone does NOT unlock eTIMS Reverse Invoicing
      const notEligible = evaluateSupplierInvoiceEligibility({
        pinStatus: 'PIN_CONFIRMED',
        dataProcessingConsent: 'GRANTED',
        reverseInvoicingConsent: 'PENDING',
        hasActiveSupplierAgreement: true,
        secondaryDeviceStatus: 'ACTIVE',
      });
      expect(notEligible.eligible).toBe(false);

      // Official channel never claims an unrestricted bulk KRA PIN API exists when unapproved
      const pinCheck = await verifyFarmerPinViaAuthorizedChannel({ pin: 'A012345678B' });
      expect(pinCheck.mode).toBe('ASSISTED_CASE_WORKFLOW');
    });
  });

  describe('5. Product C Module 3 — eTIMS Reverse Invoicing, Production KYC Gate, Credit Notes & Reports', () => {
    it('blocks duplicate purchases, enforces buyer KYC/TIS gate in production, enforces immutability, and strips PII for finance reports', () => {
      const seenKeys = new Set<string>();
      const p1 = validateAndCalculatePurchase(
        {
          supplierId: 'sup_001',
          purchaseDate: '2026-11-26',
          commodity: 'Fresh Arabica Coffee Cherry',
          quantity: 120.5,
          unitOfMeasurement: 'KG',
          unitPriceKes: 85,
          taxClassificationCode: 'A',
          purchaseLocation: 'Nyeri Factory 02',
          weighingOrDeliveryRef: 'WGH-2026-0091',
          procurementOfficerId: 'proc_01',
        },
        seenKeys
      );
      expect(p1.valid).toBe(true);
      expect(p1.purchase?.grossAmountKes).toBe(10242.5);
      seenKeys.add(p1.purchase!.idempotencyKey);

      // Duplicate purchase rejected
      const pDup = validateAndCalculatePurchase(
        {
          supplierId: 'sup_001',
          purchaseDate: '2026-11-26',
          commodity: 'Fresh Arabica Coffee Cherry',
          quantity: 120.5,
          unitOfMeasurement: 'KG',
          unitPriceKes: 85,
          taxClassificationCode: 'A',
          purchaseLocation: 'Nyeri Factory 02',
          weighingOrDeliveryRef: 'WGH-2026-0091',
          procurementOfficerId: 'proc_01',
        },
        seenKeys
      );
      expect(pDup.valid).toBe(false);

      // Prepare reverse invoice for fully eligible seller
      const prep = prepareReverseInvoice({
        purchaseRef: p1.purchase!.purchaseRef,
        purchaseValidated: true,
        sellerEligibility: {
          pinStatus: 'PIN_CONFIRMED',
          dataProcessingConsent: 'GRANTED',
          reverseInvoicingConsent: 'GRANTED',
          hasActiveSupplierAgreement: true,
          secondaryDeviceStatus: 'ACTIVE',
        },
        buyerTin: 'P051234567K',
        sellerTin: 'A012345678B',
        secondaryDeviceRef: 'KRA-SD-0001',
        commodity: 'Fresh Arabica Coffee Cherry',
        quantity: 120.5,
        unitPriceKes: 85,
        grossAmountKes: 10242.5,
        taxAmountKes: 0,
        netAmountKes: 10242.5,
        taxClassificationCode: 'A',
        etimsChannel: 'OSCU',
        etimsEnvironment: 'sandbox',
      });
      expect(prep.ready).toBe(true);

      // Production submission strictly BLOCKED when buyer KYC or TIS is not approved
      const prodGate = assertEtimsSubmissionAllowed({
        environment: 'production',
        channel: 'OSCU',
        buyerTin: 'P051234567K',
        buyerKycApproved: false,
        tisApproved: false,
        oscuBaseUrl: 'https://etims-api.kra.go.ke',
        vscuBaseUrl: 'http://127.0.0.1:8088',
      });
      expect(prodGate.allowed).toBe(false);

      // Transmitted invoice is immutable -> must issue approved Credit Note
      expect(
        assertInvoiceMutableOrRequireCreditNote({
          lockedImmutable: true,
          lifecycleStatus: 'ACCEPTED',
        }).mutable
      ).toBe(false);

      const cn = buildEtimsCreditNotePayload({
        originalInvoiceNumber: 'RINV-2026-0001',
        originalKraReceiptNumber: 'KRA-RCPT-9988',
        reasonCode: 'QUANTITY_ADJUSTMENT',
        reasonDescription: 'Weighbridge recalibration adjustment (-5kg)',
        correctedAmountKes: 425,
        correctedTaxKes: 0,
        approvedByUserId: 'fin_admin_1',
      });
      expect(cn.valid).toBe(true);

      // Farmer notification never exposes raw National ID or KRA PIN
      const notifText = composeFarmerInvoiceNotificationText({
        farmerName: 'Grace Wanjiru',
        invoiceReference: 'RINV-2026-0001',
        purchaseDate: '2026-11-26',
        commodity: 'Coffee Cherry',
        quantity: 120.5,
        unitOfMeasurement: 'KG',
        amountKes: 10242.5,
      });
      expect(notifText).toContain('RINV-2026-0001');
      expect(notifText).toContain('No fee is charged to you');

      // Finance officer report strips identity PII columns
      const finReport = buildEnterpriseFinancialReport(
        {
          userId: 'u_fin',
          email: 'fin@client.co.ke',
          fullName: 'Finance',
          role: 'CLIENT_FINANCE_OFFICER',
          adminScope: 'CLIENT_OPERATIONS',
          mfaVerified: true,
        },
        [
          {
            farmerCode: 'FRM-2026-001',
            fullName: 'Grace Wanjiru',
            nationalIdMasked: '****1903',
            kraPinMasked: 'A01*****78B',
            county: 'Nyeri',
            cooperative: 'Tetu Coop',
            onboardingStatus: 'SUCCESSFULLY_ONBOARDED',
            totalPurchasesKes: 10242.5,
            acceptedInvoicesCount: 1,
            rejectedInvoicesCount: 0,
            creditNotesCount: 0,
          },
        ]
      );
      expect(finReport.piiStripped).toBe(true);
      const csv = exportReportRowsToCsv(finReport.rows);
      expect(csv).not.toContain('Grace Wanjiru');
      expect(csv).not.toContain('nationalIdMasked');
    });
  });
});
