import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../lib/db';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../lib/session';
import {
  buildEnterpriseFinancialReport,
  exportReportRowsToCsv,
  type FarmerReportRow,
} from '../../../lib/enterprise-reports';
import { extractClientIp } from '../../../lib/rate-limit';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session || session.actor.role === 'INVITED_FARMER') {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const countyFilter = req.nextUrl.searchParams.get('county')?.trim() || undefined;
  const farmers = await farmersDb.farmer.findMany({
    where: {
      project: { clientId: session.clientId },
      ...(countyFilter ? { county: { equals: countyFilter, mode: 'insensitive' } } : {}),
    },
    include: {
      supplierProfile: {
        include: {
          purchases: {
            include: {
              invoiceRecord: {
                include: { creditNotes: { select: { id: true } } },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 10000,
  });

  const sourceRows: FarmerReportRow[] = farmers.map((f) => {
    const purchases = f.supplierProfile?.purchases ?? [];
    let totalPurchasesKes = 0;
    let acceptedInvoicesCount = 0;
    let rejectedInvoicesCount = 0;
    let creditNotesCount = 0;

    for (const p of purchases) {
      totalPurchasesKes += Number(p.grossAmountKes);
      if (p.invoiceRecord) {
        if (['ACCEPTED', 'FARMER_NOTIFIED', 'ARCHIVED', 'CREDIT_NOTE_PROCESSED'].includes(p.invoiceRecord.lifecycleStatus)) {
          acceptedInvoicesCount++;
        } else if (p.invoiceRecord.lifecycleStatus === 'REJECTED') {
          rejectedInvoicesCount++;
        }
        creditNotesCount += p.invoiceRecord.creditNotes.length;
      }
    }

    return {
      farmerCode: f.farmerCode,
      fullName: f.fullName,
      nationalIdMasked: f.nationalIdMasked,
      kraPinMasked: f.kraPinMasked,
      county: f.county,
      cooperative: f.cooperative,
      onboardingStatus: f.onboardingStatus,
      totalPurchasesKes: Math.round(totalPurchasesKes * 100) / 100,
      acceptedInvoicesCount,
      rejectedInvoicesCount,
      creditNotesCount,
    };
  });

  const report = buildEnterpriseFinancialReport(session.actor, sourceRows);

  if (req.nextUrl.searchParams.get('format') === 'csv') {
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'REPORT_EXPORT',
      resource: 'FinancialSummaryReport',
      ipAddress: extractClientIp(req),
      details: { rowCount: report.rows.length, piiStripped: report.piiStripped },
    });

    return new NextResponse(exportReportRowsToCsv(report.rows), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="enterprise_financial_report.csv"',
      },
    });
  }

  return NextResponse.json({ success: true, report });
}
