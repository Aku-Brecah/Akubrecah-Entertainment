-- =============================================================================
-- Migration: 20261126_multi_portal_isolation
-- Purpose: Add non-destructive Product A (Business CRM/Orders/Quotations/Invoices/Staff)
--          and Product B (Independent KraAdminUser, KraAdminSession, KraAdminDownloadAudit,
--          KraRequestLog) tables with PostgreSQL Row-Level Security (RLS).
--          Preserves 100% of existing tables and records.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "business_staff_users" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "fullName" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'Business Administrator',
  "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "totpSecretEncrypted" TEXT,
  "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMPTZ,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "lastLoginAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_staff_users_role_idx" ON "business_staff_users"("role");
CREATE INDEX IF NOT EXISTS "business_staff_users_isActive_idx" ON "business_staff_users"("isActive");

CREATE TABLE IF NOT EXISTS "business_sessions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "staffUserId" TEXT NOT NULL REFERENCES "business_staff_users"("id") ON DELETE CASCADE,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "mfaVerified" BOOLEAN NOT NULL DEFAULT false,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "revokedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_sessions_staffUserId_idx" ON "business_sessions"("staffUserId");
CREATE INDEX IF NOT EXISTS "business_sessions_expiresAt_idx" ON "business_sessions"("expiresAt");

CREATE TABLE IF NOT EXISTS "business_customers" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "customerCode" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "companyName" TEXT,
  "email" TEXT,
  "phone" TEXT,
  "kraPin" TEXT,
  "category" TEXT NOT NULL DEFAULT 'corporate',
  "address" TEXT,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "totalSpend" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_customers_email_idx" ON "business_customers"("email");
CREATE INDEX IF NOT EXISTS "business_customers_phone_idx" ON "business_customers"("phone");
CREATE INDEX IF NOT EXISTS "business_customers_status_idx" ON "business_customers"("status");

CREATE TABLE IF NOT EXISTS "business_leads" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "company" TEXT,
  "email" TEXT,
  "phone" TEXT,
  "serviceCategory" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'website',
  "stage" TEXT NOT NULL DEFAULT 'new',
  "estimatedValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'KES',
  "assignedStaffId" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_leads_stage_idx" ON "business_leads"("stage");
CREATE INDEX IF NOT EXISTS "business_leads_serviceCategory_idx" ON "business_leads"("serviceCategory");
CREATE INDEX IF NOT EXISTS "business_leads_createdAt_idx" ON "business_leads"("createdAt");

CREATE TABLE IF NOT EXISTS "business_orders" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderNumber" TEXT NOT NULL UNIQUE,
  "customerId" TEXT REFERENCES "business_customers"("id") ON DELETE SET NULL,
  "customerName" TEXT NOT NULL,
  "customerEmail" TEXT,
  "customerPhone" TEXT,
  "serviceCategory" TEXT NOT NULL,
  "items" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'KES',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "paymentStatus" TEXT NOT NULL DEFAULT 'unpaid',
  "assignedStaffId" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_orders_customerId_idx" ON "business_orders"("customerId");
CREATE INDEX IF NOT EXISTS "business_orders_status_idx" ON "business_orders"("status");
CREATE INDEX IF NOT EXISTS "business_orders_paymentStatus_idx" ON "business_orders"("paymentStatus");

CREATE TABLE IF NOT EXISTS "business_quotations" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "quoteNumber" TEXT NOT NULL UNIQUE,
  "customerId" TEXT REFERENCES "business_customers"("id") ON DELETE SET NULL,
  "customerName" TEXT NOT NULL,
  "customerEmail" TEXT,
  "customerPhone" TEXT,
  "serviceCategory" TEXT NOT NULL,
  "items" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'KES',
  "validUntil" TIMESTAMPTZ,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_quotations_customerId_idx" ON "business_quotations"("customerId");
CREATE INDEX IF NOT EXISTS "business_quotations_status_idx" ON "business_quotations"("status");

CREATE TABLE IF NOT EXISTS "business_invoices" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "invoiceNumber" TEXT NOT NULL UNIQUE,
  "orderId" TEXT,
  "customerId" TEXT REFERENCES "business_customers"("id") ON DELETE SET NULL,
  "customerName" TEXT NOT NULL,
  "customerEmail" TEXT,
  "customerPhone" TEXT,
  "items" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'KES',
  "status" TEXT NOT NULL DEFAULT 'unpaid',
  "dueDate" TIMESTAMPTZ,
  "paidAt" TIMESTAMPTZ,
  "paymentMethod" TEXT,
  "paymentReference" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_invoices_customerId_idx" ON "business_invoices"("customerId");
CREATE INDEX IF NOT EXISTS "business_invoices_status_idx" ON "business_invoices"("status");

CREATE TABLE IF NOT EXISTS "business_announcements" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "summary" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'company',
  "isPinned" BOOLEAN NOT NULL DEFAULT false,
  "isPublished" BOOLEAN NOT NULL DEFAULT true,
  "publishedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "business_announcements_published_pinned_idx" ON "business_announcements"("isPublished", "isPinned");

CREATE TABLE IF NOT EXISTS "enterprise_contract_summaries" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "contractCode" TEXT NOT NULL UNIQUE,
  "clientDisplayName" TEXT NOT NULL,
  "projectTitle" TEXT NOT NULL,
  "scopeSummary" TEXT NOT NULL,
  "farmerTargetCount" INTEGER NOT NULL DEFAULT 10000,
  "contractStatus" TEXT NOT NULL DEFAULT 'active',
  "milestoneSummary" JSONB NOT NULL DEFAULT '[]'::JSONB,
  "integrationFeeKes" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "recurringMaintenanceKes" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "billingStatus" TEXT NOT NULL DEFAULT 'current',
  "supportTier" TEXT NOT NULL DEFAULT 'Enterprise SLA',
  "dedicatedDomain" TEXT NOT NULL DEFAULT 'farmers.akubrecah.com',
  "startDate" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "renewalDate" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "kra_admin_users" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "fullName" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'KRA Operations Admin',
  "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "totpSecretEncrypted" TEXT,
  "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  "downloadCodeHash" TEXT,
  "downloadCodeRotatedAt" TIMESTAMPTZ,
  "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
  "failedDownloadAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMPTZ,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "lastLoginAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "kra_admin_users_role_idx" ON "kra_admin_users"("role");
CREATE INDEX IF NOT EXISTS "kra_admin_users_isActive_idx" ON "kra_admin_users"("isActive");

CREATE TABLE IF NOT EXISTS "kra_admin_sessions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "kraAdminId" TEXT NOT NULL REFERENCES "kra_admin_users"("id") ON DELETE CASCADE,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "mfaVerifiedAt" TIMESTAMPTZ,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "revokedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "kra_admin_sessions_kraAdminId_idx" ON "kra_admin_sessions"("kraAdminId");
CREATE INDEX IF NOT EXISTS "kra_admin_sessions_expiresAt_idx" ON "kra_admin_sessions"("expiresAt");

CREATE TABLE IF NOT EXISTS "kra_admin_download_audits" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "kraAdminId" TEXT REFERENCES "kra_admin_users"("id") ON DELETE SET NULL,
  "adminEmail" TEXT NOT NULL,
  "targetPin" TEXT NOT NULL,
  "verificationMethod" TEXT NOT NULL,
  "authorizationTokenHash" TEXT UNIQUE,
  "tokenExpiresAt" TIMESTAMPTZ,
  "consumedAt" TIMESTAMPTZ,
  "ipAddress" TEXT NOT NULL,
  "userAgent" TEXT,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "kra_admin_download_audits_kraAdminId_idx" ON "kra_admin_download_audits"("kraAdminId");
CREATE INDEX IF NOT EXISTS "kra_admin_download_audits_targetPin_idx" ON "kra_admin_download_audits"("targetPin");
CREATE INDEX IF NOT EXISTS "kra_admin_download_audits_status_idx" ON "kra_admin_download_audits"("status");
CREATE INDEX IF NOT EXISTS "kra_admin_download_audits_createdAt_idx" ON "kra_admin_download_audits"("createdAt");

CREATE TABLE IF NOT EXISTS "kra_request_logs" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "lookupType" TEXT NOT NULL,
  "maskedIdentifier" TEXT NOT NULL,
  "resolvedPin" TEXT,
  "taxpayerName" TEXT,
  "status" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'web',
  "ipAddress" TEXT,
  "customerId" TEXT,
  "amountRequiredKes" DOUBLE PRECISION NOT NULL DEFAULT 20,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "kra_request_logs_lookupType_status_idx" ON "kra_request_logs"("lookupType", "status");
CREATE INDEX IF NOT EXISTS "kra_request_logs_resolvedPin_idx" ON "kra_request_logs"("resolvedPin");
CREATE INDEX IF NOT EXISTS "kra_request_logs_createdAt_idx" ON "kra_request_logs"("createdAt");

-- Enable RLS across all newly created administrative and commercial tables
ALTER TABLE IF EXISTS "business_staff_users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "business_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "business_customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "business_leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "business_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "business_quotations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "business_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "business_announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "enterprise_contract_summaries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "kra_admin_users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "kra_admin_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "kra_admin_download_audits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "kra_request_logs" ENABLE ROW LEVEL SECURITY;
