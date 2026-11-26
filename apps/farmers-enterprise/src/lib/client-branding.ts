/**
 * Product C — White-Label Enterprise Client Branding & Commercial Configuration
 * Supports client-specific hostname (e.g. portal.clientdomain.co.ke) without changing
 * underlying business logic, while retaining Akubrecah builder/operator attribution.
 */

export interface EnterpriseClientBranding {
  clientCode: string;
  organizationName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  supportEmail: string;
  supportPhone: string;
  emailSenderName: string;
  projectCode: string;
  customHostname: string | null;
  dataControllerName: string;
  dataProcessorName: string;
  operatorAttribution: string;
  billingModel: 'ENTERPRISE_CONTRACT_BUYER_BORNE';
  publicKraFeeInherited: false;
}

export function getEnterpriseClientBranding(): EnterpriseClientBranding {
  const organizationName =
    process.env.FARMERS_CLIENT_NAME?.trim() || 'Enterprise Agribusiness Client';
  return {
    clientCode: process.env.FARMERS_CLIENT_CODE?.trim() || 'ENT-CLIENT-001',
    organizationName,
    logoUrl: process.env.FARMERS_CLIENT_LOGO_URL?.trim() || null,
    primaryColor: process.env.FARMERS_CLIENT_PRIMARY_COLOR?.trim() || '#14532D',
    accentColor: process.env.FARMERS_CLIENT_ACCENT_COLOR?.trim() || '#BA1A1A',
    supportEmail:
      process.env.FARMERS_CLIENT_SUPPORT_EMAIL?.trim() ||
      'support@farmers.akubrecah.com',
    supportPhone:
      process.env.FARMERS_CLIENT_SUPPORT_PHONE?.trim() || '+254 700 000 000',
    emailSenderName:
      process.env.SMTP_FROM?.trim() ||
      `${organizationName} Farmer Portal <noreply@farmers.akubrecah.com>`,
    projectCode:
      process.env.FARMERS_PROJECT_CODE?.trim() || 'AKU-ENT-10K-FARMERS',
    customHostname: process.env.FARMERS_CLIENT_DOMAIN?.trim() || null,
    dataControllerName: organizationName,
    dataProcessorName: 'Akubrecah Technologies Limited',
    operatorAttribution: 'Built and Operated by Akubrecah Technologies',
    billingModel: 'ENTERPRISE_CONTRACT_BUYER_BORNE',
    publicKraFeeInherited: false,
  };
}
