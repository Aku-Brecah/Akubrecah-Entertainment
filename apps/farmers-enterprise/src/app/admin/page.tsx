import { redirect } from 'next/navigation';
import { getEnterpriseClientBranding } from '../../lib/client-branding';
import { getEtimsConfigFromEnv } from '../../lib/etims-reverse-invoicing';
import { resolveEnterpriseServerSession } from '../../lib/session';
import { AdminWorkbench } from '../../components/admin-workbench';

export const dynamic = 'force-dynamic';

/**
 * Product C — Dual-Scope Private Enterprise Administration Dashboard
 * Domain: farmers-admin.akubrecah.com
 */
export default async function EnterpriseDualScopeAdminPage() {
  const session = await resolveEnterpriseServerSession('FARMERS_ADMIN');
  if (!session) {
    redirect('/login?surface=admin');
  }
  if (
    session.actor.role !== 'CLIENT_ORG_ADMIN' &&
    session.actor.role !== 'AKUBRECAH_PROJECT_ADMIN'
  ) {
    redirect('/');
  }

  const brand = getEnterpriseClientBranding();
  const etims = getEtimsConfigFromEnv();

  return (
    <AdminWorkbench
      brand={brand}
      actor={session.actor}
      etimsEnvironment={etims.environment}
      etimsChannel={etims.channel}
    />
  );
}
