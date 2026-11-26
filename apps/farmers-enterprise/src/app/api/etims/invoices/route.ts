import { NextRequest, NextResponse } from 'next/server';
import {
  FARMERS_PORTAL_COOKIE,
  FARMERS_ADMIN_COOKIE,
  verifyEnterpriseSession,
  canRecordPurchases,
  canApproveCreditNotes,
} from '../../../../lib/auth';
import {
  validateAndCalculatePurchase,
  prepareReverseInvoice,
  getEtimsConfigFromEnv,
  assertEtimsSubmissionAllowed,
  buildEtimsCreditNotePayload,
} from '../../../../lib/etims-reverse-invoicing';

function requireCaller(req: NextRequest) {
  return (
    verifyEnterpriseSession(req.cookies.get(FARMERS_ADMIN_COOKIE)?.value, 'FARMERS_ADMIN') ||
    verifyEnterpriseSession(req.cookies.get(FARMERS_PORTAL_COOKIE)?.value, 'FARMERS_PORTAL')
  );
}

export async function POST(req: NextRequest) {
  const caller = requireCaller(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const action = String(body.action || 'prepare_reverse_invoice');

  if (action === 'credit_note') {
    if (!canApproveCreditNotes(caller)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Credit Note approval requires Finance, Compliance, or Client Org Admin role.' },
        { status: 403 }
      );
    }
    const cn = buildEtimsCreditNotePayload({
      originalInvoiceNumber: String(body.originalInvoiceNumber || ''),
      originalKraReceiptNumber: String(body.originalKraReceiptNumber || ''),
      reasonCode: body.reasonCode || 'QUANTITY_ADJUSTMENT',
      reasonDescription: String(body.reasonDescription || ''),
      correctedAmountKes: Number(body.correctedAmountKes || 0),
      correctedTaxKes: Number(body.correctedTaxKes || 0),
      approvedByUserId: caller.userId,
    });
    return NextResponse.json(cn, { status: cn.valid ? 200 : 400 });
  }

  if (!canRecordPurchases(caller)) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Only Procurement Officers or Client Org Admins can record purchases & prepare reverse invoices.' },
      { status: 403 }
    );
  }

  const purchaseResult = validateAndCalculatePurchase({
    supplierId: String(body.supplierId || ''),
    purchaseDate: String(body.purchaseDate || new Date().toISOString()),
    commodity: String(body.commodity || ''),
    quantity: Number(body.quantity || 0),
    unitOfMeasurement: body.unitOfMeasurement || 'KG',
    unitPriceKes: Number(body.unitPriceKes || 0),
    taxClassificationCode: body.taxClassificationCode || 'A',
    purchaseLocation: String(body.purchaseLocation || ''),
    weighingOrDeliveryRef: String(body.weighingOrDeliveryRef || ''),
    procurementOfficerId: caller.userId,
  });

  if (!purchaseResult.valid || !purchaseResult.purchase) {
    return NextResponse.json({ success: false, error: purchaseResult.error }, { status: 400 });
  }

  const etimsConfig = getEtimsConfigFromEnv();
  const gate = assertEtimsSubmissionAllowed(etimsConfig);
  const prep = prepareReverseInvoice({
    purchaseRef: purchaseResult.purchase.purchaseRef,
    purchaseValidated: true,
    sellerEligibility: body.sellerEligibility || {
      pinStatus: 'UNVERIFIED',
      dataProcessingConsent: 'PENDING',
      reverseInvoicingConsent: 'PENDING',
      hasActiveSupplierAgreement: false,
      secondaryDeviceStatus: 'NOT_PROVISIONED',
    },
    buyerTin: etimsConfig.buyerTin,
    sellerTin: String(body.sellerTin || ''),
    secondaryDeviceRef: body.secondaryDeviceRef || null,
    commodity: String(body.commodity || ''),
    quantity: Number(body.quantity || 0),
    unitPriceKes: Number(body.unitPriceKes || 0),
    grossAmountKes: purchaseResult.purchase.grossAmountKes,
    taxAmountKes: purchaseResult.purchase.taxAmountKes,
    netAmountKes: purchaseResult.purchase.netAmountKes,
    taxClassificationCode: purchaseResult.purchase.taxClassificationCode,
    etimsChannel: etimsConfig.channel,
    etimsEnvironment: etimsConfig.environment,
  });

  if (!prep.ready) {
    return NextResponse.json(
      { success: false, blockingReasons: prep.blockingReasons },
      { status: 422 }
    );
  }

  if (!gate.allowed) {
    return NextResponse.json(
      {
        success: false,
        prepared: true,
        purchase: purchaseResult.purchase,
        error: gate.reason,
      },
      { status: 403 }
    );
  }

  return NextResponse.json({
    success: true,
    environment: etimsConfig.environment,
    channel: etimsConfig.channel,
    purchase: purchaseResult.purchase,
    etimsPayload: prep.etimsPayload,
  });
}
