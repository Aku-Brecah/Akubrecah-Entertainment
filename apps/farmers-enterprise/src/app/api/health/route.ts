import { NextResponse } from 'next/server';
import { farmersDb } from '../../../lib/db';
import { getEnterpriseClientBranding } from '../../../lib/client-branding';
import { getEtimsConfigFromEnv, assertEtimsSubmissionAllowed } from '../../../lib/etims-reverse-invoicing';
import { verifyEnterpriseSmtpHealth } from '../../../lib/notifications';

export async function GET() {
  const branding = getEnterpriseClientBranding();
  const etims = getEtimsConfigFromEnv();
  const etimsGate = assertEtimsSubmissionAllowed(etims);
  const smtp = await verifyEnterpriseSmtpHealth();

  let databaseHealthy = false;
  let databaseError: string | undefined;
  try {
    await farmersDb.$queryRaw`SELECT 1`;
    databaseHealthy = true;
  } catch (err) {
    databaseError = err instanceof Error ? err.message : 'Database connection check failed';
  }

  return NextResponse.json(
    {
      status: databaseHealthy ? 'ok' : 'degraded',
      product: 'PRODUCT_C_PRIVATE_ENTERPRISE_FARMERS_ETIMS',
      projectCode: branding.projectCode,
      organizationName: branding.organizationName,
      isolatedDatabaseConfigured: Boolean(process.env.FARMERS_DATABASE_URL),
      databaseHealthy,
      ...(databaseError ? { databaseError: 'Database unreachable' } : {}),
      publicRegistrationEnabled: false,
      publicKraFeeInherited: false,
      etims: {
        environment: etims.environment,
        channel: etims.channel,
        buyerKycApproved: etims.buyerKycApproved,
        tisApproved: etims.tisApproved,
        submissionAllowed: etimsGate.allowed,
      },
      smtp: {
        configured: smtp.configured,
        healthy: smtp.healthy,
      },
      timestamp: new Date().toISOString(),
    },
    { status: databaseHealthy ? 200 : 503 }
  );
}
