import { redirect } from 'next/navigation';
import { getEnterpriseClientBranding } from '../lib/client-branding';
import { getEtimsConfigFromEnv, assertEtimsSubmissionAllowed } from '../lib/etims-reverse-invoicing';
import { resolveEnterpriseServerSession } from '../lib/session';
import { PortalWorkbench } from '../components/portal-workbench';

export const dynamic = 'force-dynamic';

/**
 * Product C — Private Client Operational Dashboard
 * Domain: farmers.akubrecah.com (or configured client-branded hostname)
 */
export default async function EnterpriseClientOperationalPortal() {
  const session = await resolveEnterpriseServerSession();
  if (!session) {
    redirect('/login?surface=portal');
  }
  if (session.actor.role === 'INVITED_FARMER') {
    redirect('/farmer');
  }

  const brand = getEnterpriseClientBranding();
  const etimsConfig = getEtimsConfigFromEnv();
  const etimsGate = assertEtimsSubmissionAllowed(etimsConfig);

  return (
    <PortalWorkbench
      brand={brand}
      actor={session.actor}
      etimsEnvironment={etimsConfig.environment}
      etimsChannel={etimsConfig.channel}
      etimsAllowed={etimsGate.allowed}
      etimsGateReason={etimsGate.reason}
    />
  );
}
