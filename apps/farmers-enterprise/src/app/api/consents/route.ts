import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { farmersDb } from '../../../lib/db';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../lib/session';
import {
  buildFarmerConsentNotice,
  evaluateSupplierInvoiceEligibility,
  type ConsentChannel,
  type ConsentPurpose,
  type ConsentStatus,
} from '../../../lib/consent-engine';
import { extractClientIp } from '../../../lib/rate-limit';

const recordConsentSchema = z.object({
  action: z.enum(['record', 'evaluate']).default('record'),
  farmerId: z.string().uuid().optional(),
  purpose: z.enum(['DATA_PROCESSING_AND_PIN_ASSISTANCE', 'ETIMS_REVERSE_INVOICING']).optional(),
  status: z.enum(['GRANTED', 'WITHDRAWN']).optional(),
  channel: z.enum(['SMS', 'WHATSAPP', 'EMAIL', 'ASSISTED_FIELD']).default('ASSISTED_FIELD'),
  evidenceType: z.enum(['OTP_CONFIRMED', 'SIGNED_FIELD_FORM', 'WEB_INVITE_LINK']).optional(),
  evidenceReference: z.string().max(200).optional(),
  agreementReference: z.string().max(200).optional(),
  withdrawalReason: z.string().max(500).optional(),
});

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const purposeParam = req.nextUrl.searchParams.get('purpose') as ConsentPurpose | null;
  const farmerIdParam = req.nextUrl.searchParams.get('farmerId');

  if (purposeParam === 'DATA_PROCESSING_AND_PIN_ASSISTANCE' || purposeParam === 'ETIMS_REVERSE_INVOICING') {
    return NextResponse.json({ success: true, notice: buildFarmerConsentNotice(purposeParam) });
  }

  const targetFarmerId =
    session.actor.role === 'INVITED_FARMER'
      ? session.actor.farmerId
      : farmerIdParam || undefined;

  const records = targetFarmerId
    ? await farmersDb.farmerConsentRecord.findMany({
        where: {
          farmerId: targetFarmerId,
          farmer: { project: { clientId: session.clientId } },
        },
        orderBy: { createdAt: 'desc' },
      })
    : await farmersDb.farmerConsentRecord.findMany({
        where: { farmer: { project: { clientId: session.clientId } } },
        include: {
          farmer: { select: { id: true, farmerCode: true, fullName: true, county: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

  return NextResponse.json({
    success: true,
    notices: {
      dataProcessingAndPinAssistance: buildFarmerConsentNotice('DATA_PROCESSING_AND_PIN_ASSISTANCE'),
      etimsReverseInvoicing: buildFarmerConsentNotice('ETIMS_REVERSE_INVOICING'),
    },
    records,
  });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));

  // Pure eligibility evaluation mode (backward compatible)
  if (body.action === 'evaluate' || (!body.farmerId && body.pinStatus)) {
    const eligibility = evaluateSupplierInvoiceEligibility({
      pinStatus: String(body.pinStatus || 'UNVERIFIED'),
      dataProcessingConsent: (body.dataProcessingConsent || 'PENDING') as ConsentStatus,
      reverseInvoicingConsent: (body.reverseInvoicingConsent || 'PENDING') as ConsentStatus,
      hasActiveSupplierAgreement: Boolean(body.hasActiveSupplierAgreement),
      secondaryDeviceStatus: String(body.secondaryDeviceStatus || 'NOT_PROVISIONED'),
    });
    return NextResponse.json({ success: true, eligibility });
  }

  const parsed = recordConsentSchema.safeParse(body);
  if (!parsed.success || !parsed.data.farmerId || !parsed.data.purpose || !parsed.data.status) {
    return NextResponse.json(
      { success: false, error: 'farmerId, purpose, and status (GRANTED | WITHDRAWN) are required.' },
      { status: 400 }
    );
  }

  const { farmerId, purpose, status, channel, evidenceType, evidenceReference, agreementReference, withdrawalReason } =
    parsed.data;

  // Enforce RBAC: invited farmers can only record their own consent
  if (session.actor.role === 'INVITED_FARMER') {
    if (session.actor.farmerId !== farmerId) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
  } else if (
    !['CLIENT_ORG_ADMIN', 'CLIENT_FIELD_OFFICER', 'CLIENT_COMPLIANCE_OFFICER'].includes(
      session.actor.role
    )
  ) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const farmer = await farmersDb.farmer.findFirst({
    where: { id: farmerId, project: { clientId: session.clientId } },
    include: {
      supplierProfile: {
        include: { agreements: true, secondaryDevices: true },
      },
    },
  });

  if (!farmer) {
    return NextResponse.json({ success: false, error: 'Farmer not found.' }, { status: 404 });
  }

  const ip = extractClientIp(req);
  const notice = buildFarmerConsentNotice(purpose as ConsentPurpose);
  const now = new Date();

  const record = await farmersDb.farmerConsentRecord.create({
    data: {
      farmerId: farmer.id,
      consentPurpose: purpose,
      consentVersion: notice.version,
      consentWordingHash: notice.wordingHash,
      channel: channel as ConsentChannel,
      status,
      evidenceType:
        evidenceType || (session.actor.role === 'INVITED_FARMER' ? 'WEB_INVITE_LINK' : 'SIGNED_FIELD_FORM'),
      evidenceReference: evidenceReference || null,
      agreementReference: agreementReference || null,
      capturedByUserId: session.actor.userId,
      ipAddress: ip,
      effectiveDate: status === 'GRANTED' ? now : null,
      withdrawnAt: status === 'WITHDRAWN' ? now : null,
      withdrawalReason: status === 'WITHDRAWN' ? withdrawalReason || 'Withdrawn by data subject' : null,
    },
  });

  const nextDataConsent =
    purpose === 'DATA_PROCESSING_AND_PIN_ASSISTANCE' ? status : farmer.dataProcessingConsent;
  const nextReverseConsent =
    purpose === 'ETIMS_REVERSE_INVOICING' ? status : farmer.reverseInvoicingConsent;

  await farmersDb.farmer.update({
    where: { id: farmer.id },
    data: {
      dataProcessingConsent: nextDataConsent,
      reverseInvoicingConsent: nextReverseConsent,
    },
  });

  // Sync supplier profile eligibility if present
  if (farmer.supplierProfile) {
    const hasActiveAgreement = farmer.supplierProfile.agreements.some((a) => a.status === 'ACTIVE');
    const hasActiveDevice = farmer.supplierProfile.secondaryDevices.some(
      (d) => d.provisioningStatus === 'ACTIVE'
    );
    const eligibility = evaluateSupplierInvoiceEligibility({
      pinStatus:
        farmer.supplierProfile.pinVerificationStatus === 'CONFIRMED' ||
        farmer.onboardingStatus === 'PIN_CONFIRMED' ||
        farmer.onboardingStatus === 'READY_FOR_ETIMS_ONBOARDING' ||
        farmer.onboardingStatus === 'SUCCESSFULLY_ONBOARDED'
          ? 'PIN_CONFIRMED'
          : 'UNVERIFIED',
      dataProcessingConsent: nextDataConsent as ConsentStatus,
      reverseInvoicingConsent: nextReverseConsent as ConsentStatus,
      hasActiveSupplierAgreement: hasActiveAgreement,
      secondaryDeviceStatus: hasActiveDevice ? 'ACTIVE' : 'NOT_PROVISIONED',
    });

    await farmersDb.supplierProfile.update({
      where: { id: farmer.supplierProfile.id },
      data: {
        reverseConsentStatus: nextReverseConsent,
        invoiceEligible: eligibility.eligible,
      },
    });
  }

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: status === 'GRANTED' ? 'CONSENT_GRANT' : 'CONSENT_WITHDRAW',
    resource: 'FarmerConsentRecord',
    resourceId: record.id,
    ipAddress: ip,
    details: { farmerId: farmer.id, purpose, channel, version: notice.version },
  });

  return NextResponse.json({ success: true, record }, { status: 201 });
}
