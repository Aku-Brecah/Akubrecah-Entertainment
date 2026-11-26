/**
 * Product C — Enterprise Financial & Operational Reporting Engine (Section 9)
 *
 * Security Invariant:
 *  - Finance-only roles (CLIENT_FINANCE_OFFICER) receive aggregated financial summaries
 *    without unnecessary farmer identity PII (no National IDs, no raw KRA PINs, no phone numbers).
 *  - Exports are permission-gated and formatted for CSV/Excel compatibility.
 */

import type { EnterpriseActor } from './auth';
import { canExportSensitiveReports } from './auth';

export interface FarmerReportRow {
  farmerCode: string;
  fullName: string;
  nationalIdMasked: string;
  kraPinMasked: string | null;
  county: string;
  cooperative: string | null;
  onboardingStatus: string;
  totalPurchasesKes: number;
  acceptedInvoicesCount: number;
  rejectedInvoicesCount: number;
  creditNotesCount: number;
}

export interface FinancialSummaryReport {
  generatedAt: string;
  generatedByRole: string;
  piiStripped: boolean;
  totals: {
    totalFarmersOnboarded: number;
    verifiedPinsCount: number;
    pendingPinApplicationsCount: number;
    totalSellers: number;
    totalPurchasedValueKes: number;
    acceptedInvoicesCount: number;
    rejectedInvoicesCount: number;
    creditNotesCount: number;
  };
  byCounty: Record<string, { farmers: number; totalPurchasesKes: number }>;
  byCooperative: Record<string, { farmers: number; totalPurchasesKes: number }>;
  rows: Array<Record<string, string | number>>;
}

export function buildEnterpriseFinancialReport(
  actor: EnterpriseActor,
  sourceRows: FarmerReportRow[]
): FinancialSummaryReport {
  const allowIdentityColumns = canExportSensitiveReports(actor);
  const byCounty: Record<string, { farmers: number; totalPurchasesKes: number }> = {};
  const byCooperative: Record<string, { farmers: number; totalPurchasesKes: number }> = {};

  let totalFarmersOnboarded = 0;
  let verifiedPinsCount = 0;
  let pendingPinApplicationsCount = 0;
  let totalPurchasedValueKes = 0;
  let acceptedInvoicesCount = 0;
  let rejectedInvoicesCount = 0;
  let creditNotesCount = 0;

  for (const r of sourceRows) {
    if (r.onboardingStatus === 'SUCCESSFULLY_ONBOARDED') totalFarmersOnboarded++;
    if (['PIN_CONFIRMED', 'READY_FOR_ETIMS_ONBOARDING', 'SUCCESSFULLY_ONBOARDED'].includes(r.onboardingStatus)) {
      verifiedPinsCount++;
    }
    if (['APPLICATION_SUBMITTED', 'AWAITING_KRA_PROCESSING', 'REGISTRATION_ASSISTANCE_STARTED'].includes(r.onboardingStatus)) {
      pendingPinApplicationsCount++;
    }

    totalPurchasedValueKes += r.totalPurchasesKes;
    acceptedInvoicesCount += r.acceptedInvoicesCount;
    rejectedInvoicesCount += r.rejectedInvoicesCount;
    creditNotesCount += r.creditNotesCount;

    const countyKey = r.county || 'Unspecified';
    if (!byCounty[countyKey]) byCounty[countyKey] = { farmers: 0, totalPurchasesKes: 0 };
    byCounty[countyKey]!.farmers += 1;
    byCounty[countyKey]!.totalPurchasesKes += r.totalPurchasesKes;

    const coopKey = r.cooperative || 'Independent';
    if (!byCooperative[coopKey]) byCooperative[coopKey] = { farmers: 0, totalPurchasesKes: 0 };
    byCooperative[coopKey]!.farmers += 1;
    byCooperative[coopKey]!.totalPurchasesKes += r.totalPurchasesKes;
  }

  // Strip identity fields for Finance-only / non-privileged export callers
  const rows: Array<Record<string, string | number>> = sourceRows.map(
    (r): Record<string, string | number> => {
      if (!allowIdentityColumns) {
        return {
          farmerCode: r.farmerCode,
          county: r.county,
          cooperative: r.cooperative || 'Independent',
          onboardingStatus: r.onboardingStatus,
          totalPurchasesKes: r.totalPurchasesKes,
          acceptedInvoicesCount: r.acceptedInvoicesCount,
          rejectedInvoicesCount: r.rejectedInvoicesCount,
          creditNotesCount: r.creditNotesCount,
        };
      }
      return {
        farmerCode: r.farmerCode,
        fullName: r.fullName,
        nationalIdMasked: r.nationalIdMasked,
        kraPinMasked: r.kraPinMasked || 'NONE',
        county: r.county,
        cooperative: r.cooperative || 'Independent',
        onboardingStatus: r.onboardingStatus,
        totalPurchasesKes: r.totalPurchasesKes,
        acceptedInvoicesCount: r.acceptedInvoicesCount,
        rejectedInvoicesCount: r.rejectedInvoicesCount,
        creditNotesCount: r.creditNotesCount,
      };
    }
  );

  return {
    generatedAt: new Date().toISOString(),
    generatedByRole: actor.role,
    piiStripped: !allowIdentityColumns,
    totals: {
      totalFarmersOnboarded,
      verifiedPinsCount,
      pendingPinApplicationsCount,
      totalSellers: sourceRows.length,
      totalPurchasedValueKes: Math.round(totalPurchasedValueKes * 100) / 100,
      acceptedInvoicesCount,
      rejectedInvoicesCount,
      creditNotesCount,
    },
    byCounty,
    byCooperative,
    rows,
  };
}

export function exportReportRowsToCsv(rows: Array<Record<string, string | number>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]!);
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  return [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escape(row[h])).join(',')),
  ].join('\n');
}
