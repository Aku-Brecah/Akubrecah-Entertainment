import type { Metadata } from 'next';
import { getEnterpriseClientBranding } from '../lib/client-branding';

const brand = getEnterpriseClientBranding();

export const metadata: Metadata = {
  title: `${brand.organizationName} | Private Farmer Onboarding & eTIMS Platform`,
  description:
    'Private enterprise farmer KRA PIN onboarding and KRA eTIMS Reverse Invoicing platform built and operated by Akubrecah Technologies.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', background: '#F8FAFC', color: '#0F172A' }}>
        {children}
      </body>
    </html>
  );
}
