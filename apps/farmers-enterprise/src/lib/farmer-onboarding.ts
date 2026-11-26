/**
 * Product C — Enterprise Module 1:
 * 10,000+ Farmer Bulk Import (Chunked, Resumable, Deduplicated),
 * 8 PIN Classification Categories, 20-Status Onboarding State Machine,
 * Official KRA GavaConnect Adapter & Assisted Registration Checklist.
 *
 * Non-Negotiable Compliance Rules (Sections 6 & 17):
 *  - NEVER scrape private iTax accounts, bypass CAPTCHA, guess PINs, or fabricate KRA PINs.
 *  - NEVER claim an unrestricted bulk KRA PIN lookup API exists.
 *  - NEVER mark a registration successful without genuine KRA evidence.
 *  - Repeated imports NEVER create duplicate farmer records.
 */

import crypto from 'crypto';
import {
  encryptEnterprisePii,
  hashDeterministicIdentifier,
  maskKraPin,
  maskNationalId,
} from './auth';

// =============================================================================
// 1. 8 PIN CLASSIFICATION CATEGORIES (Section 6)
// =============================================================================

export const PIN_CATEGORIES = [
  'EXISTING_PIN_SUPPLIED',
  'EXISTING_PIN_REQUIRES_VALIDATION',
  'EXISTING_PIN_CERT_REQUIRED',
  'PIN_STATUS_UNRESOLVED',
  'NO_PIN_IDENTIFIED',
  'NEW_PIN_REG_ASSISTANCE_REQUIRED',
  'REGISTRATION_APPLICATION_PENDING',
  'PIN_CONFIRMED_BY_KRA',
] as const;

export type PinCategory = (typeof PIN_CATEGORIES)[number];

// =============================================================================
// 2. 20-STATUS CONTROLLED FARMER ONBOARDING LIFECYCLE (Section 6.5)
// =============================================================================

export const FARMER_ONBOARDING_STATUSES = [
  'IMPORTED',
  'VALIDATION_PENDING',
  'VALIDATION_FAILED',
  'AWAITING_CONSENT',
  'CONSENT_COMPLETED',
  'EXISTING_PIN_IDENTIFIED',
  'PIN_VALIDATION_PENDING',
  'PIN_VALIDATED',
  'PIN_REGISTRATION_REQUIRED',
  'REGISTRATION_ASSISTANCE_STARTED',
  'APPLICATION_SUBMITTED',
  'AWAITING_KRA_PROCESSING',
  'PIN_ISSUED',
  'PIN_CONFIRMATION_PENDING',
  'PIN_CONFIRMED',
  'READY_FOR_ETIMS_ONBOARDING',
  'SUCCESSFULLY_ONBOARDED',
  'REJECTED',
  'REQUIRES_CORRECTION',
  'WITHDRAWN',
] as const;

export type FarmerOnboardingStatus = (typeof FARMER_ONBOARDING_STATUSES)[number];

const TERMINAL_OR_OVERRIDE_STATUSES: FarmerOnboardingStatus[] = [
  'REJECTED',
  'REQUIRES_CORRECTION',
  'WITHDRAWN',
];

const ALLOWED_TRANSITIONS: Record<FarmerOnboardingStatus, FarmerOnboardingStatus[]> = {
  IMPORTED: ['VALIDATION_PENDING', 'VALIDATION_FAILED', 'REQUIRES_CORRECTION', 'WITHDRAWN'],
  VALIDATION_PENDING: ['VALIDATION_FAILED', 'AWAITING_CONSENT', 'EXISTING_PIN_IDENTIFIED', 'PIN_REGISTRATION_REQUIRED'],
  VALIDATION_FAILED: ['REQUIRES_CORRECTION', 'VALIDATION_PENDING', 'REJECTED', 'WITHDRAWN'],
  AWAITING_CONSENT: ['CONSENT_COMPLETED', 'WITHDRAWN'],
  CONSENT_COMPLETED: ['EXISTING_PIN_IDENTIFIED', 'PIN_VALIDATION_PENDING', 'PIN_REGISTRATION_REQUIRED'],
  EXISTING_PIN_IDENTIFIED: ['PIN_VALIDATION_PENDING', 'AWAITING_CONSENT'],
  PIN_VALIDATION_PENDING: ['PIN_VALIDATED', 'PIN_REGISTRATION_REQUIRED', 'REQUIRES_CORRECTION'],
  PIN_VALIDATED: ['PIN_CONFIRMED', 'PIN_CONFIRMATION_PENDING'],
  PIN_REGISTRATION_REQUIRED: ['REGISTRATION_ASSISTANCE_STARTED', 'AWAITING_CONSENT'],
  REGISTRATION_ASSISTANCE_STARTED: ['APPLICATION_SUBMITTED', 'REQUIRES_CORRECTION'],
  APPLICATION_SUBMITTED: ['AWAITING_KRA_PROCESSING', 'REJECTED'],
  AWAITING_KRA_PROCESSING: ['PIN_ISSUED', 'REJECTED', 'REQUIRES_CORRECTION'],
  PIN_ISSUED: ['PIN_CONFIRMATION_PENDING', 'PIN_CONFIRMED'],
  PIN_CONFIRMATION_PENDING: ['PIN_CONFIRMED', 'REQUIRES_CORRECTION'],
  PIN_CONFIRMED: ['READY_FOR_ETIMS_ONBOARDING'],
  READY_FOR_ETIMS_ONBOARDING: ['SUCCESSFULLY_ONBOARDED', 'REQUIRES_CORRECTION'],
  SUCCESSFULLY_ONBOARDED: ['WITHDRAWN'],
  REJECTED: ['REQUIRES_CORRECTION'],
  REQUIRES_CORRECTION: ['VALIDATION_PENDING', 'PIN_VALIDATION_PENDING', 'REGISTRATION_ASSISTANCE_STARTED', 'WITHDRAWN'],
  WITHDRAWN: [],
};

export interface TransitionValidationResult {
  allowed: boolean;
  reason?: string;
}

export function validateOnboardingTransition(params: {
  fromStatus: FarmerOnboardingStatus;
  toStatus: FarmerOnboardingStatus;
  hasEvidence?: boolean;
  hasDataProcessingConsent?: boolean;
  hasReverseInvoicingConsent?: boolean;
}): TransitionValidationResult {
  const { fromStatus, toStatus, hasEvidence, hasDataProcessingConsent, hasReverseInvoicingConsent } = params;

  if (fromStatus === toStatus) {
    return { allowed: false, reason: `Farmer is already in status ${toStatus}.` };
  }

  const allowedTargets = [
    ...(ALLOWED_TRANSITIONS[fromStatus] || []),
    ...TERMINAL_OR_OVERRIDE_STATUSES,
  ];

  if (!allowedTargets.includes(toStatus)) {
    return {
      allowed: false,
      reason: `Invalid onboarding transition from ${fromStatus} to ${toStatus}.`,
    };
  }

  // Never mark PIN_CONFIRMED without genuine KRA verification/certificate evidence
  if (toStatus === 'PIN_CONFIRMED' && !hasEvidence) {
    return {
      allowed: false,
      reason: 'Genuine KRA evidence (official API confirmation or verified certificate reference) is required to mark PIN_CONFIRMED.',
    };
  }

  // Never transition to READY_FOR_ETIMS_ONBOARDING without both consents
  if (
    (toStatus === 'READY_FOR_ETIMS_ONBOARDING' || toStatus === 'SUCCESSFULLY_ONBOARDED') &&
    (!hasDataProcessingConsent || !hasReverseInvoicingConsent)
  ) {
    return {
      allowed: false,
      reason: 'Both Data Processing Consent and Separate eTIMS Reverse Invoicing Consent must be granted before eTIMS onboarding.',
    };
  }

  return { allowed: true };
}

// =============================================================================
// 3. FARMER VALIDATION & 10,000+ RECORD CHUNKED BULK IMPORT ENGINE (Section 6.1–6.2)
// =============================================================================

export interface RawFarmerImportRow {
  rowNumber: number;
  farmerReference?: string;
  fullName: string;
  nationalId: string;
  phoneNumber: string;
  email?: string;
  county: string;
  subCounty?: string;
  ward?: string;
  village?: string;
  cooperative?: string;
  existingKraPin?: string;
}

export interface FarmerImportRowError {
  originalRowNumber: number;
  farmerReference: string;
  invalidField: string;
  validationError: string;
  requiredCorrection: string;
}

export interface NormalizedFarmerRecord {
  farmerCode: string;
  externalReference: string | null;
  fullName: string;
  nationalIdEncrypted: string;
  nationalIdHash: string;
  nationalIdMasked: string;
  phoneNumber: string;
  email: string | null;
  county: string;
  subCounty: string | null;
  ward: string | null;
  village: string | null;
  cooperative: string | null;
  pinCategory: PinCategory;
  kraPinEncrypted: string | null;
  kraPinHash: string | null;
  kraPinMasked: string | null;
  onboardingStatus: FarmerOnboardingStatus;
}

export const FARMER_IMPORT_CSV_HEADERS = [
  'farmer_reference',
  'full_name',
  'national_id',
  'phone_number',
  'email',
  'county',
  'sub_county',
  'ward',
  'village',
  'cooperative',
  'existing_kra_pin',
] as const;

export function generateFarmerImportTemplateCsv(): string {
  const header = FARMER_IMPORT_CSV_HEADERS.join(',');
  const sample = [
    'COOP-NYR-0001',
    'Grace Wanjiru Kamau',
    '28451903',
    '0712345678',
    'grace.kamau@example.co.ke',
    'Nyeri',
    'Tetu',
    'Aguthi-Gaaki',
    'Kiamutiga',
    'Tetu Dairy & Produce Coop',
    'A012345678B',
  ].join(',');
  return `${header}\n${sample}\n`;
}

export function normalizeKenyanPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

export function validateFarmerImportRow(row: RawFarmerImportRow): {
  valid: boolean;
  errors: FarmerImportRowError[];
  normalized?: NormalizedFarmerRecord;
} {
  const errors: FarmerImportRowError[] = [];
  const ref = String(row.farmerReference || `ROW-${row.rowNumber}`).trim();
  const fullName = String(row.fullName || '').trim();
  const nationalId = String(row.nationalId || '').replace(/\s+/g, '');
  const normalizedPhone = normalizeKenyanPhone(row.phoneNumber);
  const email = row.email ? String(row.email).trim().toLowerCase() : '';
  const county = String(row.county || '').trim();
  const existingPin = row.existingKraPin ? String(row.existingKraPin).trim().toUpperCase() : '';

  if (fullName.length < 3 || !fullName.includes(' ')) {
    errors.push({
      originalRowNumber: row.rowNumber,
      farmerReference: ref,
      invalidField: 'full_name',
      validationError: 'Farmer full name must include at least first and last name.',
      requiredCorrection: 'Provide the farmer legal full name as shown on National ID.',
    });
  }

  if (!/^\d{7,9}$/.test(nationalId)) {
    errors.push({
      originalRowNumber: row.rowNumber,
      farmerReference: ref,
      invalidField: 'national_id',
      validationError: 'National ID must be 7 to 9 numeric digits.',
      requiredCorrection: 'Enter a valid Kenyan National ID number without letters or spaces.',
    });
  }

  if (!normalizedPhone) {
    errors.push({
      originalRowNumber: row.rowNumber,
      farmerReference: ref,
      invalidField: 'phone_number',
      validationError: 'Invalid Kenyan mobile phone number format.',
      requiredCorrection: 'Use format 07XXXXXXXX, 01XXXXXXXX, or 2547XXXXXXXX.',
    });
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push({
      originalRowNumber: row.rowNumber,
      farmerReference: ref,
      invalidField: 'email',
      validationError: 'Invalid email address format.',
      requiredCorrection: 'Correct the email address or leave blank if unavailable.',
    });
  }

  if (county.length < 2) {
    errors.push({
      originalRowNumber: row.rowNumber,
      farmerReference: ref,
      invalidField: 'county',
      validationError: 'County is required.',
      requiredCorrection: 'Specify a valid Kenyan county (e.g. Nyeri, Kiambu, Nakuru, Meru).',
    });
  }

  if (existingPin && !/^[AP]\d{9}[A-Z]$/.test(existingPin)) {
    errors.push({
      originalRowNumber: row.rowNumber,
      farmerReference: ref,
      invalidField: 'existing_kra_pin',
      validationError: 'Supplied KRA PIN does not match 11-character format (A/P + 9 digits + letter).',
      requiredCorrection: 'Verify the KRA PIN format (e.g. A012345678B) or leave blank if farmer has no PIN.',
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const nationalIdHash = hashDeterministicIdentifier(nationalId);
  const stableSuffix = nationalIdHash.slice(0, 8).toUpperCase();
  const farmerCode = `FRM-${new Date().getFullYear()}-${stableSuffix}`;
  const hasExistingPin = Boolean(existingPin);

  return {
    valid: true,
    errors: [],
    normalized: {
      farmerCode,
      externalReference: row.farmerReference ? String(row.farmerReference).trim() : null,
      fullName,
      nationalIdEncrypted: encryptEnterprisePii(nationalId),
      nationalIdHash,
      nationalIdMasked: maskNationalId(nationalId),
      phoneNumber: normalizedPhone!,
      email: email || null,
      county,
      subCounty: row.subCounty?.trim() || null,
      ward: row.ward?.trim() || null,
      village: row.village?.trim() || null,
      cooperative: row.cooperative?.trim() || null,
      pinCategory: hasExistingPin ? 'EXISTING_PIN_REQUIRES_VALIDATION' : 'NO_PIN_IDENTIFIED',
      kraPinEncrypted: hasExistingPin ? encryptEnterprisePii(existingPin) : null,
      kraPinHash: hasExistingPin ? hashDeterministicIdentifier(existingPin) : null,
      kraPinMasked: hasExistingPin ? maskKraPin(existingPin) : null,
      onboardingStatus: hasExistingPin ? 'EXISTING_PIN_IDENTIFIED' : 'IMPORTED',
    },
  };
}

export interface ChunkedImportResult {
  totalRows: number;
  processedRows: number;
  validRows: number;
  duplicateRows: number;
  invalidRows: number;
  existingPinRows: number;
  chunksProcessed: number;
  lastProcessedRowNumber: number;
  acceptedFarmers: NormalizedFarmerRecord[];
  errors: FarmerImportRowError[];
}

/**
 * Processes 10,000+ farmer records in deterministic resumable chunks without blocking
 * a single synchronous HTTP transaction, deduplicating against existing hashes and
 * intra-batch duplicates.
 */
export async function processFarmerBatchInChunks(params: {
  rows: RawFarmerImportRow[];
  existingNationalIdHashes?: Set<string>;
  existingPinHashes?: Set<string>;
  chunkSize?: number;
  resumeAfterRowNumber?: number;
  onChunkProcessed?: (chunkRecords: NormalizedFarmerRecord[], chunkIndex: number) => Promise<void> | void;
}): Promise<ChunkedImportResult> {
  const chunkSize = Math.max(50, Math.min(1000, params.chunkSize ?? 250));
  const seenNationalIds = new Set<string>(params.existingNationalIdHashes || []);
  const seenPins = new Set<string>(params.existingPinHashes || []);
  const resumeAfter = params.resumeAfterRowNumber ?? 0;

  const acceptedFarmers: NormalizedFarmerRecord[] = [];
  const errors: FarmerImportRowError[] = [];
  let duplicateRows = 0;
  let invalidRows = 0;
  let existingPinRows = 0;
  let processedRows = 0;
  let chunksProcessed = 0;
  let lastProcessedRowNumber = resumeAfter;

  const eligibleRows = params.rows.filter((r) => r.rowNumber > resumeAfter);

  for (let start = 0; start < eligibleRows.length; start += chunkSize) {
    const slice = eligibleRows.slice(start, start + chunkSize);
    const chunkAccepted: NormalizedFarmerRecord[] = [];

    for (const row of slice) {
      processedRows++;
      lastProcessedRowNumber = row.rowNumber;
      const validation = validateFarmerImportRow(row);

      if (!validation.valid || !validation.normalized) {
        invalidRows++;
        errors.push(...validation.errors);
        continue;
      }

      const rec = validation.normalized;
      if (seenNationalIds.has(rec.nationalIdHash)) {
        duplicateRows++;
        errors.push({
          originalRowNumber: row.rowNumber,
          farmerReference: rec.externalReference || `ROW-${row.rowNumber}`,
          invalidField: 'national_id',
          validationError: 'Duplicate farmer National ID detected (already imported or duplicated in file).',
          requiredCorrection: 'Remove duplicate row or update existing farmer profile instead of re-importing.',
        });
        continue;
      }

      if (rec.kraPinHash && seenPins.has(rec.kraPinHash)) {
        duplicateRows++;
        errors.push({
          originalRowNumber: row.rowNumber,
          farmerReference: rec.externalReference || `ROW-${row.rowNumber}`,
          invalidField: 'existing_kra_pin',
          validationError: 'Duplicate KRA PIN detected across multiple farmer rows.',
          requiredCorrection: 'Verify that each farmer has their own unique KRA PIN.',
        });
        continue;
      }

      seenNationalIds.add(rec.nationalIdHash);
      if (rec.kraPinHash) {
        seenPins.add(rec.kraPinHash);
        existingPinRows++;
      }
      chunkAccepted.push(rec);
      acceptedFarmers.push(rec);
    }

    chunksProcessed++;
    if (params.onChunkProcessed) {
      await params.onChunkProcessed(chunkAccepted, chunksProcessed);
    }
  }

  return {
    totalRows: params.rows.length,
    processedRows,
    validRows: acceptedFarmers.length,
    duplicateRows,
    invalidRows,
    existingPinRows,
    chunksProcessed,
    lastProcessedRowNumber,
    acceptedFarmers,
    errors,
  };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateImportErrorReportCsv(errors: FarmerImportRowError[]): string {
  const header = 'Original Row Number,Farmer Reference,Invalid Field,Validation Error,Required Correction';
  const lines = errors.map((e) =>
    [
      e.originalRowNumber,
      e.farmerReference,
      e.invalidField,
      e.validationError,
      e.requiredCorrection,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...lines].join('\n');
}

// =============================================================================
// 4. OFFICIAL KRA REGISTRATION CHECKLIST & AUTHORIZED ADAPTER (Sections 6.3–6.4)
// =============================================================================

export const NEW_PIN_REGISTRATION_CHECKLIST = [
  { key: 'national_id_verified', label: 'Original Kenyan National ID number & full legal name verified' },
  { key: 'dob_confirmed', label: 'Date of birth confirmed as printed on National ID' },
  { key: 'active_mobile_confirmed', label: 'Farmer active Kenyan mobile phone number verified' },
  { key: 'residential_location', label: 'County, Sub-County, Ward, and Village/Location recorded' },
  { key: 'data_processing_consent', label: 'Separate KDPA Data Processing & PIN Registration Assistance consent signed' },
  { key: 'official_kra_submission', label: 'Application submitted via official KRA iTax / approved KRA channel (no scraping/bulk hacks)' },
  { key: 'kra_evidence_uploaded', label: 'Genuine KRA acknowledgement receipt / issued PIN certificate uploaded for confirmation' },
] as const;

export async function verifyFarmerPinViaAuthorizedChannel(params: {
  pin: string;
  nationalId?: string;
}): Promise<{
  mode: 'OFFICIAL_GAVACONNECT_API' | 'ASSISTED_CASE_WORKFLOW';
  status: 'VALIDATED' | 'PENDING_ASSISTED_VERIFICATION' | 'INVALID_FORMAT';
  message: string;
  referenceId: string;
}> {
  const cleanPin = String(params.pin || '').trim().toUpperCase();
  if (!/^[AP]\d{9}[A-Z]$/.test(cleanPin)) {
    return {
      mode: 'ASSISTED_CASE_WORKFLOW',
      status: 'INVALID_FORMAT',
      message: 'KRA PIN format is invalid.',
      referenceId: `VER-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    };
  }

  const gavaApproved = process.env.KRA_GAVACONNECT_APPROVED === 'true';
  const hasGavaCreds = Boolean(
    process.env.KRA_GAVACONNECT_CLIENT_ID && process.env.KRA_GAVACONNECT_CLIENT_SECRET
  );

  if (!gavaApproved || !hasGavaCreds) {
    // Requirement 6.3 & 17: Never claim an unrestricted bulk KRA PIN API exists or scrape iTax.
    return {
      mode: 'ASSISTED_CASE_WORKFLOW',
      status: 'PENDING_ASSISTED_VERIFICATION',
      message:
        'Official KRA GavaConnect bulk verification credentials are not yet approved for this deployment. Routed to individual assisted case-tracking workflow.',
      referenceId: `CASE-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
    };
  }

  return {
    mode: 'OFFICIAL_GAVACONNECT_API',
    status: 'PENDING_ASSISTED_VERIFICATION',
    message:
      'Authorized GavaConnect API adapter ready; live verification requires active KRA OAuth2 token exchange in runtime environment.',
    referenceId: `GAVA-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
  };
}
