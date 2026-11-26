import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../lib/db';
import { canBrowseFarmerDirectory, canRecordPurchases } from '../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../lib/session';
import {
  validateAndCalculatePurchase,
  type KraTaxClassificationCode,
} from '../../../lib/etims-reverse-invoicing';
import { extractClientIp } from '../../../lib/rate-limit';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!canBrowseFarmerDirectory(session.actor)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const purchases = await farmersDb.purchaseRecord.findMany({
    where: {
      supplier: { farmer: { project: { clientId: session.clientId } } },
    },
    include: {
      supplier: {
        select: {
          id: true,
          sellerCode: true,
          invoiceEligible: true,
          farmer: { select: { id: true, farmerCode: true, fullName: true, county: true } },
        },
      },
      invoiceRecord: {
        select: {
          id: true,
          invoiceNumber: true,
          lifecycleStatus: true,
          kraReceiptNumber: true,
          reconciliationStatus: true,
          lockedImmutable: true,
        },
      },
    },
    orderBy: { purchaseDate: 'desc' },
    take: 100,
  });

  const isFinanceOnly = session.actor.role === 'CLIENT_FINANCE_OFFICER';
  const sanitized = purchases.map((p) => ({
    ...p,
    supplier: {
      ...p.supplier,
      farmer: isFinanceOnly
        ? { ...p.supplier.farmer, fullName: '[MASKED]' }
        : p.supplier.farmer,
    },
  }));

  return NextResponse.json({ success: true, purchases: sanitized });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!canRecordPurchases(session.actor)) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Only Procurement Officers or Client Org Admins may record purchases.' },
      { status: 403 }
    );
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const supplierId = String(body.supplierId || '').trim();

  const supplier = await farmersDb.supplierProfile.findFirst({
    where: { id: supplierId, farmer: { project: { clientId: session.clientId } } },
  });
  if (!supplier) {
    return NextResponse.json({ success: false, error: 'Verified supplier profile not found.' }, { status: 404 });
  }

  const validation = validateAndCalculatePurchase({
    supplierId: supplier.id,
    purchaseDate: String(body.purchaseDate || new Date().toISOString()),
    commodity: String(body.commodity || ''),
    quantity: Number(body.quantity || 0),
    unitOfMeasurement: (body.unitOfMeasurement || 'KG') as 'KG' | 'BAG' | 'LITRE' | 'CRATE' | 'TONNE',
    unitPriceKes: Number(body.unitPriceKes || 0),
    taxClassificationCode: (body.taxClassificationCode || 'A') as KraTaxClassificationCode,
    purchaseLocation: String(body.purchaseLocation || ''),
    weighingOrDeliveryRef: String(body.weighingOrDeliveryRef || ''),
    procurementOfficerId: session.actor.userId,
  });

  if (!validation.valid || !validation.purchase) {
    return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
  }

  const existing = await farmersDb.purchaseRecord.findUnique({
    where: { idempotencyKey: validation.purchase.idempotencyKey },
    select: { purchaseRef: true },
  });
  if (existing) {
    return NextResponse.json(
      { success: false, error: `Duplicate purchase detected (${existing.purchaseRef}).` },
      { status: 409 }
    );
  }

  const p = validation.purchase;
  const created = await farmersDb.purchaseRecord.create({
    data: {
      purchaseRef: p.purchaseRef,
      idempotencyKey: p.idempotencyKey,
      supplierId: supplier.id,
      purchaseDate: new Date(String(body.purchaseDate || new Date().toISOString())),
      commodity: String(body.commodity).trim(),
      quantity: Number(body.quantity),
      unitOfMeasurement: String(body.unitOfMeasurement || 'KG'),
      unitPriceKes: Number(body.unitPriceKes),
      grossAmountKes: p.grossAmountKes,
      taxClassificationCode: p.taxClassificationCode,
      taxRatePercent: p.taxRatePercent,
      taxAmountKes: p.taxAmountKes,
      netAmountKes: p.netAmountKes,
      purchaseLocation: String(body.purchaseLocation).trim(),
      weighingOrDeliveryRef: String(body.weighingOrDeliveryRef).trim(),
      procurementOfficerId: session.actor.userId,
      validationStatus: 'VALIDATED',
      items: {
        create: {
          itemCode: `AGR-${p.taxClassificationCode}-001`,
          itemDescription: String(body.commodity).trim(),
          quantity: Number(body.quantity),
          unitOfMeasurement: String(body.unitOfMeasurement || 'KG'),
          unitPriceKes: Number(body.unitPriceKes),
          lineTotalKes: p.grossAmountKes,
          taxClassificationCode: p.taxClassificationCode,
        },
      },
    },
    include: { items: true },
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'PURCHASE_CREATE',
    resource: 'PurchaseRecord',
    resourceId: created.id,
    ipAddress: ip,
    details: { purchaseRef: created.purchaseRef, grossAmountKes: p.grossAmountKes },
  });

  return NextResponse.json({ success: true, purchase: created }, { status: 201 });
}
