/**
 * Product B — Independent KRA Administration Dashboard Data & Pricing Configuration API
 * Domain boundary: kra-admin.akubrecah.com
 *
 * Strictly isolated to Product B (Public KRA Certificate Service):
 *  - Certificate requests & PIN search logs
 *  - Generation & download records
 *  - Payment records & failed transactions
 *  - KRA customers & Cyber Cafe subscribers
 *  - Revenue reports
 *  - Admin download authorization audit trail
 *  - Configurable KES 20 service fee setting
 *  - Never touches Product C (Private 10,000-Farmer Enterprise Platform) records.
 */

import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyKraAdminCaller } from '@/lib/kra-admin-auth';
import {
  getPublicKraCertificatePriceKes,
  setPublicKraCertificatePriceKes,
} from '@/lib/kra-pricing';
import { isSmtpConfigured } from '@/lib/email/reply';

export async function GET(req: NextRequest) {
  const admin = await verifyKraAdminCaller(req);
  if (!admin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Unauthorized: Independent KRA Administrator session required.',
      },
      { status: 401 }
    );
  }

  const db = prisma as any;
  try {
    const [
      currentPriceKes,
      pinSearchCache,
      requestLogs,
      downloads,
      mpesaTxs,
      customers,
      cyberCafes,
      adminDownloadAudits,
      securityLogs,
    ] = await Promise.all([
      getPublicKraCertificatePriceKes(),
      db.kra_pin_cache?.findMany({ orderBy: { updated_at: 'desc' }, take: 50 }).catch(() => []),
      db.kraRequestLog?.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      db.certificateDownload?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.mpesaTransaction?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.users?.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      db.cyberCafe?.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      db.kraAdminDownloadAudit?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.systemLog
        ?.findMany({
          where: {
            service: {
              in: ['KRA_PORTAL', 'MPESA', 'CERTIFICATE', 'KRA_ADMIN', 'WHATSAPP_BOT'],
            },
          },
          orderBy: { timestamp: 'desc' },
          take: 50,
        })
        .catch(() => []),
    ]);

    const safeMpesa = mpesaTxs || [];
    const safeDownloads = downloads || [];
    const completedPayments = safeMpesa.filter((t: any) => t.status === 'COMPLETED');
    const failedTransactions = safeMpesa.filter((t: any) =>
      ['FAILED', 'CANCELLED', 'TIMED_OUT'].includes(t.status)
    );

    const totalRevenueKes = completedPayments.reduce(
      (sum: number, t: any) => sum + Number(t.amount || 0),
      0
    );

    const now = Date.now();
    const dayMs = 86_400_000;
    const todayRevenueKes = completedPayments
      .filter((t: any) => now - new Date(t.createdAt).getTime() <= dayMs)
      .reduce((sum: number, t: any) => sum + Number(t.amount || 0), 0);

    const thirtyDayRevenueKes = completedPayments
      .filter((t: any) => now - new Date(t.createdAt).getTime() <= 30 * dayMs)
      .reduce((sum: number, t: any) => sum + Number(t.amount || 0), 0);

    return NextResponse.json({
      success: true,
      admin,
      isolationBoundary: 'PRODUCT_B_PUBLIC_KRA_PORTAL',
      pricing: {
        ordinaryCustomerPriceKes: currentPriceKes,
        currency: 'KES',
        disclosure:
          "Akubrecah's public certificate retrieval & processing service charge (not a claim that KRA charges KES 20).",
      },
      metrics: {
        totalCertificateRequests: (requestLogs?.length || 0) + (pinSearchCache?.length || 0),
        totalDownloads: safeDownloads.length,
        completedPaymentsCount: completedPayments.length,
        failedTransactionsCount: failedTransactions.length,
        totalCustomers: (customers?.length || 0) + (cyberCafes?.length || 0),
        totalRevenueKes,
        todayRevenueKes,
        thirtyDayRevenueKes,
        adminDownloadsCount: (adminDownloadAudits || []).filter(
          (a: any) => a.status === 'DOWNLOADED' || a.status === 'AUTHORIZED'
        ).length,
      },
      certificateRequests:
        requestLogs && requestLogs.length > 0
          ? requestLogs
          : (pinSearchCache || []).map((c: any) => ({
              id: c.id,
              lookupType: c.id_number ? 'NATIONAL_ID' : 'PIN',
              maskedIdentifier: c.pin,
              resolvedPin: c.pin,
              taxpayerName: c.name,
              status: 'FOUND',
              channel: 'web',
              amountRequiredKes: currentPriceKes,
              createdAt: c.updated_at || c.created_at,
            })),
      downloadRecords: safeDownloads,
      paymentRecords: completedPayments,
      failedTransactions,
      customers: customers || [],
      cyberSubscribers: cyberCafes || [],
      adminDownloadAudits: adminDownloadAudits || [],
      emailSettings: {
        smtpConfigured: isSmtpConfigured(),
        smtpHost: process.env.SMTP_HOST || 'Not configured',
        smtpFrom: process.env.SMTP_FROM || 'kra-support@akubrecah.com',
        tlsStrict: true,
      },
      securityLogs: securityLogs || [],
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load KRA Admin overview.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const admin = await verifyKraAdminCaller(req);
  if (!admin || admin.role !== 'KRA Super Administrator') {
    return NextResponse.json(
      {
        success: false,
        error: 'Only a KRA Super Administrator can update the public KRA certificate service price.',
      },
      { status: 403 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const priceKes = Number(body.ordinaryCustomerPriceKes ?? body.priceKes);
    const updated = await setPublicKraCertificatePriceKes(priceKes, admin.email);
    return NextResponse.json({
      success: true,
      pricing: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update pricing.' },
      { status: 400 }
    );
  }
}
