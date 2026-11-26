import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import {
  canViewUnmaskedFarmerPii,
  decryptEnterprisePii,
  encryptEnterprisePii,
  hashDeterministicIdentifier,
  maskKraPin,
} from '../../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import {
  FARMER_ONBOARDING_STATUSES,
  PIN_CATEGORIES,
  validateOnboardingTransition,
  verifyFarmerPinViaAuthorizedChannel,
  type FarmerOnboardingStatus,
  type PinCategory,
} from '../../../../lib/farmer-onboarding';
import { extractClientIp } from '../../../../lib/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  if (session.actor.role === 'INVITED_FARMER' && session.actor.farmerId !== id) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const farmer = await farmersDb.farmer.findFirst({
    where: { id, project: { clientId: session.clientId } },
    include: {
      documents: { orderBy: { createdAt: 'desc' } },
      consentRecords: { orderBy: { createdAt: 'desc' } },
      pinApplications: { orderBy: { createdAt: 'desc' } },
      pinVerifications: { orderBy: { createdAt: 'desc' } },
      onboardingEvents: { orderBy: { createdAt: 'desc' }, take: 50 },
      supplierProfile: {
        include: {
          agreements: { orderBy: { createdAt: 'desc' } },
          secondaryDevices: { orderBy: { createdAt: 'desc' } },
        },
      },
    },
  });

  if (!farmer) {
    return NextResponse.json({ success: false, error: 'Farmer not found.' }, { status: 404 });
  }

  const revealPii = req.nextUrl.searchParams.get('revealPii') === '1';
  let unmaskedNationalId: string | null = null;
  let unmaskedKraPin: string | null = null;

  if (revealPii) {
    const allowed = canViewUnmaskedFarmerPii(
      session.actor,
      farmer.id,
      session.activeSupportGrant
    );
    if (!allowed) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Forbidden: Unmasked farmer PII requires Client Org Admin, Compliance Officer, farmer self-access, or an active client-approved SupportAccessGrant.',
        },
        { status: 403 }
      );
    }
    unmaskedNationalId = decryptEnterprisePii(farmer.nationalIdEncrypted);
    unmaskedKraPin = farmer.kraPinEncrypted ? decryptEnterprisePii(farmer.kraPinEncrypted) : null;

    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'PII_VIEW',
      resource: 'Farmer',
      resourceId: farmer.id,
      ipAddress: extractClientIp(req),
      details: {
        farmerCode: farmer.farmerCode,
        supportGrantId: session.activeSupportGrant?.id ?? null,
      },
    });
  }

  const isFinanceOnly = session.actor.role === 'CLIENT_FINANCE_OFFICER';

  return NextResponse.json({
    success: true,
    farmer: {
      id: farmer.id,
      farmerCode: farmer.farmerCode,
      externalReference: farmer.externalReference,
      fullName: isFinanceOnly ? '[MASKED FOR FINANCE ROLE]' : farmer.fullName,
      nationalIdMasked: isFinanceOnly ? '********' : farmer.nationalIdMasked,
      unmaskedNationalId,
      kraPinMasked: isFinanceOnly ? '***********' : farmer.kraPinMasked,
      unmaskedKraPin,
      phoneNumber: isFinanceOnly ? '[MASKED]' : farmer.phoneNumber,
      email: isFinanceOnly ? null : farmer.email,
      county: farmer.county,
      subCounty: farmer.subCounty,
      ward: farmer.ward,
      village: farmer.village,
      cooperative: farmer.cooperative,
      pinCategory: farmer.pinCategory,
      onboardingStatus: farmer.onboardingStatus,
      dataProcessingConsent: farmer.dataProcessingConsent,
      reverseInvoicingConsent: farmer.reverseInvoicingConsent,
      createdAt: farmer.createdAt,
      documents: farmer.documents,
      consentRecords: farmer.consentRecords,
      pinApplications: farmer.pinApplications,
      pinVerifications: farmer.pinVerifications,
      onboardingEvents: farmer.onboardingEvents,
      supplierProfile: farmer.supplierProfile,
    },
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (
    !['CLIENT_ORG_ADMIN', 'CLIENT_FIELD_OFFICER', 'CLIENT_COMPLIANCE_OFFICER'].includes(
      session.actor.role
    )
  ) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await context.params;
  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || 'transition_status');

  const farmer = await farmersDb.farmer.findFirst({
    where: { id, project: { clientId: session.clientId } },
    include: { supplierProfile: true },
  });
  if (!farmer) {
    return NextResponse.json({ success: false, error: 'Farmer not found.' }, { status: 404 });
  }

  // Action 1: Controlled 20-state onboarding transition
  if (action === 'transition_status') {
    const toStatus = String(body.toStatus || '') as FarmerOnboardingStatus;
    if (!FARMER_ONBOARDING_STATUSES.includes(toStatus)) {
      return NextResponse.json({ success: false, error: 'Invalid target onboarding status.' }, { status: 400 });
    }

    const evidenceRef = body.evidenceReference ? String(body.evidenceReference).trim() : '';
    const check = validateOnboardingTransition({
      fromStatus: farmer.onboardingStatus as FarmerOnboardingStatus,
      toStatus,
      hasEvidence: Boolean(evidenceRef),
      hasDataProcessingConsent: farmer.dataProcessingConsent === 'GRANTED',
      hasReverseInvoicingConsent: farmer.reverseInvoicingConsent === 'GRANTED',
    });

    if (!check.allowed) {
      return NextResponse.json({ success: false, error: check.reason }, { status: 422 });
    }

    const pinCategoryUpdate =
      body.pinCategory && PIN_CATEGORIES.includes(body.pinCategory as PinCategory)
        ? (body.pinCategory as PinCategory)
        : toStatus === 'PIN_CONFIRMED'
          ? 'PIN_CONFIRMED_BY_KRA'
          : undefined;

    const updated = await farmersDb.farmer.update({
      where: { id: farmer.id },
      data: {
        onboardingStatus: toStatus,
        ...(pinCategoryUpdate ? { pinCategory: pinCategoryUpdate } : {}),
        onboardingEvents: {
          create: {
            fromStatus: farmer.onboardingStatus,
            toStatus,
            responsibleUserId: session.actor.userId,
            responsibleEmail: session.actor.email,
            evidenceReference: evidenceRef || null,
            notes: body.notes ? String(body.notes).trim().slice(0, 1000) : null,
          },
        },
      },
    });

    if (toStatus === 'PIN_CONFIRMED' && farmer.supplierProfile) {
      await farmersDb.supplierProfile.update({
        where: { id: farmer.supplierProfile.id },
        data: { pinVerificationStatus: 'CONFIRMED' },
      });
    }

    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'STATUS_CHANGE',
      resource: 'Farmer',
      resourceId: farmer.id,
      ipAddress: ip,
      details: { fromStatus: farmer.onboardingStatus, toStatus, evidenceReference: evidenceRef || null },
    });

    return NextResponse.json({ success: true, farmer: updated });
  }

  // Action 2: Record KRA PIN & verify via authorized channel / assisted workflow
  if (action === 'verify_pin') {
    const rawPin = String(body.kraPin || '').trim().toUpperCase();
    if (!/^[AP]\d{9}[A-Z]$/.test(rawPin)) {
      return NextResponse.json({ success: false, error: 'Valid 11-character KRA PIN (e.g. A012345678B) is required.' }, { status: 400 });
    }

    const pinHash = hashDeterministicIdentifier(rawPin);
    const conflict = await farmersDb.farmer.findFirst({
      where: { kraPinHash: pinHash, id: { not: farmer.id } },
      select: { farmerCode: true },
    });
    if (conflict) {
      return NextResponse.json(
        { success: false, error: `KRA PIN is already assigned to another farmer (${conflict.farmerCode}).` },
        { status: 409 }
      );
    }

    const verification = await verifyFarmerPinViaAuthorizedChannel({ pin: rawPin });
    const record = await farmersDb.pinVerificationRecord.create({
      data: {
        farmerId: farmer.id,
        channel:
          verification.mode === 'OFFICIAL_GAVACONNECT_API'
            ? 'OFFICIAL_GAVACONNECT_API'
            : 'ASSISTED_DOCUMENT_VERIFICATION',
        status: verification.status === 'VALIDATED' ? 'VALIDATED' : 'PENDING',
        evidenceRef: body.evidenceRef ? String(body.evidenceRef).trim() : verification.referenceId,
        verifiedByUserId: session.actor.userId,
        responseMetadata: { message: verification.message, mode: verification.mode },
      },
    });

    await farmersDb.farmer.update({
      where: { id: farmer.id },
      data: {
        kraPinEncrypted: encryptEnterprisePii(rawPin),
        kraPinHash: pinHash,
        kraPinMasked: maskKraPin(rawPin),
        pinCategory:
          verification.status === 'VALIDATED'
            ? 'PIN_CONFIRMED_BY_KRA'
            : 'EXISTING_PIN_REQUIRES_VALIDATION',
      },
    });

    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'PIN_VERIFICATION_RECORDED',
      resource: 'PinVerificationRecord',
      resourceId: record.id,
      ipAddress: ip,
      details: { farmerId: farmer.id, mode: verification.mode, status: verification.status },
    });

    return NextResponse.json({ success: true, verification, record });
  }

  // Action 3: Open / update assisted new PIN registration case
  if (action === 'open_pin_application') {
    const caseReference = `PIN-CASE-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const app = await farmersDb.pinApplication.create({
      data: {
        farmerId: farmer.id,
        caseReference,
        checklistCompleted: (body.checklistCompleted ?? {}) as object,
        kraAcknowledgementRef: body.kraAcknowledgementRef ? String(body.kraAcknowledgementRef).trim() : null,
        applicationChannel: 'ASSISTED_ITAX_OFFICIAL',
        status: String(body.applicationStatus || 'CHECKLIST_PENDING'),
        assignedOfficerId: session.actor.userId,
        outcomeNotes: body.outcomeNotes ? String(body.outcomeNotes).trim() : null,
        submittedAt: body.kraAcknowledgementRef ? new Date() : null,
      },
    });

    await farmersDb.farmer.update({
      where: { id: farmer.id },
      data: { pinCategory: 'REGISTRATION_APPLICATION_PENDING' },
    });

    return NextResponse.json({ success: true, pinApplication: app }, { status: 201 });
  }

  return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
}
