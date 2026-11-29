import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyAdminCaller } from '@/lib/admin-auth';
import { verifySmtpHealth } from '@/lib/email/reply';
import { fetchKraEcosystemSummary } from '@/lib/kra-ecosystem-client';

export async function GET(req: NextRequest) {
  const admin = await verifyAdminCaller(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Business Admin access required.' },
      { status: 403 }
    );
  }

  let dbStatus = 'Operational';
  let dbLatency = 0;
  try {
    const start = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    dbLatency = Date.now() - start;
  } catch {
    dbStatus = 'Outage';
  }

  const kraStart = Date.now();
  const kraSummary = await fetchKraEcosystemSummary();
  const kraLatency = Date.now() - kraStart;

  const smtpHealth = await verifySmtpHealth();

  const staffCount = await (prisma as any).businessStaffUser
    ?.count({ where: { isActive: true } })
    .catch(() => 0);

  return NextResponse.json({
    success: true,
    checkedAt: new Date().toISOString(),
    metrics: [
      { label: 'Postgres Latency', value: `${dbLatency}ms`, status: dbStatus },
      { label: 'Active Staff', value: String(staffCount || 0), status: 'Operational' },
    ],
    services: [
      {
        name: 'Primary PostgreSQL Database',
        status: dbStatus,
        latency: `${dbLatency}ms`,
      },
      {
        name: 'KRA Portal Partner API (kra.akubrecah.com)',
        status:
          kraSummary.status === 'connected'
            ? 'Operational'
            : kraSummary.status === 'unconfigured'
            ? 'Unconfigured'
            : 'Degraded',
        latency: `${kraLatency}ms`,
        detail: kraSummary.error || null,
      },
      {
        name: 'Agency SMTP Mailer',
        status: smtpHealth.configured && smtpHealth.healthy ? 'Operational' : smtpHealth.configured ? 'Degraded' : 'Unconfigured',
        latency: smtpHealth.configured ? 'verified' : 'N/A',
      },
    ],
  });
}
