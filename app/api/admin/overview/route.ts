import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyAdminCaller } from '@/lib/admin-auth';
import { fetchKraEcosystemSummary } from '@/lib/kra-ecosystem-client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const admin = await verifyAdminCaller(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Business Admin session required.' },
      { status: 403 }
    );
  }

  const db = prisma as any;
  try {
    const [
      customersCount,
      leadsCount,
      ordersCount,
      invoices,
      inquiriesCount,
      unreadInquiriesCount,
      articlesCount,
      publishedArticlesCount,
      projectsCount,
      staffCount,
      recentLeads,
      recentInvoices,
      recentInquiries,
      recentLogs,
      kraEcosystem,
    ] = await Promise.all([
      db.businessCustomer?.count().catch(() => 0),
      db.businessLead?.count().catch(() => 0),
      db.businessOrder?.count().catch(() => 0),
      db.businessInvoice?.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      db.inquiry?.count().catch(() => 0),
      db.inquiry?.count({ where: { isRead: false } }).catch(() => 0),
      db.article?.count().catch(() => 0),
      db.article?.count({ where: { isPublished: true } }).catch(() => 0),
      db.project?.count().catch(() => 0),
      db.businessStaffUser?.count({ where: { isActive: true } }).catch(() => 0),
      db.businessLead?.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }).catch(() => []),
      db.businessInvoice?.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }).catch(() => []),
      db.inquiry?.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }).catch(() => []),
      db.systemLog
        ?.findMany({
          orderBy: { timestamp: 'desc' },
          take: 15,
        })
        .catch(() => []),
      fetchKraEcosystemSummary(),
    ]);

    const invoiceList = Array.isArray(invoices) ? invoices : [];
    const totalInvoicedKes = invoiceList.reduce(
      (sum: number, inv: any) => sum + Number(inv.totalKes || 0),
      0
    );
    const totalCollectedKes = invoiceList
      .filter((inv: any) => inv.status === 'paid')
      .reduce((sum: number, inv: any) => sum + Number(inv.paidAmountKes ?? inv.totalKes ?? 0), 0);

    return NextResponse.json({
      success: true,
      admin,
      isolationBoundary: 'PRODUCT_A_MAIN_BUSINESS_ADMIN',
      stats: {
        customersCount: Number(customersCount || 0),
        leadsCount: Number(leadsCount || 0),
        ordersCount: Number(ordersCount || 0),
        inquiriesCount: Number(inquiriesCount || 0),
        unreadInquiriesCount: Number(unreadInquiriesCount || 0),
        articlesCount: Number(articlesCount || 0),
        publishedArticlesCount: Number(publishedArticlesCount || 0),
        projectsCount: Number(projectsCount || 0),
        staffCount: Number(staffCount || 0),
        totalInvoicedKes,
        totalCollectedKes,
      },
      ecosystem: {
        kraPortal: kraEcosystem,
        farmersEnterprise: {
          portalUrl: process.env.FARMERS_PORTAL_URL || 'https://farmers.akubrecah.com',
          adminUrl: process.env.FARMERS_ADMIN_URL || 'https://farmers-admin.akubrecah.com',
        },
      },
      recentLeads: recentLeads || [],
      recentInvoices: recentInvoices || [],
      recentInquiries: recentInquiries || [],
      recentLogs: recentLogs || [],
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load Business Admin overview.' },
      { status: 500 }
    );
  }
}
