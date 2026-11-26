import { NextResponse } from 'next/server';
import { getEnterpriseClientBranding } from '../../../lib/client-branding';
import { getEtimsConfigFromEnv, assertEtimsSubmissionAllowed } from '../../../lib/etims-reverse-invoicing';
import { verifyEnterpriseSmtpHealth } from '../../../lib/notifications';

export async function GET() {
  const branding = getEnterpriseClientBranding();
  const etims = getEtimsConfigFromEnv();
  const etimsGate = assertEtimsSubmissionAllowed(etims);
  const smtp = await verifyEnterpriseSmtpHealth();

  return NextResponse.json({
    status: 'ok',
    product: 'PRODUCT_C_PRIVATE_ENTERPRISE_FARMERS_ETIMS',
    projectCode: branding.projectCode,
    organizationName: branding.organizationName,
    isolatedDatabaseConfigured: Boolean(process.env.FARMERS_DATABASE_URL),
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
  });
}
