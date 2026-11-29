# Akubrecah 3-Product Multi-Portal & Enterprise eTIMS Plan

## Overview
Restructure and complete the Akubrecah ecosystem into three strictly isolated products across seven domains without losing existing customer data or breaking live KRA/M-Pesa/WhatsApp integrations:
- **Product A (`akubrecah.com`, `www.akubrecah.com`, `admin.akubrecah.com`)**: Main company website + dedicated Business Admin, CRM, Orders, Quotations, Invoices, and Service Catalogue.
- **Product B (`kra.akubrecah.com`, `kra-admin.akubrecah.com`)**: Public KRA PIN Certificate Portal (configurable KES 20 M-Pesa fee + receipts) + independent KRA Admin with TOTP step-up verification for KES 0 admin downloads.
- **Product C (`farmers.akubrecah.com`, `farmers-admin.akubrecah.com`)**: Dedicated private single-client enterprise platform for 10,000+ farmer PIN onboarding, dual-purpose KDPA consent, supplier/purchase management, and KRA eTIMS Reverse Invoicing (OSCU/VSCU adapter).

## Project Type
**WEB + BACKEND + DATABASE + DEVOPS** (Next.js 16, TypeScript, PostgreSQL/Prisma, Redis, Docker/Caddy)

## Success Criteria
- All 7 hostnames route to isolated auth, session, RBAC, and admin surfaces with zero cross-product data leakage.
- Existing `kra_pin_cache`, `MpesaTransaction`, `CertificateDownload`, `CyberCafe`, `Project`, `Article`, and `Inquiry` records remain intact.
- Product B enforces server-verified KES 20 M-Pesa downloads for public users and TOTP-verified, rate-limited, audit-logged downloads for KRA admins.
- Product C uses an isolated database/schema, blocks all public registration/indexing, processes 10,000+ farmer imports asynchronously with deduplication and error exports, enforces dual-purpose consent, and executes the 14-step eTIMS Reverse Invoicing + Credit Note workflow against official sandbox contracts.

## Tech Stack
- **Framework**: Next.js 16.4+ (App Router, `proxy.ts`), React 19, TypeScript 5 (`strict`)
- **Database**: PostgreSQL + Prisma 6 (Core DB for Products A/B with schema/RLS isolation; dedicated `FARMERS_DATABASE_URL` + Prisma schema for Product C)
- **Queues & Rate Limiting**: Redis (`ioredis`) + chunked background job processor
- **Auth**: Clerk (public `kra.akubrecah.com` customers preserved) + independent Argon2id/scrypt + RFC 6238 TOTP MFA + HttpOnly signed session cookies for `admin.akubrecah.com`, `kra-admin.akubrecah.com`, `farmers.akubrecah.com`, and `farmers-admin.akubrecah.com`
- **Notifications & Docs**: Nodemailer (strict TLS SMTP per product), Evolution WhatsApp API, pluggable SMS adapter, `pdf-lib`

## File Structure (Target)
```text
├── app/                          # Products A & B routes (host-isolated via proxy.ts)
│   ├── (business)/               # akubrecah.com public pages
│   ├── admin/                    # admin.akubrecah.com (Product A CRM/Business Admin)
│   ├── kra-admin/                # kra-admin.akubrecah.com (Product B KRA Admin)
│   └── retrieval-portal/         # kra.akubrecah.com (Product B Customer Portal)
├── (Standalone Repo: Aku-Brecah/akubrecah-farmers-enterprise) # Product C deployment (farmers & farmers-admin)
│   ├── prisma/schema.prisma      # Isolated enterprise & eTIMS database schema
│   ├── src/app/                  # Client operational portal + dual-scope enterprise admin + KRA Portal webhook/status
│   └── src/lib/                  # Bulk import engine, consent, OSCU/VSCU adapter, RBAC, kra-portal-client
├── deploy/                       # 7-domain Caddyfile + Core Docker Compose (joins akubrecah_net with standalone Product C)
└── prisma/                       # Non-destructive migrations for Products A & B (incl. KraEnterprisePartner)
```

## Task Breakdown
- [x] **Task 0 (Phase 0)**: Audit existing repo, DB, auth, routing, KRA, M-Pesa, and SMTP (`orchestrator` + `project-planner`) → Verify: Audit & blueprint published.
- [x] **Task 1 (Phase 1)**: Implement exact 7-domain routing, isolated auth/session middleware, and standalone Product C app/DB scaffold (`devops-engineer` + `security-auditor`, `@architecture`) → Verify: Host-routing & auth-isolation unit tests pass.
- [x] **Task 2 (Phase 2)**: Complete Product A service verticals and dedicated Business Admin CRM/Orders/Quotations/Invoices (`frontend-specialist` + `backend-specialist`, `@frontend-design`) → Verify: `tsc`, lint, and CRM API/UI tests pass.
- [x] **Task 3 (Phase 3)**: Upgrade Product B KES 20 configurable pricing, customer receipts, and `kra-admin.akubrecah.com` with TOTP admin download gate (`backend-specialist` + `security-auditor`, `@application-security-hardening`) → Verify: Payment floor, idempotency, and TOTP lockout tests pass.
- [x] **Task 4 (Phase 4)**: Build Product C private auth, white-label client config, dual-scope `farmers-admin`, and time-boxed support access (`security-auditor` + `database-architect`) → Verify: Unauthorized/cross-role rejection tests pass.
- [x] **Task 5 (Phase 5)**: Build 10,000-farmer chunked CSV/XLSX import, 20-state PIN onboarding workflow, assisted/API verification, document vault, and dual-purpose KDPA consent (`backend-specialist` + `frontend-specialist`) → Verify: 10,000-row import & dedup benchmark test passes.
- [x] **Task 6 (Phase 6)**: Build Purchase Management, Secondary Devices, 14-step eTIMS Reverse Invoicing + Credit Notes, Buyer-Initiated boundary, OSCU/VSCU sandbox adapter, and CSV/XLSX reports (`backend-specialist` + `database-architect`) → Verify: Lifecycle, consent-gate, and sandbox adapter contract tests pass.
- [x] **Task 7 (Phase 7)**: Implement independent strict-TLS SMTP, SMS/WhatsApp notification queues, health checks, and authorized test-email endpoints (`backend-specialist`) → Verify: Notification retry & SMTP health tests pass.
- [x] **Task 8 (Phases 8–9)**: Execute KDPA compliance docs, OWASP/RLS security audit, 7-domain Caddy/Docker deployment config, `.env.example`, and full test suite (`security-auditor` + `test-engineer` + `devops-engineer`) → Verify: All Vitest suites, `tsc --noEmit`, `npm run lint`, and `npm run build` pass.

## ✅ PHASE X COMPLETE
- Lint (`npm run lint -- --quiet`): ✅ Pass (0 errors)
- TypeScript (`npm run typecheck`): ✅ Pass (0 errors)
- Unit & Integration Tests (`npm test`): ✅ Pass (20/20 test files)
- Production Build (`npm run build`): ✅ Pass (90/90 routes)
- Prisma Schema Validation (Core + Isolated Product C): ✅ Pass
- Date: 2026-11-26
