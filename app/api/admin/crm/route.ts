/**
 * Product A — Main Business Administration CRM, Sales, Orders, Quotations, Invoices & Announcements API
 * Domain boundary: admin.akubrecah.com
 *
 * Security Invariant (Requirement 2.4 & 3.2):
 *  - NEVER queries or returns private enterprise farmer records or public KRA certificate downloads.
 *  - Only exposes non-sensitive project-level commercial contract summaries (EnterpriseContractSummary).
 */

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyAdminCaller } from '@/lib/admin-auth';
import { createSystemLog } from '@/lib/prisma';

export const BUSINESS_SERVICE_CATALOGUE = [
  {
    code: 'SRV-COMP-01',
    category: 'computer_printer',
    name: 'Computer & Printer Diagnostics, Maintenance & Repair',
    description: 'Hardware troubleshooting, printer servicing, network printer setup, workstation upgrades, and preventive maintenance.',
    basePriceKes: 2500,
    billingUnit: 'per unit / visit',
  },
  {
    code: 'SRV-SDEV-02',
    category: 'software_dev',
    name: 'Custom Software & Web/Mobile Application Development',
    description: 'Full-stack web applications, mobile apps, M-Pesa payment integrations, and enterprise automation portals.',
    basePriceKes: 85000,
    billingUnit: 'per project milestone',
  },
  {
    code: 'SRV-SINS-03',
    category: 'software_install',
    name: 'Operating System, Office & Enterprise Software Installation',
    description: 'Licensed OS deployment, productivity suites, antivirus hardening, drivers, and workstation readiness.',
    basePriceKes: 1500,
    billingUnit: 'per workstation',
  },
  {
    code: 'SRV-BRND-04',
    category: 'branding_design',
    name: 'Corporate Branding, Logo & Graphic Design',
    description: 'Visual identity systems, brand guidelines, marketing collateral, banners, signage, and digital creative assets.',
    basePriceKes: 7500,
    billingUnit: 'per package',
  },
  {
    code: 'SRV-PRNT-05',
    category: 'printing',
    name: 'Commercial & Document Printing Services',
    description: 'High-resolution bulk document printing, business cards, brochures, binding, lamination, and branded stationery.',
    basePriceKes: 500,
    billingUnit: 'per batch',
  },
  {
    code: 'SRV-ECIT-06',
    category: 'ecitizen',
    name: 'eCitizen & Digital Government Assistance Services',
    description: 'Assisted digital citizen support for business registration, passport/civil applications, NTSA, and statutory portals.',
    basePriceKes: 500,
    billingUnit: 'per application',
  },
  {
    code: 'SRV-SUPP-07',
    category: 'support',
    name: 'Managed IT & Dedicated Customer Support Retainer',
    description: 'Ongoing SLA technical support, helpdesk response, backup monitoring, and staff assistance.',
    basePriceKes: 15000,
    billingUnit: 'per month',
  },
];

const DEFAULT_ENTERPRISE_CONTRACT_SUMMARY = {
  contractCode: 'ENT-2026-FARMERS-10K',
  clientDisplayName: 'Commissioned Agribusiness Enterprise Client (Isolated Instance)',
  projectTitle: '10,000-Farmer KRA PIN Onboarding & eTIMS Reverse Invoicing Platform',
  scopeSummary:
    'Dedicated private single-client enterprise platform on farmers.akubrecah.com & farmers-admin.akubrecah.com. Covers 10,000+ farmer bulk PIN validation/registration assistance, dual-purpose KDPA consent, supplier directory, agricultural purchase ledger, and KRA eTIMS Reverse Invoicing (OSCU/VSCU). Farmer PII is strictly isolated in the dedicated enterprise database.',
  farmerTargetCount: 10000,
  contractStatus: 'active',
  milestoneSummary: [
    { milestone: 'M1 · Dedicated Infrastructure & Private Auth Isolation', status: 'Completed' },
    { milestone: 'M2 · 10,000-Farmer Bulk Import & KDPA Dual-Consent Engine', status: 'Active' },
    { milestone: 'M3 · KRA eTIMS OSCU/VSCU Reverse Invoicing Sandbox & KYC Handover', status: 'In Progress' },
  ],
  integrationFeeKes: 450000,
  recurringMaintenanceKes: 65000,
  billingStatus: 'current',
  supportTier: 'Dedicated Enterprise SLA (Zero Direct Farmer Fee — Buyer-Borne Cost)',
  dedicatedDomain: 'farmers.akubrecah.com',
};

export async function GET(req: NextRequest) {
  const caller = await verifyAdminCaller(req);
  if (!caller) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Business Administrator login required.' },
      { status: 401 }
    );
  }

  const db = prisma as any;
  try {
    const [
      customers,
      leads,
      orders,
      quotations,
      invoices,
      announcements,
      inquiriesCount,
      contracts,
      serviceOfferings,
    ] = await Promise.all([
      db.businessCustomer?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.businessLead?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.businessOrder?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.businessQuotation?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.businessInvoice?.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
      db.businessAnnouncement?.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []),
      db.inquiry?.count().catch(() => 0),
      db.enterpriseContractSummary?.findMany({ orderBy: { createdAt: 'desc' } }).catch(() => []),
      db.serviceOffering?.findMany({ orderBy: { displayOrder: 'asc' } }).catch(() => []),
    ]);

    const safeCustomers = customers || [];
    const safeLeads = leads || [];
    const safeOrders = orders || [];
    const safeQuotations = quotations || [];
    const safeInvoices = invoices || [];
    const safeContracts =
      contracts && contracts.length > 0 ? contracts : [DEFAULT_ENTERPRISE_CONTRACT_SUMMARY];

    const totalPaidInvoicesKes = safeInvoices
      .filter((inv: any) => inv.status === 'paid')
      .reduce((acc: number, inv: any) => acc + Number(inv.totalAmount || 0), 0);

    const openPipelineKes = safeLeads
      .filter((l: any) => !['won', 'lost'].includes(l.stage))
      .reduce((acc: number, l: any) => acc + Number(l.estimatedValue || 0), 0);

    return NextResponse.json({
      success: true,
      caller,
      isolationPolicy: {
        productBoundary: 'PRODUCT_A_BUSINESS_PLATFORM',
        exposesPrivateEnterpriseFarmerPii: false,
        exposesPublicKraCertificates: false,
      },
      summary: {
        totalCustomers: safeCustomers.length,
        totalLeads: safeLeads.length,
        websiteInquiries: inquiriesCount || 0,
        activeOrders: safeOrders.filter((o: any) => o.status !== 'cancelled').length,
        openQuotations: safeQuotations.filter((q: any) => q.status === 'sent' || q.status === 'draft').length,
        totalInvoices: safeInvoices.length,
        totalPaidInvoicesKes,
        openPipelineKes,
      },
      catalogue: BUSINESS_SERVICE_CATALOGUE,
      dbServiceOfferings: serviceOfferings || [],
      customers: safeCustomers,
      leads: safeLeads,
      orders: safeOrders,
      quotations: safeQuotations,
      invoices: safeInvoices,
      announcements: announcements || [],
      enterpriseContracts: safeContracts,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load business CRM data.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const caller = await verifyAdminCaller(req);
  if (!caller) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Business Administrator login required.' },
      { status: 401 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const entity = String(body.entity || '');
    const db = prisma as any;

    if (entity === 'customer') {
      const name = String(body.name || '').trim();
      if (!name) {
        return NextResponse.json({ success: false, error: 'Customer name is required.' }, { status: 400 });
      }
      const customerCode =
        String(body.customerCode || '').trim() ||
        `AKU-CUST-${Math.floor(1000 + Math.random() * 9000)}`;
      const created = await db.businessCustomer?.create({
        data: {
          id: crypto.randomUUID(),
          customerCode,
          name,
          companyName: body.companyName ? String(body.companyName).trim() : null,
          email: body.email ? String(body.email).trim().toLowerCase() : null,
          phone: body.phone ? String(body.phone).trim() : null,
          kraPin: body.kraPin ? String(body.kraPin).trim().toUpperCase() : null,
          category: String(body.category || 'corporate'),
          address: body.address ? String(body.address).trim() : null,
          notes: body.notes ? String(body.notes).trim() : null,
          status: 'active',
        },
      });
      await createSystemLog({
        level: 'info',
        service: 'BUSINESS_CRM',
        message: `Created customer ${customerCode} (${name})`,
        actor: caller.email,
      });
      return NextResponse.json({ success: true, customer: created });
    }

    if (entity === 'lead') {
      const name = String(body.name || '').trim();
      const serviceCategory = String(body.serviceCategory || 'software_dev');
      if (!name) {
        return NextResponse.json({ success: false, error: 'Lead contact name is required.' }, { status: 400 });
      }
      const created = await db.businessLead?.create({
        data: {
          id: crypto.randomUUID(),
          name,
          company: body.company ? String(body.company).trim() : null,
          email: body.email ? String(body.email).trim().toLowerCase() : null,
          phone: body.phone ? String(body.phone).trim() : null,
          serviceCategory,
          source: String(body.source || 'website'),
          stage: String(body.stage || 'new'),
          estimatedValue: Number(body.estimatedValue || 0),
          notes: body.notes ? String(body.notes).trim() : null,
        },
      });
      return NextResponse.json({ success: true, lead: created });
    }

    if (entity === 'order') {
      const customerName = String(body.customerName || '').trim();
      const serviceCategory = String(body.serviceCategory || 'computer_printer');
      const subtotal = Number(body.subtotal || 0);
      const taxAmount = Number(body.taxAmount ?? Math.round(subtotal * 0.16 * 100) / 100);
      const totalAmount = Number(body.totalAmount ?? subtotal + taxAmount);

      if (!customerName) {
        return NextResponse.json({ success: false, error: 'Customer name is required for an order.' }, { status: 400 });
      }

      const orderNumber = `ORD-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const created = await db.businessOrder?.create({
        data: {
          id: crypto.randomUUID(),
          orderNumber,
          customerId: body.customerId || null,
          customerName,
          customerEmail: body.customerEmail || null,
          customerPhone: body.customerPhone || null,
          serviceCategory,
          items: Array.isArray(body.items) ? body.items : [],
          subtotal,
          taxAmount,
          totalAmount,
          status: String(body.status || 'pending'),
          paymentStatus: String(body.paymentStatus || 'unpaid'),
          notes: body.notes || null,
        },
      });
      return NextResponse.json({ success: true, order: created });
    }

    if (entity === 'quotation') {
      const customerName = String(body.customerName || '').trim();
      const serviceCategory = String(body.serviceCategory || 'software_dev');
      const subtotal = Number(body.subtotal || 0);
      const taxAmount = Number(body.taxAmount ?? Math.round(subtotal * 0.16 * 100) / 100);
      const totalAmount = Number(body.totalAmount ?? subtotal + taxAmount);

      if (!customerName) {
        return NextResponse.json({ success: false, error: 'Customer name is required for a quotation.' }, { status: 400 });
      }

      const quoteNumber = `QT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const created = await db.businessQuotation?.create({
        data: {
          id: crypto.randomUUID(),
          quoteNumber,
          customerId: body.customerId || null,
          customerName,
          customerEmail: body.customerEmail || null,
          customerPhone: body.customerPhone || null,
          serviceCategory,
          items: Array.isArray(body.items) ? body.items : [],
          subtotal,
          taxAmount,
          totalAmount,
          validUntil: body.validUntil ? new Date(body.validUntil) : new Date(Date.now() + 30 * 86400000),
          status: String(body.status || 'sent'),
          notes: body.notes || null,
        },
      });
      return NextResponse.json({ success: true, quotation: created });
    }

    if (entity === 'invoice') {
      const customerName = String(body.customerName || '').trim();
      const subtotal = Number(body.subtotal || 0);
      const taxAmount = Number(body.taxAmount ?? Math.round(subtotal * 0.16 * 100) / 100);
      const totalAmount = Number(body.totalAmount ?? subtotal + taxAmount);

      if (!customerName) {
        return NextResponse.json({ success: false, error: 'Customer name is required for an invoice.' }, { status: 400 });
      }

      const invoiceNumber = `INV-AKU-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const created = await db.businessInvoice?.create({
        data: {
          id: crypto.randomUUID(),
          invoiceNumber,
          orderId: body.orderId || null,
          customerId: body.customerId || null,
          customerName,
          customerEmail: body.customerEmail || null,
          customerPhone: body.customerPhone || null,
          items: Array.isArray(body.items) ? body.items : [],
          subtotal,
          taxAmount,
          totalAmount,
          status: String(body.status || 'unpaid'),
          dueDate: body.dueDate ? new Date(body.dueDate) : new Date(Date.now() + 14 * 86400000),
          paymentMethod: body.paymentMethod || null,
          paymentReference: body.paymentReference || null,
          notes: body.notes || null,
        },
      });
      return NextResponse.json({ success: true, invoice: created });
    }

    if (entity === 'announcement') {
      const title = String(body.title || '').trim();
      const summary = String(body.summary || '').trim();
      const content = String(body.content || summary).trim();
      if (!title || !summary) {
        return NextResponse.json({ success: false, error: 'Announcement title and summary are required.' }, { status: 400 });
      }
      const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
      const created = await db.businessAnnouncement?.create({
        data: {
          id: crypto.randomUUID(),
          title,
          slug,
          summary,
          content,
          category: String(body.category || 'company'),
          isPinned: Boolean(body.isPinned),
          isPublished: true,
        },
      });
      return NextResponse.json({ success: true, announcement: created });
    }

    return NextResponse.json({ success: false, error: 'Unsupported CRM entity.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save CRM record.' },
      { status: 500 }
    );
  }
}
