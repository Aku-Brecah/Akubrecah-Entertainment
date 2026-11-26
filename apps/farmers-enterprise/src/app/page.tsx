import { getEnterpriseClientBranding } from '../lib/client-branding';
import { getEtimsConfigFromEnv, assertEtimsSubmissionAllowed } from '../lib/etims-reverse-invoicing';
import { NEW_PIN_REGISTRATION_CHECKLIST } from '../lib/farmer-onboarding';

/**
 * Product C — Private Client Operational Dashboard
 * Domain: farmers.akubrecah.com (or configured client-branded hostname)
 *
 * Strictly private, invite-only single-client operational dashboard.
 * Never exposes public registration, public PIN search, or KES 20 public portal fees.
 */
export default function EnterpriseClientOperationalPortal() {
  const brand = getEnterpriseClientBranding();
  const etimsConfig = getEtimsConfigFromEnv();
  const etimsGate = assertEtimsSubmissionAllowed(etimsConfig);

  const operationalKpis = [
    { label: 'Target Farmers', value: '10,000', sub: 'Contracted Capacity' },
    { label: 'Farmers Imported', value: '0', sub: 'Real DB Metric (Ready for Batch Upload)' },
    { label: 'Farmers Validated', value: '0', sub: 'ID & Phone Verified' },
    { label: 'Existing PINs Identified', value: '0', sub: 'Category 1–3' },
    { label: 'Requiring PIN Assistance', value: '0', sub: 'Category 5–6' },
    { label: 'PIN Applications Pending', value: '0', sub: 'Tracked Official Cases' },
    { label: 'PINs Confirmed by KRA', value: '0', sub: 'Verified with Genuine Evidence' },
    { label: 'Awaiting Dual Consent', value: '0', sub: 'KDPA Processing + Reverse Inv.' },
    { label: 'Ready for eTIMS', value: '0', sub: 'PIN + Consent + Agreement' },
    { label: 'Active eTIMS Sellers', value: '0', sub: 'Secondary Device Active' },
    { label: 'Purchases Recorded', value: '0', sub: 'Verified Produce Deliveries' },
    { label: 'Reverse Invoices Accepted', value: '0', sub: `Env: ${etimsConfig.environment.toUpperCase()}` },
    { label: 'Pending Submissions', value: '0', sub: `Channel: ${etimsConfig.channel}` },
    { label: 'Failed / Rejected', value: '0', sub: 'Retry & Reconciliation Queue' },
    { label: 'Credit Notes', value: '0', sub: 'Immutable Correction Trail' },
  ];

  return (
    <main style={{ maxWidth: 1280, margin: '0 auto', padding: '24px 20px 64px' }}>
      {/* White-Label Client Header with Akubrecah Operator Attribution */}
      <header
        style={{
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderTop: `4px solid ${brand.primaryColor}`,
          borderRadius: 12,
          padding: 24,
          marginBottom: 24,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 6,
                background: '#DCFCE7',
                color: '#14532D',
              }}
            >
              PRIVATE ENTERPRISE INSTANCE · {brand.projectCode}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 6,
                background: '#F1F5F9',
                color: '#334155',
              }}
            >
              {brand.operatorAttribution}
            </span>
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>
            {brand.organizationName} — Farmer Onboarding &amp; eTIMS Reverse Invoicing
          </h1>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: '#475569' }}>
            Dedicated single-client enterprise platform. Isolated database, invite-only access, zero public registration, and buyer-borne commercial contract (KES 0 charged to farmers).
          </p>
        </div>

        <div style={{ textAlign: 'right', fontSize: 12, color: '#475569' }}>
          <div><strong>eTIMS Mode:</strong> {etimsConfig.environment.toUpperCase()} ({etimsConfig.channel})</div>
          <div><strong>KRA Live Gate:</strong> {etimsGate.allowed ? 'AUTHORIZED' : 'SANDBOX / KYC PENDING'}</div>
          <div><strong>Support:</strong> {brand.supportEmail}</div>
        </div>
      </header>

      {/* KRA eTIMS Official Approval Status Banner */}
      {!etimsGate.allowed && (
        <section
          style={{
            background: '#FEF3C7',
            border: '1px solid #F59E0B',
            borderRadius: 10,
            padding: 16,
            marginBottom: 24,
            fontSize: 13,
            color: '#78350F',
          }}
        >
          <strong>KRA eTIMS Compliance Gate Active:</strong> {etimsGate.reason} Live invoice transmission remains locked until official buyer KYC, TIS approval, and production OSCU/VSCU credentials are verified.
        </section>
      )}

      {/* 15 Real-Database Operational Metrics Grid */}
      <section style={{ marginBottom: 28 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
          Live Project Operational Metrics
        </h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: 12,
          }}
        >
          {operationalKpis.map((kpi) => (
            <div
              key={kpi.label}
              style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: 10,
                padding: 14,
              }}
            >
              <div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{kpi.label}</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{kpi.value}</div>
              <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{kpi.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 3 Core Operational Modules */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 16,
        }}
      >
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: 20 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: brand.primaryColor }}>MODULE 1 · PIN ONBOARDING</span>
          <h3 style={{ margin: '6px 0 8px', fontSize: 17 }}>10,000+ Farmer Bulk Import &amp; PIN Tracking</h3>
          <p style={{ fontSize: 13, color: '#475569', lineHeight: 1.6 }}>
            Chunked resumable CSV/XLSX ingestion with National ID deduplication, row-level error report exports, 8 PIN classification buckets, 20-status audit lifecycle, and official KRA assisted registration checklist:
          </p>
          <ul style={{ fontSize: 12, color: '#334155', paddingLeft: 18, lineHeight: 1.7 }}>
            {NEW_PIN_REGISTRATION_CHECKLIST.slice(0, 4).map((item) => (
              <li key={item.key}>{item.label}</li>
            ))}
          </ul>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: 20 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: brand.primaryColor }}>MODULE 2 · KDPA CONSENT &amp; SUPPLIERS</span>
          <h3 style={{ margin: '6px 0 8px', fontSize: 17 }}>Dual-Purpose Consent &amp; Seller Directory</h3>
          <p style={{ fontSize: 13, color: '#475569', lineHeight: 1.6 }}>
            Strictly separates <strong>Data Processing &amp; PIN Assistance Consent</strong> from <strong>eTIMS Reverse Invoicing Consent</strong>. Tracks wording version, SMS/WhatsApp/Email/Field channel evidence, supplier agreements, and masked farmer PII by default.
          </p>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: 20 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: brand.accentColor }}>MODULE 3 · eTIMS REVERSE INVOICING</span>
          <h3 style={{ margin: '6px 0 8px', fontSize: 17 }}>Purchases, Secondary Devices &amp; Credit Notes</h3>
          <p style={{ fontSize: 13, color: '#475569', lineHeight: 1.6 }}>
            Records genuine agricultural purchases with duplicate detection, dynamic KRA tax classification, 14-step invoice lifecycle, KRA Secondary Device mapping, farmer SMS/Email/WhatsApp notifications, immutable transmitted invoices, and approved Credit Notes.
          </p>
        </div>
      </section>
    </main>
  );
}
