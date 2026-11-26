/**
 * Product C — Enterprise Module 3:
 * Agricultural Purchasing, 14-Step KRA eTIMS Reverse Invoicing Lifecycle,
 * Credit Notes Workflow, Official OSCU/VSCU Sandbox & Production Adapter,
 * and Strictly Separated Buyer-Initiated Invoicing Boundary.
 *
 * Non-Negotiable Compliance Rules (Sections 8 & 17):
 *  - NEVER fabricate successful eTIMS invoices or invent KRA Secondary Device IDs.
 *  - NEVER enable live production submission without official buyer KYC + TIS approval & credentials.
 *  - NEVER generate an invoice without a genuine underlying purchase record.
 *  - NEVER generate an invoice without confirmed seller PIN, separate Reverse Invoicing consent,
 *    active supplier agreement, and active KRA secondary device mapping.
 *  - NEVER silently edit an already transmitted invoice — corrections MUST use Credit Notes.
 *  - NEVER combine Buyer-Initiated Invoicing and Reverse Invoicing into one undocumented workflow.
 */

import crypto from 'crypto';
import {
  evaluateSupplierInvoiceEligibility,
  type SupplierEligibilityInput,
} from './consent-engine';

// =============================================================================
// 1. KRA eTIMS TAX CLASSIFICATION TABLE (DYNAMIC, NOT HARDCODED TO ONE RATE)
// =============================================================================

export type KraTaxClassificationCode = 'A' | 'B' | 'C' | 'D' | 'E';

export const KRA_TAX_CLASSIFICATIONS: Record<
  KraTaxClassificationCode,
  { code: KraTaxClassificationCode; label: string; ratePercent: number }
> = {
  A: { code: 'A', label: 'Exempt (Unprocessed Agricultural Produce)', ratePercent: 0 },
  B: { code: 'B', label: 'Standard VAT Rate (16%)', ratePercent: 16 },
  C: { code: 'C', label: 'Zero-Rated (0%)', ratePercent: 0 },
  D: { code: 'D', label: 'Non-VAT / Outside Scope (0%)', ratePercent: 0 },
  E: { code: 'E', label: 'Reduced / Special Rate (8%)', ratePercent: 8 },
};

// =============================================================================
// 2. AGRICULTURAL PURCHASE VALIDATION & DUPLICATE DETECTION (Section 8.4)
// =============================================================================

export interface PurchaseInput {
  supplierId: string;
  purchaseDate: string; // ISO date
  commodity: string;
  quantity: number;
  unitOfMeasurement: 'KG' | 'BAG' | 'LITRE' | 'CRATE' | 'TONNE';
  unitPriceKes: number;
  taxClassificationCode: KraTaxClassificationCode;
  purchaseLocation: string;
  weighingOrDeliveryRef: string;
  procurementOfficerId: string;
}

export interface ValidatedPurchase {
  purchaseRef: string;
  idempotencyKey: string;
  grossAmountKes: number;
  taxRatePercent: number;
  taxAmountKes: number;
  netAmountKes: number;
  taxClassificationCode: KraTaxClassificationCode;
}

export function computePurchaseIdempotencyKey(input: PurchaseInput): string {
  const dateOnly = new Date(input.purchaseDate).toISOString().slice(0, 10);
  const canonical = [
    input.supplierId.trim(),
    dateOnly,
    input.commodity.trim().toUpperCase(),
    Number(input.quantity).toFixed(3),
    Number(input.unitPriceKes).toFixed(2),
    input.weighingOrDeliveryRef.trim().toUpperCase(),
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function validateAndCalculatePurchase(
  input: PurchaseInput,
  existingIdempotencyKeys?: Set<string>
): { valid: boolean; error?: string; purchase?: ValidatedPurchase } {
  if (!input.supplierId?.trim()) {
    return { valid: false, error: 'Verified supplierId is required.' };
  }
  if (!input.commodity?.trim() || input.commodity.trim().length < 2) {
    return { valid: false, error: 'Commodity / produce description is required.' };
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    return { valid: false, error: 'Purchase quantity must be greater than zero.' };
  }
  if (!Number.isFinite(input.unitPriceKes) || input.unitPriceKes <= 0) {
    return { valid: false, error: 'Unit price (KES) must be greater than zero.' };
  }
  if (!input.weighingOrDeliveryRef?.trim()) {
    return { valid: false, error: 'Weighing slip or delivery reference is required for every purchase.' };
  }
  if (!input.purchaseLocation?.trim()) {
    return { valid: false, error: 'Purchase collection center / location is required.' };
  }
  const taxClass = KRA_TAX_CLASSIFICATIONS[input.taxClassificationCode];
  if (!taxClass) {
    return { valid: false, error: 'Unsupported KRA eTIMS tax classification code.' };
  }

  const parsedDate = new Date(input.purchaseDate);
  if (Number.isNaN(parsedDate.getTime())) {
    return { valid: false, error: 'Invalid purchase date.' };
  }

  const idempotencyKey = computePurchaseIdempotencyKey(input);
  if (existingIdempotencyKeys?.has(idempotencyKey)) {
    return {
      valid: false,
      error: 'Duplicate purchase detected (matching supplier, date, commodity, quantity, price, and delivery reference).',
    };
  }

  const grossAmountKes = Math.round(input.quantity * input.unitPriceKes * 100) / 100;
  const taxAmountKes =
    taxClass.ratePercent > 0
      ? Math.round((grossAmountKes - grossAmountKes / (1 + taxClass.ratePercent / 100)) * 100) / 100
      : 0;
  const netAmountKes = Math.round((grossAmountKes - taxAmountKes) * 100) / 100;

  return {
    valid: true,
    purchase: {
      purchaseRef: `PUR-${parsedDate.getUTCFullYear()}-${idempotencyKey.slice(0, 8).toUpperCase()}`,
      idempotencyKey,
      grossAmountKes,
      taxRatePercent: taxClass.ratePercent,
      taxAmountKes,
      netAmountKes,
      taxClassificationCode: taxClass.code,
    },
  };
}

// =============================================================================
// 3. 14-STEP CONTROLLED REVERSE INVOICE LIFECYCLE (Section 8.5)
// =============================================================================

export const REVERSE_INVOICE_LIFECYCLE_STEPS = [
  'PURCHASE_RECORDED',
  'PURCHASE_VALIDATED',
  'SELLER_IDENTITY_VERIFIED',
  'SELLER_PIN_VERIFIED',
  'SELLER_CONSENT_CONFIRMED',
  'SELLER_ONBOARDING_CONFIRMED',
  'INVOICE_PREPARED',
  'INVOICE_VALIDATED',
  'SUBMITTED_TO_ETIMS',
  'RESPONSE_RECEIVED',
  'ACCEPTED',
  'REJECTED',
  'FARMER_NOTIFIED',
  'ARCHIVED',
  'CREDIT_NOTE_PROCESSED',
] as const;

export type ReverseInvoiceLifecycleStatus = (typeof REVERSE_INVOICE_LIFECYCLE_STEPS)[number];

export interface ReverseInvoicePreparationInput {
  purchaseRef: string;
  purchaseValidated: boolean;
  sellerEligibility: SupplierEligibilityInput;
  buyerTin: string;
  sellerTin: string;
  secondaryDeviceRef: string | null;
  commodity: string;
  quantity: number;
  unitPriceKes: number;
  grossAmountKes: number;
  taxAmountKes: number;
  netAmountKes: number;
  taxClassificationCode: KraTaxClassificationCode;
  etimsChannel: 'OSCU' | 'VSCU';
  etimsEnvironment: 'sandbox' | 'production';
}

export function prepareReverseInvoice(input: ReverseInvoicePreparationInput): {
  ready: boolean;
  blockingReasons: string[];
  etimsPayload?: Record<string, unknown>;
} {
  const blockingReasons: string[] = [];

  if (!input.purchaseRef || !input.purchaseValidated) {
    blockingReasons.push('A validated underlying agricultural purchase record is mandatory.');
  }

  const eligibility = evaluateSupplierInvoiceEligibility(input.sellerEligibility);
  if (!eligibility.eligible) {
    blockingReasons.push(...eligibility.blockingReasons);
  }

  if (!input.secondaryDeviceRef) {
    blockingReasons.push('Seller must have an approved KRA Secondary Device reference before invoice preparation.');
  }

  if (!/^[AP]\d{9}[A-Z]$/.test(String(input.sellerTin || '').trim().toUpperCase())) {
    blockingReasons.push('Seller KRA PIN format is invalid.');
  }

  if (blockingReasons.length > 0) {
    return { ready: false, blockingReasons };
  }

  // Official KRA eTIMS OSCU/VSCU Reverse Invoicing transaction structure
  const etimsPayload = {
    workflowType: 'REVERSE_INVOICING',
    tin: input.buyerTin,
    bhfId: process.env.ETIMS_BUYER_BHF_ID || '00',
    invcNo: input.purchaseRef,
    sellerTin: input.sellerTin,
    sellerSecondaryDeviceId: input.secondaryDeviceRef,
    rcptTyCd: 'S', // Reverse Self-Billed Sales Receipt
    pmtTyCd: '01',
    salesSttsCd: '02',
    totItemCnt: 1,
    taxblAmt: input.netAmountKes,
    taxAmt: input.taxAmountKes,
    totAmt: input.grossAmountKes,
    itemList: [
      {
        itemSeq: 1,
        itemNm: input.commodity,
        qty: input.quantity,
        prc: input.unitPriceKes,
        splyAmt: input.grossAmountKes,
        taxTyCd: input.taxClassificationCode,
        taxblAmt: input.netAmountKes,
        taxAmt: input.taxAmountKes,
        totAmt: input.grossAmountKes,
      },
    ],
  };

  return { ready: true, blockingReasons: [], etimsPayload };
}

// =============================================================================
// 4. OFFICIAL KRA eTIMS OSCU / VSCU PRODUCTION SAFETY GATE & ADAPTER (Section 8.2)
// =============================================================================

export interface EtimsEnvironmentConfig {
  environment: 'sandbox' | 'production';
  channel: 'OSCU' | 'VSCU';
  buyerTin: string;
  buyerKycApproved: boolean;
  tisApproved: boolean;
  cmcKey?: string;
  oscuBaseUrl: string;
  vscuBaseUrl: string;
}

export function getEtimsConfigFromEnv(): EtimsEnvironmentConfig {
  const environment =
    process.env.ETIMS_ENVIRONMENT === 'production' ? 'production' : 'sandbox';
  const channel = process.env.ETIMS_CHANNEL === 'VSCU' ? 'VSCU' : 'OSCU';
  return {
    environment,
    channel,
    buyerTin: (process.env.ETIMS_BUYER_TIN || '').trim().toUpperCase(),
    buyerKycApproved: process.env.ETIMS_BUYER_KYC_APPROVED === 'true',
    tisApproved: process.env.ETIMS_TIS_APPROVED === 'true',
    cmcKey: process.env.ETIMS_CMC_KEY || undefined,
    oscuBaseUrl:
      process.env.ETIMS_OSCU_BASE_URL ||
      'https://etims-api-sbx.kra.go.ke/etims-api',
    vscuBaseUrl: process.env.ETIMS_VSCU_BASE_URL || 'http://127.0.0.1:8088',
  };
}

/**
 * Hard safety gate enforcing Section 8.2 & 17:
 * Production eTIMS submission is strictly blocked until the buyer has completed KRA
 * Reverse Invoicing KYC, TIS approval, and live OSCU/VSCU credential provisioning.
 */
export function assertEtimsSubmissionAllowed(config: EtimsEnvironmentConfig): {
  allowed: boolean;
  reason?: string;
} {
  if (!config.buyerTin) {
    return {
      allowed: false,
      reason: 'ETIMS_BUYER_TIN is not configured. Configure the buyer KRA PIN before submission.',
    };
  }

  if (config.environment === 'production') {
    if (!config.buyerKycApproved) {
      return {
        allowed: false,
        reason:
          'BLOCKED: Production eTIMS Reverse Invoicing requires official KRA Buyer KYC approval (ETIMS_BUYER_KYC_APPROVED=true). Akubrecah software does not automatically grant KRA approval.',
      };
    }
    if (!config.tisApproved) {
      return {
        allowed: false,
        reason:
          'BLOCKED: Production eTIMS submission requires an approved Trader Invoicing System (ETIMS_TIS_APPROVED=true).',
      };
    }
    if (config.channel === 'OSCU' && !config.cmcKey) {
      return {
        allowed: false,
        reason: 'BLOCKED: Production OSCU channel requires a valid KRA-issued CMC Key (ETIMS_CMC_KEY).',
      };
    }
  }

  return { allowed: true };
}

/**
 * Enforces immutability of already transmitted invoices (Section 8.8):
 * Never silently edit a transmitted invoice — require an approved Credit Note.
 */
export function assertInvoiceMutableOrRequireCreditNote(invoice: {
  lockedImmutable: boolean;
  lifecycleStatus: ReverseInvoiceLifecycleStatus;
}): { mutable: boolean; reason?: string } {
  if (
    invoice.lockedImmutable ||
    ['SUBMITTED_TO_ETIMS', 'RESPONSE_RECEIVED', 'ACCEPTED', 'FARMER_NOTIFIED', 'ARCHIVED'].includes(
      invoice.lifecycleStatus
    )
  ) {
    return {
      mutable: false,
      reason:
        'Transmitted eTIMS invoices are immutable and cannot be edited directly. Issue an approved Credit Note referencing the original invoice.',
    };
  }
  return { mutable: true };
}

/**
 * Builds a structured KRA eTIMS Credit Note payload referencing the original invoice.
 */
export function buildEtimsCreditNotePayload(params: {
  originalInvoiceNumber: string;
  originalKraReceiptNumber: string;
  reasonCode: 'QUANTITY_ADJUSTMENT' | 'PRICE_CORRECTION' | 'RETURNED_PRODUCE' | 'DUPLICATE_ENTRY';
  reasonDescription: string;
  correctedAmountKes: number;
  correctedTaxKes: number;
  approvedByUserId: string | null;
}): { valid: boolean; error?: string; payload?: Record<string, unknown> } {
  if (!params.originalInvoiceNumber || !params.originalKraReceiptNumber) {
    return {
      valid: false,
      error: 'Credit note must reference both the original invoice number and original KRA receipt number.',
    };
  }
  if (!params.approvedByUserId) {
    return {
      valid: false,
      error: 'Credit note requires formal approval before submission to KRA eTIMS.',
    };
  }
  if (!Number.isFinite(params.correctedAmountKes) || params.correctedAmountKes <= 0) {
    return { valid: false, error: 'Corrected credit note amount must be greater than zero.' };
  }

  return {
    valid: true,
    payload: {
      rcptTyCd: 'R', // Credit Note / Refund Receipt
      orgInvcNo: params.originalInvoiceNumber,
      orgKraRcptNo: params.originalKraReceiptNumber,
      rfdRsnCd: params.reasonCode,
      rfdRsnDesc: params.reasonDescription,
      totAmt: params.correctedAmountKes,
      taxAmt: params.correctedTaxKes,
      approvedByUserId: params.approvedByUserId,
    },
  };
}
