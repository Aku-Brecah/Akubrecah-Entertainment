import { NextRequest, NextResponse } from 'next/server';
import {
  FARMERS_PORTAL_COOKIE,
  FARMERS_ADMIN_COOKIE,
  verifyEnterpriseSession,
} from '../../../lib/auth';
import {
  buildEnterpriseFinancialReport,
  exportReportRowsToCsv,
} from '../../../lib/enterprise-reports';

export async function GET(req: NextRequest) {
  const caller =
    verifyEnterpriseSession(req.cookies.get(FARMERS_ADMIN_COOKIE)?.value, 'FARMERS_ADMIN') ||
    verifyEnterpriseSession(req.cookies.get(FARMERS_PORTAL_COOKIE)?.value, 'FARMERS_PORTAL');

  if (!caller || caller.role === 'INVITED_FARMER') {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const report = buildEnterpriseFinancialReport(caller, []);
  if (req.nextUrl.searchParams.get('format') === 'csv') {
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
