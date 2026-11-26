import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import { resolveEnterpriseRequestSession } from '../../../../lib/session';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (
    !['CLIENT_ORG_ADMIN', 'AKUBRECAH_PROJECT_ADMIN', 'CLIENT_COMPLIANCE_OFFICER', 'AUTHORIZED_AUDITOR'].includes(
      session.actor.role
    )
  ) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const actionFilter = req.nextUrl.searchParams.get('action')?.trim() || undefined;
  const limit = Math.min(200, Math.max(10, Number(req.nextUrl.searchParams.get('limit') || 50)));

  const logs = await farmersDb.enterpriseAuditLog.findMany({
    where: actionFilter ? { action: actionFilter } : undefined,
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return NextResponse.json({ success: true, logs });
}
