# Akubrecah 3-Product Multi-Portal Ecosystem — Deployment, KDPA Compliance & KRA Handover Guide

## 1. Seven-Domain Architecture & DNS Configuration

Configure the following `A` / `AAAA` (or `CNAME`) DNS records pointing to your Caddy HTTPS reverse proxy:

| Product | Domain | Upstream Container / Port | Indexing | Auth Boundary |
|---|---|---|---|---|
| **Product A** | `akubrecah.com` | `akubrecah-app:3000` | Public SEO | Public website |
| **Product A** | `www.akubrecah.com` | Caddy 301 → `https://akubrecah.com` | Redirect | Canonical redirect |
| **Product A** | `admin.akubrecah.com` | `akubrecah-app:3000` | `noindex, nofollow` | `akubrecah_biz_admin_session` (7 Business Roles) |
| **Product B** | `kra.akubrecah.com` | `akubrecah-app:3000` | Public SEO | Clerk Customer Auth + Server-Verified M-Pesa (KES 20) |
| **Product B** | `kra-admin.akubrecah.com` | `akubrecah-app:3000` | `noindex, nofollow` | `akubrecah_kra_admin_session` + RFC 6238 TOTP Download Gate |
| **Product C** | `farmers.akubrecah.com` (+ custom client domain) | `farmers-enterprise:3010` | `noindex, nofollow, noarchive` | Invite-only `akubrecah_farmers_client_session` (Isolated DB) |
| **Product C** | `farmers-admin.akubrecah.com` | `farmers-enterprise:3010` | `noindex, nofollow, noarchive` | Dual-Scope `akubrecah_farmers_admin_session` (Client Org Admin vs. Akubrecah Project Admin) |

---

## 2. Database Isolation & Non-Destructive Migrations

1. **Core Database (`DATABASE_URL` — Products A & B)**:
   - Migration: `prisma/migrations/20261126_multi_portal_isolation/migration.sql`
   - Preserves 100% of existing tables (`kra_pin_cache`, `MpesaTransaction`, `CertificateDownload`, `CyberCafe`, `Project`, `Article`, `Inquiry`, `users`).
   - Run: `npx prisma migrate deploy`
2. **Isolated Enterprise Database (`FARMERS_DATABASE_URL` — Product C)**:
   - Schema: `apps/farmers-enterprise/prisma/schema.prisma`
   - Dedicated PostgreSQL container (`farmers_postgres`) or dedicated Neon project — **zero shared tables** with Products A or B.
   - Run: `npx prisma migrate deploy --schema=apps/farmers-enterprise/prisma/schema.prisma`

---

## 3. Kenya Data Protection Act (KDPA 2019) & ODPC Compliance Framework

- **Controller vs. Processor Roles**:
  - **Data Controller**: The commissioned agribusiness enterprise client (owns farmer relationships, produce purchase agreements, and lawful processing basis).
  - **Data Processor**: Akubrecah Technologies Limited (operates the isolated software infrastructure under a signed Data Processing Agreement / Data Sharing Agreement).
- **Data Minimization & Encryption**: National IDs and KRA PINs are encrypted at rest with `AES-256-GCM` (`FARMERS_ENCRYPTION_KEY`), indexed for deduplication via keyed HMAC-SHA256 (`nationalIdHash`, `kraPinHash`), and masked by default in UI/logs.
- **Dual-Purpose Consent**: `DATA_PROCESSING_AND_PIN_ASSISTANCE` and `ETIMS_REVERSE_INVOICING` are captured, versioned (`v2026.1-KDPA`), hashed, and withdrawable independently.
- **Time-Boxed Support Access**: Akubrecah technical staff (`AKUBRECAH_PROJECT_ADMIN`) have **zero default access** to unmasked farmer PII; access requires an explicit, expiring, audit-logged `SupportAccessGrant` approved by a `CLIENT_ORG_ADMIN`.
- **DSAR, Correction, Retention & Incident Response**: Audit trails (`EnterpriseAuditLog`, `FarmerOnboardingEvent`, `KraAdminDownloadAudit`) record all PII access, exports, consent withdrawals, and invoice transmissions.

---

## 4. Outstanding External Approvals & Production Credentials Required Before Live Cutover

No external credentials or KRA approvals have been fabricated. The following real-world items must be provisioned before switching Product C eTIMS or production mailers live:

1. **KRA eTIMS Reverse Invoicing Official Approval (Client / Buyer)**:
   - Complete KRA Reverse Invoicing KYC Questionnaire and obtain written KRA Buyer eligibility approval (`ETIMS_BUYER_KYC_APPROVED=true`).
   - Complete KRA Trader Invoicing System (TIS) certification (`ETIMS_TIS_APPROVED=true`).
   - Obtain production OSCU `ETIMS_CMC_KEY` & `ETIMS_DEVICE_SERIAL_NO` (or deploy official KRA VSCU jar/service) and configure `ETIMS_BUYER_TIN` in `apps/farmers-enterprise/.env`.
2. **Official KRA GavaConnect Bulk PIN Verification Approval (Optional)**:
   - If bulk automated PIN verification is desired beyond the assisted case-tracking workflow, obtain approved GavaConnect OAuth2 production credentials (`KRA_GAVACONNECT_CLIENT_ID`, `KRA_GAVACONNECT_CLIENT_SECRET`, `KRA_GAVACONNECT_APPROVED=true`).
3. **Production SMTP Credentials (Strict TLS Enforced)**:
   - Configure dedicated `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_REPLY_TO` per product environment, then run `GET /api/admin/smtp` and `POST /api/admin/smtp` in production to verify real mail delivery.
4. **Enterprise SMS & Private Object Storage Bucket**:
   - Configure Africa's Talking (`AFRICASTALKING_USERNAME`, `AFRICASTALKING_API_KEY`, `AFRICASTALKING_SENDER_ID`) or webhook SMS provider and private S3/R2 bucket credentials (`FARMERS_STORAGE_*`) in `apps/farmers-enterprise/.env`.
5. **DNS & Automated Backups**:
   - Create DNS `A` records for `kra-admin.akubrecah.com`, `farmers.akubrecah.com`, and `farmers-admin.akubrecah.com`, and schedule encrypted daily `pg_dump` backups for both the Core DB and `farmers_enterprise` DB.
