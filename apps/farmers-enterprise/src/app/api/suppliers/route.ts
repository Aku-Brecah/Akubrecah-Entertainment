import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../lib/db';
import { canBrowseFarmerDirectory } from '../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../lib/session';
import {
  evaluateSupplierInvoiceEligibility,
  type ConsentStatus,
} from '../../../lib/consent-engine';
import { extractClientIp } from '../../../lib/rate-limit';

async function syncSupplierEligibility(supplierId: string) {
  const supplier = await farmersDb.supplierProfile.findUnique({
    where: { id: supplierId },
    include: {
      farmer: true,
      agreements: true,
      secondaryDevices: true,
    },
  });
  if (!supplier) return null;

  const hasActiveAgreement = supplier.agreements.some((a) => a.status === 'ACTIVE');
  const hasActiveDevice = supplier.secondaryDevices.some((d) => d.provisioningStatus === 'ACTIVE');
  const pinConfirmed =
    supplier.pinVerificationStatus === 'CONFIRMED' ||
    ['PIN_CONFIRMED', 'READY_FOR_ETIMS_ONBOARDING', 'SUCCESSFULLY_ONBOARDED'].includes(
      supplier.farmer.onboardingStatus
    );

  const eligibility = evaluateSupplierInvoiceEligibility({
    pinStatus: pinConfirmed ? 'PIN_CONFIRMED' : 'UNVERIFIED',
    dataProcessingConsent: supplier.farmer.dataProcessingConsent as ConsentStatus,
    reverseInvoicingConsent: supplier.farmer.reverseInvoicingConsent as ConsentStatus,
    hasActiveSupplierAgreement: hasActiveAgreement,
    secondaryDeviceStatus: hasActiveDevice ? 'ACTIVE' : 'NOT_PROVISIONED',
  });

  const nextStatus = eligibility.eligible
    ? 'ACTIVE_SELLER'
    : hasActiveAgreement && pinConfirmed
      ? 'DEVICE_PENDING'
      : 'NOT_READY';

  const updated = await farmersDb.supplierProfile.update({
    where: { id: supplier.id },
    data: {
      pinVerificationStatus: pinConfirmed ? 'CONFIRMED' : supplier.pinVerificationStatus,
      reverseConsentStatus: supplier.farmer.reverseInvoicingConsent,
      invoiceEligible: eligibility.eligible,
      onboardingStatus: nextStatus,
    },
  });

  return { supplier: updated, eligibility };
}

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!canBrowseFarmerDirectory(session.actor)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const eligibleOnly = req.nextUrl.searchParams.get('eligible') === '1';
  const suppliers = await farmersDb.supplierProfile.findMany({
    where: {
      farmer: { project: { clientId: session.clientId } },
      ...(eligibleOnly ? { invoiceEligible: true } : {}),
    },
    include: {
      farmer: {
        select: {
          id: true,
          farmerCode: true,
          fullName: true,
          county: true,
          cooperative: true,
          kraPinMasked: true,
          onboardingStatus: true,
          dataProcessingConsent: true,
          reverseInvoicingConsent: true,
        },
      },
      agreements: { orderBy: { createdAt: 'desc' } },
      secondaryDevices: { orderBy: { createdAt: 'desc' } },
      etimsSellerProfile: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const isFinanceOnly = session.actor.role === 'CLIENT_FINANCE_OFFICER';

  const enriched = suppliers.map((s) => {
    const eligibility = evaluateSupplierInvoiceEligibility({
      pinStatus:
        s.pinVerificationStatus === 'CONFIRMED' ||
        ['PIN_CONFIRMED', 'READY_FOR_ETIMS_ONBOARDING', 'SUCCESSFULLY_ONBOARDED'].includes(
          s.farmer.onboardingStatus
        )
          ? 'PIN_CONFIRMED'
          : 'UNVERIFIED',
      dataProcessingConsent: s.farmer.dataProcessingConsent as ConsentStatus,
      reverseInvoicingConsent: s.farmer.reverseInvoicingConsent as ConsentStatus,
      hasActiveSupplierAgreement: s.agreements.some((a) => a.status === 'ACTIVE'),
      secondaryDeviceStatus: s.secondaryDevices.some((d) => d.provisioningStatus === 'ACTIVE')
        ? 'ACTIVE'
        : 'NOT_PROVISIONED',
    });

    return {
      ...s,
      farmer: isFinanceOnly
        ? { ...s.farmer, fullName: '[MASKED]', kraPinMasked: '***********' }
        : s.farmer,
      eligibility,
    };
  });

  return NextResponse.json({ success: true, suppliers: enriched });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (
    !['CLIENT_ORG_ADMIN', 'CLIENT_PROCUREMENT_OFFICER', 'CLIENT_COMPLIANCE_OFFICER', 'AKUBRECAH_PROJECT_ADMIN'].includes(
      session.actor.role
    )
  ) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || 'create_supplier');

  if (action === 'create_supplier') {
    const farmerId = String(body.farmerId || '').trim();
    const farmer = await farmersDb.farmer.findFirst({
      where: { id: farmerId, project: { clientId: session.clientId } },
      include: { supplierProfile: true },
    });
    if (!farmer) {
      return NextResponse.json({ success: false, error: 'Farmer not found.' }, { status: 404 });
    }
    if (farmer.supplierProfile) {
      return NextResponse.json({ success: true, supplier: farmer.supplierProfile });
    }

    const sellerCode = `SLR-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const created = await farmersDb.supplierProfile.create({
      data: {
        sellerCode,
        farmerId: farmer.id,
        cooperative: farmer.cooperative,
        county: farmer.county,
        location: farmer.ward || farmer.village || farmer.county,
        pinVerificationStatus:
          ['PIN_CONFIRMED', 'READY_FOR_ETIMS_ONBOARDING', 'SUCCESSFULLY_ONBOARDED'].includes(
            farmer.onboardingStatus
          )
            ? 'CONFIRMED'
            : 'UNVERIFIED',
        reverseConsentStatus: farmer.reverseInvoicingConsent,
      },
    });

    const synced = await syncSupplierEligibility(created.id);
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'SUPPLIER_CREATED',
      resource: 'SupplierProfile',
      resourceId: created.id,
      ipAddress: ip,
      details: { farmerId: farmer.id, sellerCode },
    });

    return NextResponse.json({ success: true, ...synced }, { status: 201 });
  }

  if (action === 'add_agreement') {
    const supplierId = String(body.supplierId || '').trim();
    const agreementNumber =
      String(body.agreementNumber || '').trim() ||
      `AGR-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const supplier = await farmersDb.supplierProfile.findFirst({
      where: { id: supplierId, farmer: { project: { clientId: session.clientId } } },
    });
    if (!supplier) {
      return NextResponse.json({ success: false, error: 'Supplier not found.' }, { status: 404 });
    }

    const agreement = await farmersDb.supplierAgreement.create({
      data: {
        supplierId: supplier.id,
        agreementNumber,
        agreementType: 'REVERSE_INVOICING_SUPPLY',
        effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : new Date(),
        effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : null,
        status: 'ACTIVE',
      },
    });

    const synced = await syncSupplierEligibility(supplier.id);
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'SUPPLIER_AGREEMENT_CREATED',
      resource: 'SupplierAgreement',
      resourceId: agreement.id,
      ipAddress: ip,
      details: { supplierId: supplier.id, agreementNumber },
    });

    return NextResponse.json({ success: true, agreement, ...synced }, { status: 201 });
  }

  if (action === 'register_secondary_device') {
    const supplierId = String(body.supplierId || '').trim();
    const etimsChannel = body.etimsChannel === 'VSCU' ? 'VSCU' : 'OSCU';
    const kraDeviceReference = body.kraDeviceReference ? String(body.kraDeviceReference).trim() : null;
    const provisioningStatus =
      kraDeviceReference && body.provisioningStatus === 'ACTIVE'
        ? 'ACTIVE'
        : kraDeviceReference
          ? 'REQUESTED'
          : 'NOT_PROVISIONED';

    const supplier = await farmersDb.supplierProfile.findFirst({
      where: { id: supplierId, farmer: { project: { clientId: session.clientId } } },
    });
    if (!supplier) {
      return NextResponse.json({ success: false, error: 'Supplier not found.' }, { status: 404 });
    }

    // Never invent a KRA Secondary Device ID — require genuine KRA-assigned reference for ACTIVE status
    if (body.provisioningStatus === 'ACTIVE' && !kraDeviceReference) {
      return NextResponse.json(
        {
          success: false,
          error:
            'A genuine KRA-assigned Secondary Device Reference (kraDeviceReference) is required to activate a secondary device.',
        },
        { status: 400 }
      );
    }

    const device = await farmersDb.secondaryDeviceRecord.create({
      data: {
        supplierId: supplier.id,
        kraDeviceReference,
        etimsChannel,
        provisioningStatus,
        provisionedAt: provisioningStatus === 'ACTIVE' ? new Date() : null,
        auditTrail: [
          {
            at: new Date().toISOString(),
            by: session.actor.email,
            status: provisioningStatus,
            kraDeviceReference,
          },
        ],
      },
    });

    const synced = await syncSupplierEligibility(supplier.id);
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'SECONDARY_DEVICE_RECORDED',
      resource: 'SecondaryDeviceRecord',
      resourceId: device.id,
      ipAddress: ip,
      details: { supplierId: supplier.id, etimsChannel, provisioningStatus },
    });

    return NextResponse.json({ success: true, device, ...synced }, { status: 201 });
  }

  return NextResponse.json({ success: false, error: 'Unsupported supplier action.' }, { status: 400 });
}
