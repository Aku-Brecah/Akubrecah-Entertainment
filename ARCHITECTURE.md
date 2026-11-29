# Architecture — Akubrecah Main Website & Business Admin (`Akubrecah-Entertainment`)

## 1. Three-Repository Ecosystem Topology
1. **`Akubrecah-Entertainment` (this repo, port `3005`/`3000`)**
   - `https://akubrecah.com`: Public corporate website, portfolio, articles, services, solutions, estimator, and agency inquiries.
   - `https://admin.akubrecah.com`: Independent Business CRM, Website CMS, Staff Accounts, and Connected Ecosystem Health console (`BusinessStaffUser` + `BusinessSession` auth, zero Clerk dependency).
2. **`akubrecah-kra-portal` (standalone repo, port `3008`)**
   - `https://kra.akubrecah.com`: Strict login-required KRA PIN certificate retrieval portal, M-Pesa STK checkout, and Cyber Cafe passes.
   - `https://kra-admin.akubrecah.com`: Standalone KRA administration console and Partner API control plane.
3. **`akubrecah-farmers-enterprise` (standalone repo, port `3010`)**
   - `https://farmers.akubrecah.com` & `https://farmers-admin.akubrecah.com`: Standalone 10,000-farmer & eTIMS enterprise platform linked via `kra.akubrecah.com/api/enterprise/v1/*`.

## 2. Inter-Service API Communication
- Main Business Admin connects to `kra.akubrecah.com/api/enterprise/v1/ecosystem-summary` via HMAC-SHA256 signed requests (`lib/kra-ecosystem-client.ts`) to surface non-PII operational metrics and health status without sharing a monolith codebase or database credentials.
