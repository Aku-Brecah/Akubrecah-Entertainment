import { getEnterpriseClientBranding } from '../../lib/client-branding';
import { getEtimsConfigFromEnv } from '../../lib/etims-reverse-invoicing';

/**
 * Product C — Dual-Scope Private Enterprise Administration Dashboard
 * Domain: farmers-admin.akubrecah.com
 *
 * Enforces two strictly separated administrative scopes (Section 5.4):
 *  - Scope A: Client Organization Administrator (users, farmers, batches, consents, suppliers, purchases, invoices, reports)
 *  - Scope B: Akubrecah Enterprise Project Administrator (environments, integrations, queues, system health — NO unrestricted farmer PII; requires time-boxed SupportAccessGrant)
 */
export default function EnterpriseDualScopeAdminPage() {
  const brand = getEnterpriseClientBranding();
  const etims = getEtimsConfigFromEnv();

  return (
    <main style={{ maxWidth: 1280, margin: '0 auto', padding: '24px 20px 64px' }}>
      <header
        style={{
          background: '#0F172A',
          color: '#F8FAFC',
          borderRadius: 12,
          padding: 24,
          marginBottom: 24,
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 700, color: '#F87171', marginBottom: 6 }}>
          PRODUCT C ADMINISTRATION · farmers-admin.akubrecah.com
        </div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>
          Dual-Scope Enterprise Platform Administration — {brand.organizationName}
        </h1>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: '#CBD5E1' }}>
          Data Controller: {brand.dataControllerName} · Data Processor: {brand.dataProcessorName} · Isolated DB &amp; Encryption Keys
        </p>
      </header>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
          gap: 20,
        }}
      >
        {/* SCOPE A: CLIENT ORGANIZATION ADMINISTRATOR */}
        <section
          style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderTop: `4px solid ${brand.primaryColor}`,
            borderRadius: 12,
            padding: 24,
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 700, color: brand.primaryColor }}>
            SCOPE A · CLIENT ORGANIZATION ADMINISTRATOR
          </span>
          <h2 style={{ margin: '8px 0 12px', fontSize: 19 }}>
            Client Data Controller Governance
          </h2>
          <ul style={{ fontSize: 13, color: '#334155', lineHeight: 1.8, paddingLeft: 18 }}>
            <li>Provision &amp; invite client users (Field, Procurement, Finance, Compliance, Auditors)</li>
            <li>Create 10,000+ farmer import batches, review validation error CSV exports</li>
            <li>Manage dual-purpose KDPA consent campaigns (PIN Assistance vs. Reverse Invoicing)</li>
            <li>Approve supplier agreements &amp; review KRA PIN confirmation evidence</li>
            <li>Oversee agricultural purchase records, reverse invoices, credit notes &amp; financial reports</li>
            <li>Approve or revoke time-boxed Akubrecah Support Access Grants for PII diagnostics</li>
          </ul>
        </section>

        {/* SCOPE B: AKUBRECAH ENTERPRISE PROJECT ADMINISTRATOR */}
        <section
          style={{
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderTop: `4px solid ${brand.accentColor}`,
            borderRadius: 12,
            padding: 24,
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 700, color: brand.accentColor }}>
            SCOPE B · AKUBRECAH ENTERPRISE PROJECT ADMINISTRATOR
          </span>
          <h2 style={{ margin: '8px 0 12px', fontSize: 19 }}>
            Platform Operations &amp; Integration Engineering
          </h2>
          <div
            style={{
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              borderRadius: 8,
              padding: 12,
              fontSize: 12,
              color: '#991B1B',
              marginBottom: 14,
            }}
          >
            <strong>PII Access Guardrail:</strong> Akubrecah technical administrators do NOT receive unrestricted access to farmer National IDs or KRA PINs. Unmasked PII requires an active, client-approved, expiring <code>SupportAccessGrant</code>.
          </div>
          <ul style={{ fontSize: 13, color: '#334155', lineHeight: 1.8, paddingLeft: 18 }}>
            <li>Configure client branding, custom domain ({brand.customHostname || 'farmers.akubrecah.com'}), and SMTP/SMS senders</li>
            <li>Manage approved KRA eTIMS integration ({etims.channel} / {etims.environment.toUpperCase()}) &amp; sandbox testing</li>
            <li>Monitor Redis chunked import queues, eTIMS retry jobs, and system health metrics</li>
            <li>Manage enterprise contract milestones, SLA support tickets, and security incident logs</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
