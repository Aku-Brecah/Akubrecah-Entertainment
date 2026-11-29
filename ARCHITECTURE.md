# Architecture — Akubrecah Core Platform (Products A & B)

## Two-Repository Ecosystem Architecture
The Akubrecah ecosystem is split into two independent repositories that communicate exclusively over an authenticated HTTPS M2M API and share a reverse-proxy Docker bridge network (`akubrecah_net`):

1. **Core Repository (`Aku-Brecah/Akubrecah-Entertainment`)**:
   - **Product A (`akubrecah.com`, `admin.akubrecah.com`)**: Company platform, service catalogue, CRM, orders, quotations, and invoices.
   - **Product B (`kra.akubrecah.com`, `kra-admin.akubrecah.com`)**: Public KRA PIN Certificate Portal + Independent KRA Administration + **Hosted Enterprise Partner API** (`/api/enterprise/v1/*`).
2. **Standalone Enterprise Repository (`Aku-Brecah/akubrecah-farmers-enterprise`)**:
   - **Product C (`farmers.akubrecah.com`, `farmers-admin.akubrecah.com`)**: Isolated 10,000+ Farmer PIN Onboarding, KDPA Consent, Agricultural Purchasing, and KRA eTIMS Reverse Invoicing platform with its own PostgreSQL database and Docker Compose stack.

## Stack & Pinned Versions
- **Next.js**: `16.4.6` (App Router, `proxy.ts` convention)
- **React**: `19.0.0`
- **TypeScript**: `5.x` (`strict: true`, `noUncheckedIndexedAccess: true`)
- **Database**: PostgreSQL + Prisma `6.1.0` (`prisma/schema.prisma`)
- **Auth**: Clerk (`@clerk/nextjs` `^7.2.8`) for public KRA portal customers; independent scrypt + RFC 6238 TOTP MFA + scoped HttpOnly cookies for `admin.akubrecah.com` and `kra-admin.akubrecah.com`.
- **Rate Limiting & Replay Locks**: Redis (`ioredis` `5.10.0`) with bounded in-memory fallback.

## Hosted Enterprise Partner API (`/api/enterprise/v1/*`)
- **Control Plane**: `kra-admin.akubrecah.com` (**Enterprise API Links** tab -> `/api/kra-admin/enterprise-partners`) allows a KRA Super Administrator (with TOTP step-up verification) to provision partners (`FARMERS_ENTERPRISE`), issue one-time `apiKeyId` + `hmacSecret`, toggle `ACTIVE` / `SUSPENDED` status, rotate credentials, and inspect masked audit logs.
- **Endpoints**:
  - `GET | POST /api/enterprise/v1/status` — Signed status/scope/lease handshake.
  - `POST /api/enterprise/v1/kra/verify-pin` — Verifies KRA PIN or resolves National ID via `lib/kra-api.ts` + `kra_pin_cache` when partner is `ACTIVE`.
  - `POST /api/enterprise/v1/kra/certificate-status` — Checks compliance & obligation summary for a PIN when partner is `ACTIVE`.
- **Security**:
  - `X-Akubrecah-Key-Id`, `X-Akubrecah-Timestamp` (±300s skew check), `X-Akubrecah-Nonce` (single-use replay lock), and `X-Akubrecah-Signature` (`HMAC-SHA256`).
  - Zero plaintext farmer PII persisted in Core DB (`KraEnterpriseApiAudit` records masked identifiers only).
  - Signed webhook notifications (`POST` with `X-Akubrecah-Webhook-Timestamp` and `X-Akubrecah-Webhook-Signature`) guarded by SSRF validation.
