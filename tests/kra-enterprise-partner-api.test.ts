import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  computePartnerHmacSignature,
  generatePartnerCredentials,
  isAllowedPartnerWebhookUrl,
  resetEnterprisePartnerStateForTests,
  verifyEnterprisePartnerRequest,
  type EnterprisePartnerRecord,
} from '@/lib/kra-enterprise-partner';
import { decryptSensitiveValue } from '@/lib/security/independent-auth';
import { validateCsrfRequest } from '@/lib/security/csrf';

function buildSignedRequest(params: {
  url: string;
  method: string;
  apiKeyId: string;
  hmacSecret: string;
  body?: string;
  timestamp?: string;
  nonce?: string;
}) {
  const rawBody = params.body ?? '';
  const urlObj = new URL(params.url);
  const timestamp = params.timestamp ?? String(Math.floor(Date.now() / 1000));
  const nonce = params.nonce ?? `nonce_${Math.random().toString(16).slice(2, 14)}`;
  const sig = computePartnerHmacSignature({
    hmacSecret: params.hmacSecret,
    timestamp,
    nonce,
    method: params.method,
    pathname: urlObj.pathname,
    rawBody,
  });

  return new NextRequest(params.url, {
    method: params.method,
    headers: {
      'content-type': 'application/json',
      'x-akubrecah-key-id': params.apiKeyId,
      'x-akubrecah-timestamp': timestamp,
      'x-akubrecah-nonce': nonce,
      'x-akubrecah-signature': sig,
    },
    ...(params.method !== 'GET' ? { body: rawBody } : {}),
  });
}

describe('Product B — Enterprise Partner M2M API, HMAC Signing & Activation Gate', () => {
  beforeEach(() => {
    resetEnterprisePartnerStateForTests();
  });

  it('generates API key + AES-256-GCM encrypted HMAC secret and verifies valid signed requests', async () => {
    const creds = generatePartnerCredentials();
    expect(creds.apiKeyId).toMatch(/^akp_[0-9a-f]{24}$/);
    expect(decryptSensitiveValue(creds.hmacSecretEncrypted)).toBe(creds.hmacSecret);

    const activePartner: EnterprisePartnerRecord = {
      id: 'partner_1',
      partnerCode: 'FARMERS_ENTERPRISE',
      name: 'Akubrecah Farmers Enterprise',
      portalUrl: 'https://farmers.akubrecah.com',
      webhookUrl: 'https://farmers.akubrecah.com/api/integrations/kra-portal/webhook',
      apiKeyId: creds.apiKeyId,
      apiKeyHash: creds.apiKeyHash,
      hmacSecretEncrypted: creds.hmacSecretEncrypted,
      status: 'ACTIVE',
      scopes: ['kra:status:read', 'kra:pin:verify', 'kra:etims:sync'],
      rateLimitPerMin: 120,
      leaseTtlSeconds: 300,
    };

    const body = JSON.stringify({ pin: 'A012345678B' });
    const req = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/kra/verify-pin',
      method: 'POST',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
      body,
    });

    const verified = await verifyEnterprisePartnerRequest(req, body, {
      requiredScope: 'kra:pin:verify',
      testPartnerFixture: activePartner,
    });
    expect(verified.ok).toBe(true);
    expect(verified.statusCode).toBe(200);
    expect(verified.partner?.partnerCode).toBe('FARMERS_ENTERPRISE');
  });

  it('rejects tampered payloads, expired timestamps, and replayed nonces with 401', async () => {
    const creds = generatePartnerCredentials();
    const partner: EnterprisePartnerRecord = {
      id: 'partner_2',
      partnerCode: 'FARMERS_ENTERPRISE',
      name: 'Akubrecah Farmers Enterprise',
      portalUrl: 'https://farmers.akubrecah.com',
      webhookUrl: null,
      apiKeyId: creds.apiKeyId,
      apiKeyHash: creds.apiKeyHash,
      hmacSecretEncrypted: creds.hmacSecretEncrypted,
      status: 'ACTIVE',
      scopes: ['kra:status:read', 'kra:pin:verify'],
      rateLimitPerMin: 120,
      leaseTtlSeconds: 300,
    };

    // 1. Tampered body
    const originalBody = JSON.stringify({ pin: 'A012345678B' });
    const reqTampered = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/kra/verify-pin',
      method: 'POST',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
      body: originalBody,
    });
    const resTampered = await verifyEnterprisePartnerRequest(
      reqTampered,
      JSON.stringify({ pin: 'A999999999Z' }),
      { testPartnerFixture: partner }
    );
    expect(resTampered.ok).toBe(false);
    expect(resTampered.statusCode).toBe(401);
    expect(resTampered.errorCode).toBe('INVALID_SIGNATURE');

    // 2. Expired timestamp (>300s skew)
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const reqExpired = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/status',
      method: 'GET',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
      timestamp: staleTs,
    });
    const resExpired = await verifyEnterprisePartnerRequest(reqExpired, '', {
      testPartnerFixture: partner,
    });
    expect(resExpired.ok).toBe(false);
    expect(resExpired.statusCode).toBe(401);
    expect(resExpired.errorCode).toBe('INVALID_TIMESTAMP');

    // 3. Replayed nonce
    const fixedNonce = 'replay_nonce_123456';
    const req1 = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/status',
      method: 'GET',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
      nonce: fixedNonce,
    });
    const first = await verifyEnterprisePartnerRequest(req1, '', { testPartnerFixture: partner });
    expect(first.ok).toBe(true);

    const req2 = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/status',
      method: 'GET',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
      nonce: fixedNonce,
    });
    const replay = await verifyEnterprisePartnerRequest(req2, '', { testPartnerFixture: partner });
    expect(replay.ok).toBe(false);
    expect(replay.statusCode).toBe(401);
    expect(replay.errorCode).toBe('REPLAY_DETECTED');
  });

  it('blocks SUSPENDED partner on lookup endpoints with 403 PARTNER_DEACTIVATED while allowing status inspection', async () => {
    const creds = generatePartnerCredentials();
    const suspendedPartner: EnterprisePartnerRecord = {
      id: 'partner_3',
      partnerCode: 'FARMERS_ENTERPRISE',
      name: 'Akubrecah Farmers Enterprise',
      portalUrl: 'https://farmers.akubrecah.com',
      webhookUrl: null,
      apiKeyId: creds.apiKeyId,
      apiKeyHash: creds.apiKeyHash,
      hmacSecretEncrypted: creds.hmacSecretEncrypted,
      status: 'SUSPENDED',
      scopes: ['kra:status:read', 'kra:pin:verify'],
      rateLimitPerMin: 120,
      leaseTtlSeconds: 300,
    };

    const statusReq = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/status',
      method: 'GET',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
    });
    const statusRes = await verifyEnterprisePartnerRequest(statusReq, '', {
      requiredScope: 'kra:status:read',
      allowInactiveForStatusCheck: true,
      testPartnerFixture: suspendedPartner,
    });
    expect(statusRes.ok).toBe(true);
    expect(statusRes.partner?.status).toBe('SUSPENDED');

    const body = JSON.stringify({ pin: 'A012345678B' });
    const pinReq = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/kra/verify-pin',
      method: 'POST',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
      body,
    });
    const pinRes = await verifyEnterprisePartnerRequest(pinReq, body, {
      requiredScope: 'kra:pin:verify',
      testPartnerFixture: suspendedPartner,
    });
    expect(pinRes.ok).toBe(false);
    expect(pinRes.statusCode).toBe(403);
    expect(pinRes.errorCode).toBe('PARTNER_DEACTIVATED');
  });

  it('enforces per-partner rate limits, CSRF M2M exemptions, and webhook SSRF policy', async () => {
    const creds = generatePartnerCredentials();
    const limitedPartner: EnterprisePartnerRecord = {
      id: 'partner_4',
      partnerCode: 'FARMERS_ENTERPRISE',
      name: 'Akubrecah Farmers Enterprise',
      portalUrl: 'https://farmers.akubrecah.com',
      webhookUrl: null,
      apiKeyId: creds.apiKeyId,
      apiKeyHash: creds.apiKeyHash,
      hmacSecretEncrypted: creds.hmacSecretEncrypted,
      status: 'ACTIVE',
      scopes: ['kra:status:read'],
      rateLimitPerMin: 2,
      leaseTtlSeconds: 300,
    };

    for (let i = 0; i < 2; i++) {
      const req = buildSignedRequest({
        url: 'https://kra.akubrecah.com/api/enterprise/v1/status',
        method: 'GET',
        apiKeyId: creds.apiKeyId,
        hmacSecret: creds.hmacSecret,
      });
      const ok = await verifyEnterprisePartnerRequest(req, '', { testPartnerFixture: limitedPartner });
      expect(ok.ok).toBe(true);
    }

    const req3 = buildSignedRequest({
      url: 'https://kra.akubrecah.com/api/enterprise/v1/status',
      method: 'GET',
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
    });
    const limited = await verifyEnterprisePartnerRequest(req3, '', {
      testPartnerFixture: limitedPartner,
    });
    expect(limited.ok).toBe(false);
    expect(limited.statusCode).toBe(429);
    expect(limited.errorCode).toBe('RATE_LIMITED');

    // CSRF exemption permits M2M POST without browser Origin
    const m2mPost = new NextRequest('https://kra.akubrecah.com/api/enterprise/v1/kra/verify-pin', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(validateCsrfRequest(m2mPost).allowed).toBe(true);

    // Webhook SSRF checks
    expect(isAllowedPartnerWebhookUrl('https://farmers.akubrecah.com/api/integrations/kra-portal/webhook')).toBe(true);
    expect(isAllowedPartnerWebhookUrl('http://farmers-enterprise:3010/api/integrations/kra-portal/webhook')).toBe(true);
    expect(isAllowedPartnerWebhookUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isAllowedPartnerWebhookUrl('http://127.0.0.1:3010/api/hook')).toBe(false);
  });
});
