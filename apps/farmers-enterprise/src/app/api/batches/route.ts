import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../lib/db';
import { canBrowseFarmerDirectory } from '../../../lib/auth';
import { resolveEnterpriseRequestSession } from '../../../lib/session';
import { generateImportErrorReportCsv } from '../../../lib/farmer-onboarding';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!canBrowseFarmerDirectory(session.actor)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const batchId = req.nextUrl.searchParams.get('batchId');
  const format = req.nextUrl.searchParams.get('errors');

  if (batchId && format === 'csv') {
    const batch = await farmersDb.farmerBatch.findFirst({
      where: { id: batchId, project: { clientId: session.clientId } },
      include: { importErrors: { orderBy: { originalRowNumber: 'asc' } } },
    });
    if (!batch) {
      return NextResponse.json({ success: false, error: 'Batch not found.' }, { status: 404 });
    }
    const csv = generateImportErrorReportCsv(
      batch.importErrors.map((e) => ({
        originalRowNumber: e.originalRowNumber,
        farmerReference: e.farmerReference || `ROW-${e.originalRowNumber}`,
        invalidField: e.invalidField,
        validationError: e.validationError,
        requiredCorrection: e.requiredCorrection,
      }))
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${batch.batchCode}_errors.csv"`,
      },
    });
  }

  const batches = await farmersDb.farmerBatch.findMany({
    where: { project: { clientId: session.clientId } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return NextResponse.json({ success: true, batches });
}
