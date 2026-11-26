import type { Metadata } from 'next';
import './globals.css';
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
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        className="min-h-screen bg-slate-50 text-slate-900 antialiased"
        style={
          {
            '--brand-primary': brand.primaryColor,
            '--brand-accent': brand.accentColor,
          } as React.CSSProperties
        }
      >
        {children}
      </body>
    </html>
  );
}
