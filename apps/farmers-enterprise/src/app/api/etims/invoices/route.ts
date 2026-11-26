import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import {
  canRecordPurchases,
  canApproveCreditNotes,
  decryptEnterprisePii,
} from '../../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import {
  prepareReverseInvoice,
  getEtimsConfigFromEnv,
  assertEtimsSubmissionAllowed,
  buildEtimsCreditNotePayload,
  type KraTaxClassificationCode,
} from '../../../../lib/etims-reverse-invoicing';
import { transmitPayloadToKraEtims } from '../../../../lib/etims-client';
import {
  composeFarmerInvoiceNotificationText,
  maskNotificationRecipient,
  sendEnterpriseNotificationChannel,
} from '../../../../lib/notifications';
import type { ConsentStatus } from '../../../../lib/consent-engine';
import { extractClientIp } from '../../../../lib/rate-limit';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const where =
    session.actor.role === 'INVITED_FARMER'
      ? {
          purchase: {
            supplier: {
              farmerId: session.actor.farmerId || '__none__',
            },
          },
        }
      : {
          purchase: {
            supplier: {
              farmer: { project: { clientId: session.clientId } },
            },
          },
        };

  const invoices = await farmersDb.etimsInvoiceRecord.findMany({
    where,
    include: {
      purchase: {
        include: {
          supplier: {
            select: {
              id: true,
              sellerCode: true,
              farmer: { select: { id: true, farmerCode: true, fullName: true, county: true } },
            },
          },
        },
      },
      creditNotes: { orderBy: { createdAt: 'desc' } },
      submissionLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
      notificationLogs: { orderBy: { createdAt: 'desc' }, take: 5 },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const isFinanceOnly = session.actor.role === 'CLIENT_FINANCE_OFFICER';
  const sanitized = invoices.map((inv) => ({
    ...inv,
    purchase: {
      ...inv.purchase,
      supplier: {
        ...inv.purchase.supplier,
        farmer: isFinanceOnly
          ? { ...inv.purchase.supplier.farmer, fullName: '[MASKED]' }
          : inv.purchase.supplier.farmer,
      },
    },
  }));

  return NextResponse.json({ success: true, invoices: sanitized });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || 'submit_reverse_invoice');

  // 1. Credit Note Workflow (strictly immutable original invoice corrections)
  if (action === 'credit_note') {
    if (!canApproveCreditNotes(session.actor)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: Credit Note approval requires Finance, Compliance, or Client Org Admin role.',
        },
        { status: 403 }
      );
    }

    const invoiceId = String(body.originalInvoiceId || '').trim();
    const originalInvoice = await farmersDb.etimsInvoiceRecord.findFirst({
      where: {
        id: invoiceId,
        purchase: { supplier: { farmer: { project: { clientId: session.clientId } } } },
      },
    });
    if (!originalInvoice) {
      return NextResponse.json({ success: false, error: 'Original reverse invoice not found.' }, { status: 404 });
    }

    const cn = buildEtimsCreditNotePayload({
      originalInvoiceNumber: originalInvoice.invoiceNumber,
      originalKraReceiptNumber:
        originalInvoice.kraReceiptNumber || String(body.originalKraReceiptNumber || ''),
      reasonCode: body.reasonCode || 'QUANTITY_ADJUSTMENT',
      reasonDescription: String(body.reasonDescription || ''),
      correctedAmountKes: Number(body.correctedAmountKes || 0),
      correctedTaxKes: Number(body.correctedTaxKes || 0),
      approvedByUserId: session.actor.userId,
    });

    if (!cn.valid || !cn.payload) {
      return NextResponse.json({ success: false, error: cn.error }, { status: 400 });
    }

    const creditNoteNumber = `RCN-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const createdCn = await farmersDb.etimsCreditNote.create({
      data: {
        creditNoteNumber,
        originalInvoiceId: originalInvoice.id,
        reasonCode: String(body.reasonCode || 'QUANTITY_ADJUSTMENT'),
        reasonDescription: String(body.reasonDescription || '').trim(),
        correctedAmountKes: Number(body.correctedAmountKes),
        correctedTaxKes: Number(body.correctedTaxKes || 0),
        approvalStatus: 'APPROVED',
        approvedByUserId: session.actor.userId,
        approvedAt: new Date(),
        submissionStatus: 'DRAFT',
        createdByUserId: session.actor.userId,
      },
    });

    let transmission = null;
    if (body.submitNow === true) {
      transmission = await transmitPayloadToKraEtims({
        invoiceId: originalInvoice.id,
        endpointPath: '/trnsSales/saveSales',
        payload: cn.payload,
      });

      await farmersDb.etimsCreditNote.update({
        where: { id: createdCn.id },
        data: {
          submissionStatus: transmission.accepted
            ? 'ACCEPTED'
            : transmission.transmitted
              ? 'REJECTED'
              : 'DRAFT',
          kraCreditReceiptNo: transmission.kraReceiptNumber || null,
        },
      });

      if (transmission.accepted) {
        await farmersDb.etimsInvoiceRecord.update({
          where: { id: originalInvoice.id },
          data: { lifecycleStatus: 'CREDIT_NOTE_PROCESSED' },
        });
      }
    }

    await farmersDb.etimsTransaction.create({
      data: {
        invoiceId: originalInvoice.id,
        transactionType: 'CREDIT_NOTE',
        fromStatus: originalInvoice.lifecycleStatus,
        toStatus: transmission?.accepted ? 'CREDIT_NOTE_PROCESSED' : originalInvoice.lifecycleStatus,
        actorUserId: session.actor.userId,
        notes: `Credit Note ${creditNoteNumber} created (${createdCn.reasonCode}).`,
      },
    });

    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'CREDIT_NOTE',
      resource: 'EtimsCreditNote',
      resourceId: createdCn.id,
      ipAddress: ip,
      details: { creditNoteNumber, originalInvoiceNumber: originalInvoice.invoiceNumber },
    });

    return NextResponse.json({ success: true, creditNote: createdCn, transmission }, { status: 201 });
  }

  // 2. Prepare & Submit Reverse Invoice for a validated PurchaseRecord
  if (!canRecordPurchases(session.actor)) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: Only Procurement Officers or Client Org Admins can prepare & submit reverse invoices.',
      },
      { status: 403 }
    );
  }

  const purchaseId = String(body.purchaseId || '').trim();
  const purchase = await farmersDb.purchaseRecord.findFirst({
    where: {
      id: purchaseId,
      supplier: { farmer: { project: { clientId: session.clientId } } },
    },
    include: {
      invoiceRecord: true,
      supplier: {
        include: {
          farmer: true,
          agreements: true,
          secondaryDevices: true,
        },
      },
    },
  });

  if (!purchase) {
    return NextResponse.json({ success: false, error: 'Purchase record not found.' }, { status: 404 });
  }

  if (purchase.invoiceRecord?.lockedImmutable) {
    return NextResponse.json(
      {
        success: false,
        error:
          'This purchase already has a transmitted immutable reverse invoice. Use the Credit Note workflow for corrections.',
      },
      { status: 409 }
    );
  }

  const farmer = purchase.supplier.farmer;
  const activeDevice = purchase.supplier.secondaryDevices.find(
    (d) => d.provisioningStatus === 'ACTIVE' && d.kraDeviceReference
  );
  const sellerTin = farmer.kraPinEncrypted ? decryptEnterprisePii(farmer.kraPinEncrypted) || '' : '';
  const etimsConfig = getEtimsConfigFromEnv();

  const prep = prepareReverseInvoice({
    purchaseRef: purchase.purchaseRef,
    purchaseValidated: purchase.validationStatus === 'VALIDATED',
    sellerEligibility: {
      pinStatus:
        purchase.supplier.pinVerificationStatus === 'CONFIRMED' ||
        ['PIN_CONFIRMED', 'READY_FOR_ETIMS_ONBOARDING', 'SUCCESSFULLY_ONBOARDED'].includes(
          farmer.onboardingStatus
        )
          ? 'PIN_CONFIRMED'
          : 'UNVERIFIED',
      dataProcessingConsent: farmer.dataProcessingConsent as ConsentStatus,
      reverseInvoicingConsent: farmer.reverseInvoicingConsent as ConsentStatus,
      hasActiveSupplierAgreement: purchase.supplier.agreements.some((a) => a.status === 'ACTIVE'),
      secondaryDeviceStatus: activeDevice ? 'ACTIVE' : 'NOT_PROVISIONED',
    },
    buyerTin: etimsConfig.buyerTin,
    sellerTin,
    secondaryDeviceRef: activeDevice?.kraDeviceReference ?? null,
    commodity: purchase.commodity,
    quantity: Number(purchase.quantity),
    unitPriceKes: Number(purchase.unitPriceKes),
    grossAmountKes: Number(purchase.grossAmountKes),
    taxAmountKes: Number(purchase.taxAmountKes),
    netAmountKes: Number(purchase.netAmountKes),
    taxClassificationCode: purchase.taxClassificationCode as KraTaxClassificationCode,
    etimsChannel: etimsConfig.channel,
    etimsEnvironment: etimsConfig.environment,
  });

  if (!prep.ready || !prep.etimsPayload) {
    return NextResponse.json(
      { success: false, blockingReasons: prep.blockingReasons, error: prep.blockingReasons[0] },
      { status: 422 }
    );
  }

  // Upsert EtimsInvoiceRecord
  const invoiceNumber =
    purchase.invoiceRecord?.invoiceNumber ||
    `RINV-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const invoiceRecord = purchase.invoiceRecord
    ? await farmersDb.etimsInvoiceRecord.update({
        where: { id: purchase.invoiceRecord.id },
        data: {
          lifecycleStatus: 'INVOICE_VALIDATED',
          etimsEnvironment: etimsConfig.environment,
          etimsChannel: etimsConfig.channel,
        },
      })
    : await farmersDb.etimsInvoiceRecord.create({
        data: {
          invoiceNumber,
          idempotencyKey: purchase.idempotencyKey,
          purchaseId: purchase.id,
          supplierId: purchase.supplierId,
          workflowType: 'REVERSE_INVOICING',
          lifecycleStatus: 'INVOICE_VALIDATED',
          etimsEnvironment: etimsConfig.environment,
          etimsChannel: etimsConfig.channel,
          grossAmountKes: purchase.grossAmountKes,
          taxAmountKes: purchase.taxAmountKes,
          netAmountKes: purchase.netAmountKes,
        },
      });

  const gate = assertEtimsSubmissionAllowed(etimsConfig);
  if (!gate.allowed) {
    return NextResponse.json(
      {
        success: false,
        prepared: true,
        invoice: invoiceRecord,
        error: gate.reason,
      },
      { status: 403 }
    );
  }

  // Transmit to KRA eTIMS OSCU/VSCU endpoint
  const outcome = await transmitPayloadToKraEtims({
    invoiceId: invoiceRecord.id,
    endpointPath: '/trnsSales/saveSales',
    payload: prep.etimsPayload,
    config: etimsConfig,
  });

  const nextStatus = outcome.accepted ? 'ACCEPTED' : 'REJECTED';
  const updatedInvoice = await farmersDb.etimsInvoiceRecord.update({
    where: { id: invoiceRecord.id },
    data: {
      lifecycleStatus: nextStatus,
      submissionAttemptCount: { increment: 1 },
      transmittedAt: new Date(),
      acceptedAt: outcome.accepted ? new Date() : null,
      kraReceiptNumber: outcome.kraReceiptNumber || null,
      kraInternalData: outcome.kraInternalData || null,
      kraReceiptSignature: outcome.kraReceiptSignature || null,
      kraSdcId: outcome.kraSdcId || null,
      rejectedReason: outcome.accepted ? null : outcome.resultMessage,
      reconciliationStatus: outcome.accepted ? 'RECONCILED' : 'EXCEPTION',
      lockedImmutable: outcome.accepted,
    },
  });

  await farmersDb.etimsTransaction.create({
    data: {
      invoiceId: invoiceRecord.id,
      transactionType: 'REVERSE_INVOICE',
      fromStatus: 'INVOICE_VALIDATED',
      toStatus: nextStatus,
      actorUserId: session.actor.userId,
      notes: outcome.resultMessage,
    },
  });

  // Notify farmer automatically upon KRA acceptance
  if (outcome.accepted) {
    const msg = composeFarmerInvoiceNotificationText({
      farmerName: farmer.fullName,
      invoiceReference: updatedInvoice.kraReceiptNumber || updatedInvoice.invoiceNumber,
      purchaseDate: purchase.purchaseDate.toISOString().slice(0, 10),
      commodity: purchase.commodity,
      quantity: Number(purchase.quantity),
      unitOfMeasurement: purchase.unitOfMeasurement,
      amountKes: Number(purchase.grossAmountKes),
    });

    const channel: 'SMS' | 'EMAIL' = farmer.phoneNumber ? 'SMS' : 'EMAIL';
    const recipient = channel === 'SMS' ? farmer.phoneNumber : farmer.email || '';
    if (recipient) {
      const notifResult = await sendEnterpriseNotificationChannel({
        channel,
        recipient,
        subject: `KRA eTIMS Reverse Invoice ${updatedInvoice.invoiceNumber}`,
        message: msg,
      });

      await farmersDb.etimsNotificationLog.create({
        data: {
          invoiceId: updatedInvoice.id,
          farmerId: farmer.id,
          channel,
          recipientMasked: maskNotificationRecipient(recipient),
          notificationType: 'REVERSE_INVOICE',
          messageSummary: `Reverse Invoice ${updatedInvoice.invoiceNumber} — KES ${Number(purchase.grossAmountKes).toFixed(2)}`,
          deliveryStatus: notifResult.sent ? 'SENT' : 'FAILED',
          providerMessageId: notifResult.providerMessageId || null,
          errorMessage: notifResult.error || null,
          sentAt: notifResult.sent ? new Date() : null,
        },
      });
    }
  }

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'ETIMS_SUBMIT',
    resource: 'EtimsInvoiceRecord',
    resourceId: updatedInvoice.id,
    ipAddress: ip,
    details: {
      invoiceNumber: updatedInvoice.invoiceNumber,
      accepted: outcome.accepted,
      resultCode: outcome.resultCode,
    },
  });

  return NextResponse.json({
    success: outcome.accepted,
    invoice: updatedInvoice,
    transmission: outcome,
  });
}
