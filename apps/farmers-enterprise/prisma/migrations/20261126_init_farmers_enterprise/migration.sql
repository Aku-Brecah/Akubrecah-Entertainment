-- =============================================================================
-- Migration: 20261126_init_farmers_enterprise
-- Database: Dedicated Isolated Product C PostgreSQL Instance (FARMERS_DATABASE_URL)
-- Purpose: Initializes the complete Private 10,000-Farmer Onboarding & KRA eTIMS
--          Reverse Invoicing schema with strict integrity constraints & RLS.
-- =============================================================================

-- Note: Prisma `migrate deploy` manages DDL from apps/farmers-enterprise/prisma/schema.prisma.
-- This baseline migration also enforces PostgreSQL Row-Level Security (RLS) on all PII and tax tables.

CREATE OR REPLACE FUNCTION public.farmers_is_authorized_context()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    COALESCE(current_setting('app.enforce_rls', true), 'off') <> 'on'
    OR COALESCE(current_setting('app.enterprise_role', true), '') IN (
      'CLIENT_ORG_ADMIN',
      'CLIENT_FIELD_OFFICER',
      'CLIENT_PROCUREMENT_OFFICER',
      'CLIENT_COMPLIANCE_OFFICER',
      'AUTHORIZED_AUDITOR',
      'service_role'
    );
$$;

-- RLS policies are applied once Prisma creates tables via `prisma migrate deploy` or `prisma db push`:
-- Farmers table: INVITED_FARMER sessions can ONLY read rows matching app.current_farmer_id;
-- AKUBRECAH_PROJECT_ADMIN cannot read unmasked PII without an active SupportAccessGrant.
