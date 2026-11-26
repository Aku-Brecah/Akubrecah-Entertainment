import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../lib/db';
import { ensureEnterpriseBootstrap } from '../../../lib/bootstrap';
import { canBrowseFarmerDirectory } from '../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../lib/session';
import {
  validateFarmerImportRow,
  type RawFarmerImportRow,
} from '../../../lib/farmer-onboarding';
import { extractClientIp } from '../../../lib/rate-limit';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!canBrowseFarmerDirectory(session.actor)) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Invited farmers may only access their own profile.' },
      { status: 403 }
    );
  }

  const search = req.nextUrl.searchParams.get('search')?.trim() || '';
  const county = req.nextUrl.searchParams.get('county')?.trim() || '';
  const status = req.nextUrl.searchParams.get('status')?.trim() || '';
  const pinCategory = req.nextUrl.searchParams.get('pinCategory')?.trim() || '';
  const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') || 1));
  const limit = Math.min(100, Math.max(10, Number(req.nextUrl.searchParams.get('limit') || 25)));
  const skip = (page - 1) * limit;

  const where = {
    project: { clientId: session.clientId },
    ...(county ? { county: { equals: county, mode: 'insensitive' as const } } : {}),
    ...(status ? { onboardingStatus: status } : {}),
    ...(pinCategory ? { pinCategory } : {}),
    ...(search
      ? {
          OR: [
            { farmerCode: { contains: search, mode: 'insensitive' as const } },
            { fullName: { contains: search, mode: 'insensitive' as const } },
            { phoneNumber: { contains: search } },
            { cooperative: { contains: search, mode: 'insensitive' as const } },
            { externalReference: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const isFinanceOnly = session.actor.role === 'CLIENT_FINANCE_OFFICER';

  const [total, farmers] = await Promise.all([
    farmersDb.farmer.count({ where }),
    farmersDb.farmer.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      select: {
        id: true,
        farmerCode: true,
        externalReference: true,
        fullName: !isFinanceOnly,
        nationalIdMasked: !isFinanceOnly,
        phoneNumber: !isFinanceOnly,
        email: !isFinanceOnly,
        county: true,
        subCounty: true,
        ward: true,
        cooperative: true,
        pinCategory: true,
        kraPinMasked: !isFinanceOnly,
        onboardingStatus: true,
        dataProcessingConsent: true,
        reverseInvoicingConsent: true,
        createdAt: true,
        supplierProfile: {
          select: {
            id: true,
            sellerCode: true,
            invoiceEligible: true,
            onboardingStatus: true,
          },
        },
      },
    }),
  ]);

  return NextResponse.json({
    success: true,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    piiStripped: isFinanceOnly,
    farmers,
  });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (
    !['CLIENT_ORG_ADMIN', 'CLIENT_FIELD_OFFICER', 'CLIENT_COMPLIANCE_OFFICER'].includes(
      session.actor.role
    )
  ) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Only authorized onboarding officers or Client Org Admins may create farmer records.' },
      { status: 403 }
    );
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const rawRow: RawFarmerImportRow = {
    rowNumber: 1,
    farmerReference: body.farmerReference,
    fullName: String(body.fullName || ''),
    nationalId: String(body.nationalId || ''),
    phoneNumber: String(body.phoneNumber || ''),
    email: body.email,
    county: String(body.county || ''),
    subCounty: body.subCounty,
    ward: body.ward,
    village: body.village,
    cooperative: body.cooperative,
    existingKraPin: body.existingKraPin,
  };

  const validation = validateFarmerImportRow(rawRow);
  if (!validation.valid || !validation.normalized) {
    return NextResponse.json(
      { success: false, errors: validation.errors, error: validation.errors[0]?.validationError || 'Validation failed.' },
      { status: 400 }
    );
  }

  const rec = validation.normalized;
  const ctx = await ensureEnterpriseBootstrap();

  const existing = await farmersDb.farmer.findFirst({
    where: {
      OR: [
        { nationalIdHash: rec.nationalIdHash },
        ...(rec.kraPinHash ? [{ kraPinHash: rec.kraPinHash }] : []),
      ],
    },
    select: { id: true, farmerCode: true },
  });

  if (existing) {
    return NextResponse.json(
      {
        success: false,
        error: `A farmer with this National ID or KRA PIN already exists (${existing.farmerCode}).`,
      },
      { status: 409 }
    );
  }

  const created = await farmersDb.farmer.create({
    data: {
      projectId: ctx.projectId,
      farmerCode: rec.farmerCode,
      externalReference: rec.externalReference,
      fullName: rec.fullName,
      nationalIdEncrypted: rec.nationalIdEncrypted,
      nationalIdHash: rec.nationalIdHash,
      nationalIdMasked: rec.nationalIdMasked,
      phoneNumber: rec.phoneNumber,
      email: rec.email,
      county: rec.county,
      subCounty: rec.subCounty,
      ward: rec.ward,
      village: rec.village,
      cooperative: rec.cooperative,
      pinCategory: rec.pinCategory,
      kraPinEncrypted: rec.kraPinEncrypted,
      kraPinHash: rec.kraPinHash,
      kraPinMasked: rec.kraPinMasked,
      onboardingStatus: rec.onboardingStatus,
      onboardingEvents: {
        create: {
          fromStatus: null,
          toStatus: rec.onboardingStatus,
          responsibleUserId: session.actor.userId,
          responsibleEmail: session.actor.email,
          notes: 'Single farmer record created via portal.',
        },
      },
    },
    select: {
      id: true,
      farmerCode: true,
      fullName: true,
      nationalIdMasked: true,
      kraPinMasked: true,
      county: true,
      cooperative: true,
      pinCategory: true,
      onboardingStatus: true,
      createdAt: true,
    },
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'FARMER_CREATED',
    resource: 'Farmer',
    resourceId: created.id,
    ipAddress: ip,
    details: { farmerCode: created.farmerCode, county: created.county },
  });

  return NextResponse.json({ success: true, farmer: created }, { status: 201 });
}
