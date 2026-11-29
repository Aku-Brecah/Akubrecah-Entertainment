-- =============================================================================
-- Migration: 20261129_kra_enterprise_partner_api
-- Purpose: Add KRA Enterprise Partner control plane & masked M2M API audit tables
--          for linking standalone enterprise apps (e.g. Farmers Enterprise) to
--          kra.akubrecah.com and managing activation from kra-admin.akubrecah.com.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "kra_enterprise_partners" (
    "id" TEXT NOT NULL,
    "partnerCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "portalUrl" TEXT,
    "webhookUrl" TEXT,
    "apiKeyId" TEXT NOT NULL,
    "apiKeyHash" TEXT NOT NULL,
    "hmacSecretEncrypted" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUSPENDED',
    "scopes" TEXT[] DEFAULT ARRAY['kra:status:read', 'kra:pin:verify', 'kra:id:resolve', 'kra:certificate:status', 'kra:etims:sync']::TEXT[],
    "rateLimitPerMin" INTEGER NOT NULL DEFAULT 120,
    "leaseTtlSeconds" INTEGER NOT NULL DEFAULT 300,
    "lastHeartbeatAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "updatedByEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kra_enterprise_partners_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "kra_enterprise_api_audits" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "maskedTarget" TEXT,
    "statusCode" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "ipAddress" TEXT,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kra_enterprise_api_audits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "kra_enterprise_partners_partnerCode_key" ON "kra_enterprise_partners"("partnerCode");
CREATE UNIQUE INDEX IF NOT EXISTS "kra_enterprise_partners_apiKeyId_key" ON "kra_enterprise_partners"("apiKeyId");
CREATE INDEX IF NOT EXISTS "kra_enterprise_partners_status_idx" ON "kra_enterprise_partners"("status");

CREATE INDEX IF NOT EXISTS "kra_enterprise_api_audits_partnerId_createdAt_idx" ON "kra_enterprise_api_audits"("partnerId", "createdAt");
CREATE INDEX IF NOT EXISTS "kra_enterprise_api_audits_outcome_idx" ON "kra_enterprise_api_audits"("outcome");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'kra_enterprise_api_audits_partnerId_fkey'
    ) THEN
        ALTER TABLE "kra_enterprise_api_audits"
            ADD CONSTRAINT "kra_enterprise_api_audits_partnerId_fkey"
            FOREIGN KEY ("partnerId") REFERENCES "kra_enterprise_partners"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE IF EXISTS "kra_enterprise_partners" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "kra_enterprise_api_audits" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kra_enterprise_partners_service_only" ON "kra_enterprise_partners";
CREATE POLICY "kra_enterprise_partners_service_only" ON "kra_enterprise_partners"
  FOR ALL
  USING (
    COALESCE(current_setting('app.enforce_rls', true), 'off') <> 'on'
    OR COALESCE(current_setting('app.current_role', true), '') IN ('admin', 'super_admin', 'service_role')
  )
  WITH CHECK (
    COALESCE(current_setting('app.enforce_rls', true), 'off') <> 'on'
    OR COALESCE(current_setting('app.current_role', true), '') IN ('admin', 'super_admin', 'service_role')
  );

DROP POLICY IF EXISTS "kra_enterprise_api_audits_service_only" ON "kra_enterprise_api_audits";
CREATE POLICY "kra_enterprise_api_audits_service_only" ON "kra_enterprise_api_audits"
  FOR ALL
  USING (
    COALESCE(current_setting('app.enforce_rls', true), 'off') <> 'on'
    OR COALESCE(current_setting('app.current_role', true), '') IN ('admin', 'super_admin', 'service_role')
  )
  WITH CHECK (
    COALESCE(current_setting('app.enforce_rls', true), 'off') <> 'on'
    OR COALESCE(current_setting('app.current_role', true), '') IN ('admin', 'super_admin', 'service_role')
  );
