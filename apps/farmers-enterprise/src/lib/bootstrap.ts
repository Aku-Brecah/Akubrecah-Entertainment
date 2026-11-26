import { farmersDb } from './db';
import { getEnterpriseClientBranding } from './client-branding';
import { hashEnterprisePassword } from './auth';

export interface EnterpriseBootstrapContext {
  clientId: string;
  projectId: string;
  clientCode: string;
  projectCode: string;
}

/**
 * Ensures the isolated single-client EnterpriseClient, default FarmerProject,
 * BuyerInitiatedInvoiceConfig, and any env-configured bootstrap admin accounts exist.
 * Strictly idempotent — safe to call on startup, health check, or first login.
 */
export async function ensureEnterpriseBootstrap(): Promise<EnterpriseBootstrapContext> {
  const brand = getEnterpriseClientBranding();

  const client = await farmersDb.enterpriseClient.upsert({
    where: { clientCode: brand.clientCode },
    update: {},
    create: {
      clientCode: brand.clientCode,
      organizationName: brand.organizationName,
      buyerKraPin: process.env.ETIMS_BUYER_TIN?.trim().toUpperCase() || null,
      buyerBranchId: process.env.ETIMS_BUYER_BHF_ID?.trim() || '00',
      logoUrl: brand.logoUrl,
      primaryColor: brand.primaryColor,
      accentColor: brand.accentColor,
      supportEmail: brand.supportEmail,
      supportPhone: brand.supportPhone,
      emailSenderName: brand.emailSenderName,
      customHostname: brand.customHostname,
      projectCode: brand.projectCode,
      dataControllerName: brand.dataControllerName,
      dataProcessorName: brand.dataProcessorName,
      farmerOnboardingTarget: 10000,
    },
  });

  const project = await farmersDb.farmerProject.upsert({
    where: { projectCode: brand.projectCode },
    update: {},
    create: {
      clientId: client.id,
      projectCode: brand.projectCode,
      name: `${brand.organizationName} — 10,000+ Farmer Onboarding & eTIMS`,
      description:
        'Isolated private enterprise farmer KRA PIN onboarding, dual-purpose KDPA consent, and eTIMS Reverse Invoicing project.',
      targetFarmers: 10000,
      status: 'ACTIVE',
    },
  });

  await farmersDb.buyerInitiatedInvoiceConfig.upsert({
    where: { clientId: client.id },
    update: {},
    create: {
      clientId: client.id,
      enabled: false,
      requiresPerTxApproval: true,
      kraSpecificationRef: 'KRA-BII-SPEC-PENDING',
      notes: 'Strictly separated from Reverse Invoicing workflow per compliance Section 8.10.',
    },
  });

  // Optional bootstrap Client Organization Admin from env (never hardcoded)
  const bootstrapEmail = (process.env.FARMERS_BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const bootstrapHash = (process.env.FARMERS_BOOTSTRAP_ADMIN_PASSWORD_HASH || '').trim();
  const bootstrapPlain = (process.env.FARMERS_BOOTSTRAP_ADMIN_PASSWORD || '').trim();

  if (bootstrapEmail && (bootstrapHash || bootstrapPlain.length >= 10)) {
    const existing = await farmersDb.enterpriseUser.findUnique({
      where: { email: bootstrapEmail },
    });
    if (!existing) {
      await farmersDb.enterpriseUser.create({
        data: {
          clientId: client.id,
          email: bootstrapEmail,
          fullName: 'Client Organization Administrator',
          passwordHash: bootstrapHash || hashEnterprisePassword(bootstrapPlain),
          role: 'CLIENT_ORG_ADMIN',
          adminScope: 'CLIENT_ORG_ADMIN',
          isActive: true,
        },
      });
    }
  }

  // Optional bootstrap Akubrecah Project Admin from env (Scope B)
  const akubrecahEmail = (process.env.FARMERS_BOOTSTRAP_AKUBRECAH_EMAIL || '').trim().toLowerCase();
  const akubrecahHash = (process.env.FARMERS_BOOTSTRAP_AKUBRECAH_PASSWORD_HASH || '').trim();
  const akubrecahPlain = (process.env.FARMERS_BOOTSTRAP_AKUBRECAH_PASSWORD || '').trim();

  if (akubrecahEmail && (akubrecahHash || akubrecahPlain.length >= 10)) {
    const existing = await farmersDb.enterpriseUser.findUnique({
      where: { email: akubrecahEmail },
    });
    if (!existing) {
      await farmersDb.enterpriseUser.create({
        data: {
          clientId: client.id,
          email: akubrecahEmail,
          fullName: 'Akubrecah Enterprise Project Administrator',
          passwordHash: akubrecahHash || hashEnterprisePassword(akubrecahPlain),
          role: 'AKUBRECAH_PROJECT_ADMIN',
          adminScope: 'AKUBRECAH_PROJECT_ADMIN',
          isActive: true,
        },
      });
    }
  }

  return {
    clientId: client.id,
    projectId: project.id,
    clientCode: client.clientCode,
    projectCode: project.projectCode,
  };
}
