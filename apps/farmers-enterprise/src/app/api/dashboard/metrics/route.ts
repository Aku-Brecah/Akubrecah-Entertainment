import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import { ensureEnterpriseBootstrap } from '../../../../lib/bootstrap';
import { resolveEnterpriseRequestSession } from '../../../../lib/session';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (session.actor.role === 'INVITED_FARMER') {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const ctx = await ensureEnterpriseBootstrap();
  const projectWhere = { project: { clientId: session.clientId } };

  const [
    client,
    totalFarmers,
    validatedFarmers,
    existingPins,
    requiringPinAssist,
    pinAppsPending,
    pinsConfirmed,
    awaitingDualConsent,
    readyForEtims,
    activeSellers,
    purchasesCount,
    invoicesAccepted,
    invoicesPending,
    invoicesFailed,
    creditNotesCount,
    recentBatches,
  ] = await Promise.all([
    farmersDb.enterpriseClient.findUnique({ where: { id: ctx.clientId } }),
    farmersDb.farmer.count({ where: projectWhere }),
    farmersDb.farmer.count({
      where: { ...projectWhere, onboardingStatus: { notIn: ['IMPORTED', 'VALIDATION_FAILED'] } },
    }),
    farmersDb.farmer.count({
      where: {
        ...projectWhere,
        pinCategory: {
          in: ['EXISTING_PIN_SUPPLIED', 'EXISTING_PIN_REQUIRES_VALIDATION', 'EXISTING_PIN_CERT_REQUIRED'],
        },
      },
    }),
    farmersDb.farmer.count({
      where: {
        ...projectWhere,
        pinCategory: { in: ['NO_PIN_IDENTIFIED', 'NEW_PIN_REG_ASSISTANCE_REQUIRED'] },
      },
    }),
    farmersDb.pinApplication.count({
      where: {
        farmer: projectWhere,
        status: { in: ['CHECKLIST_PENDING', 'READY', 'SUBMITTED', 'AWAITING_KRA'] },
      },
    }),
    farmersDb.farmer.count({
      where: {
        ...projectWhere,
        onboardingStatus: {
          in: ['PIN_CONFIRMED', 'READY_FOR_ETIMS_ONBOARDING', 'SUCCESSFULLY_ONBOARDED'],
        },
      },
    }),
    farmersDb.farmer.count({
      where: {
        ...projectWhere,
        OR: [
          { dataProcessingConsent: { not: 'GRANTED' } },
          { reverseInvoicingConsent: { not: 'GRANTED' } },
        ],
      },
    }),
    farmersDb.supplierProfile.count({
      where: { farmer: projectWhere, invoiceEligible: true },
    }),
    farmersDb.secondaryDeviceRecord.count({
      where: { supplier: { farmer: projectWhere }, provisioningStatus: 'ACTIVE' },
    }),
    farmersDb.purchaseRecord.count({
      where: { supplier: { farmer: projectWhere } },
    }),
    farmersDb.etimsInvoiceRecord.count({
      where: {
        purchase: { supplier: { farmer: projectWhere } },
        lifecycleStatus: { in: ['ACCEPTED', 'FARMER_NOTIFIED', 'ARCHIVED', 'CREDIT_NOTE_PROCESSED'] },
      },
    }),
    farmersDb.etimsInvoiceRecord.count({
      where: {
        purchase: { supplier: { farmer: projectWhere } },
        lifecycleStatus: {
          in: ['PURCHASE_RECORDED', 'PURCHASE_VALIDATED', 'INVOICE_PREPARED', 'INVOICE_VALIDATED', 'SUBMITTED_TO_ETIMS'],
        },
      },
    }),
    farmersDb.etimsInvoiceRecord.count({
      where: {
        purchase: { supplier: { farmer: projectWhere } },
        lifecycleStatus: 'REJECTED',
      },
    }),
    farmersDb.etimsCreditNote.count({
      where: {
        originalInvoice: { purchase: { supplier: { farmer: projectWhere } } },
      },
    }),
    farmersDb.farmerBatch.findMany({
      where: { project: { clientId: session.clientId } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
  ]);

  return NextResponse.json({
    success: true,
    metrics: {
      targetFarmers: client?.farmerOnboardingTarget ?? 10000,
      totalFarmers,
      validatedFarmers,
      existingPins,
      requiringPinAssist,
      pinAppsPending,
      pinsConfirmed,
      awaitingDualConsent,
      readyForEtims,
      activeSellers,
      purchasesCount,
      invoicesAccepted,
      invoicesPending,
      invoicesFailed,
      creditNotesCount,
    },
    recentBatches,
  });
}
