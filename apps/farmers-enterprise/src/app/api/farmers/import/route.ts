import { NextRequest, NextResponse } from 'next/server';
import {
  FARMERS_PORTAL_COOKIE,
  FARMERS_ADMIN_COOKIE,
  verifyEnterpriseSession,
} from '../../../../lib/auth';
import {
  generateFarmerImportTemplateCsv,
  generateImportErrorReportCsv,
  processFarmerBatchInChunks,
  type RawFarmerImportRow,
} from '../../../../lib/farmer-onboarding';

function requireEnterpriseCaller(req: NextRequest) {
  const admin = verifyEnterpriseSession(req.cookies.get(FARMERS_ADMIN_COOKIE)?.value, 'FARMERS_ADMIN');
  const portal = verifyEnterpriseSession(req.cookies.get(FARMERS_PORTAL_COOKIE)?.value, 'FARMERS_PORTAL');
  return admin || portal;
}

export async function GET(req: NextRequest) {
  const caller = requireEnterpriseCaller(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (req.nextUrl.searchParams.get('template') === '1') {
    return new NextResponse(generateFarmerImportTemplateCsv(), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="akubrecah_farmers_import_template.csv"',
      },
    });
  }
  return NextResponse.json({
    success: true,
    maxRecommendedChunkSize: 500,
    templateUrl: '/api/farmers/import?template=1',
  });
}

export async function POST(req: NextRequest) {
  const caller = requireEnterpriseCaller(req);
  if (!caller || caller.role === 'INVITED_FARMER' || caller.role === 'CLIENT_FINANCE_OFFICER') {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Only authorized onboarding officers/admins may import farmer batches.' },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const rows: RawFarmerImportRow[] = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0) {
    return NextResponse.json({ success: false, error: 'No farmer rows supplied for import.' }, { status: 400 });
  }

  const result = await processFarmerBatchInChunks({
    rows,
    chunkSize: Number(body.chunkSize || 250),
    resumeAfterRowNumber: Number(body.resumeAfterRowNumber || 0),
  });

  return NextResponse.json({
    success: true,
    summary: {
      totalRows: result.totalRows,
      processedRows: result.processedRows,
      validRows: result.validRows,
      duplicateRows: result.duplicateRows,
      invalidRows: result.invalidRows,
      existingPinRows: result.existingPinRows,
      chunksProcessed: result.chunksProcessed,
      lastProcessedRowNumber: result.lastProcessedRowNumber,
    },
    errorReportCsv: result.errors.length > 0 ? generateImportErrorReportCsv(result.errors) : null,
  });
}
