/**
 * Product C — Enterprise Module 2:
 * Dual-Purpose KDPA Consent Management & Supplier Invoice Eligibility Engine.
 *
 * Non-Negotiable Requirement (Section 7):
 *  - Do NOT treat a PIN registration request as automatic permission to participate in reverse invoicing.
 *  - Maintain strictly separate consent records for:
 *      1. DATA_PROCESSING_AND_PIN_ASSISTANCE
 *      2. ETIMS_REVERSE_INVOICING
 */

import crypto from 'crypto';
import { getEnterpriseClientBranding } from './client-branding';

export type ConsentPurpose =
  | 'DATA_PROCESSING_AND_PIN_ASSISTANCE'
  | 'ETIMS_REVERSE_INVOICING';

export type ConsentChannel = 'SMS' | 'WHATSAPP' | 'EMAIL' | 'ASSISTED_FIELD';
export type ConsentStatus = 'PENDING' | 'GRANTED' | 'WITHDRAWN' | 'EXPIRED';

export const CURRENT_CONSENT_VERSION = 'v2026.1-KDPA';

export function buildFarmerConsentNotice(purpose: ConsentPurpose): {
  purpose: ConsentPurpose;
  version: string;
  wording: string;
  wordingHash: string;
} {
  const brand = getEnterpriseClientBranding();

  const wording =
    purpose === 'DATA_PROCESSING_AND_PIN_ASSISTANCE'
      ? [
          `DATA CONTROLLER (BUYER): ${brand.dataControllerName}`,
          `PLATFORM OPERATOR (DATA PROCESSOR): ${brand.dataProcessorName}`,
          `PURPOSE: Collection and lawful processing of your personal details (Full Name, National ID, Mobile Number, Location, and Cooperative) strictly to verify an existing KRA PIN or assist with official KRA PIN registration.`,
          `DATA HANDLING: Your National ID and KRA PIN are encrypted at rest, masked by default, and never exposed to public users. This consent does NOT automatically authorize eTIMS Reverse Invoicing.`,
          `YOUR RIGHTS (KDPA 2019): You may request access, correction, or withdrawal of consent at any time by contacting ${brand.supportEmail} or ${brand.supportPhone}.`,
        ].join('\n\n')
      : [
          `DATA CONTROLLER (BUYER): ${brand.dataControllerName}`,
          `PLATFORM OPERATOR (DATA PROCESSOR): ${brand.dataProcessorName}`,
          `PURPOSE: Separate authorization for ${brand.organizationName} to raise KRA eTIMS Reverse Invoices on your behalf for genuine agricultural produce purchases supplied by you.`,
          `HOW REVERSE INVOICING WORKS: When you deliver produce, the buyer records the verified purchase and transmits a reverse tax invoice through KRA's approved eTIMS system. You receive an SMS/Email/WhatsApp notification with the invoice reference, commodity, quantity, and amount. All reverse invoicing costs are borne by the buyer (KES 0 charged to you).`,
          `YOUR RIGHTS (KDPA 2019): Participation requires your explicit consent and an active supplier agreement. You may raise concerns or withdraw consent by contacting ${brand.supportEmail} or ${brand.supportPhone}.`,
        ].join('\n\n');

  const wordingHash = crypto.createHash('sha256').update(wording).digest('hex');

  return {
    purpose,
    version: CURRENT_CONSENT_VERSION,
    wording,
    wordingHash,
  };
}

export interface SupplierEligibilityInput {
  pinStatus: string; // Must be PIN_CONFIRMED
  dataProcessingConsent: ConsentStatus;
  reverseInvoicingConsent: ConsentStatus;
  hasActiveSupplierAgreement: boolean;
  secondaryDeviceStatus: string; // Must be ACTIVE
}

export interface SupplierEligibilityResult {
  eligible: boolean;
  blockingReasons: string[];
}

/**
 * Evaluates whether a farmer/seller is legally and technically eligible for
 * KRA eTIMS Reverse Invoicing. Enforces strict separation between PIN registration
 * consent and Reverse Invoicing consent.
 */
export function evaluateSupplierInvoiceEligibility(
  input: SupplierEligibilityInput
): SupplierEligibilityResult {
  const blockingReasons: string[] = [];

  if (input.pinStatus !== 'PIN_CONFIRMED') {
    blockingReasons.push('Farmer KRA PIN must be confirmed with genuine KRA evidence (PIN_CONFIRMED).');
  }
  if (input.dataProcessingConsent !== 'GRANTED') {
    blockingReasons.push('Data Processing & PIN Registration Assistance consent has not been granted.');
  }
  if (input.reverseInvoicingConsent !== 'GRANTED') {
    blockingReasons.push(
      'Separate eTIMS Reverse Invoicing consent is required (PIN registration consent does not imply reverse invoicing permission).'
    );
  }
  if (!input.hasActiveSupplierAgreement) {
    blockingReasons.push('An active Supplier Agreement with the buyer organization is required.');
  }
  if (input.secondaryDeviceStatus !== 'ACTIVE') {
    blockingReasons.push('Approved KRA Secondary Device / Seller Identifier provisioning must be ACTIVE.');
  }

  return {
    eligible: blockingReasons.length === 0,
    blockingReasons,
  };
}
