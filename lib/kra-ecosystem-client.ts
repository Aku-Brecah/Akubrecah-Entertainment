/**
 * Main Website & Business Admin -> KRA Portal Enterprise API Client
 *
 * Signs M2M GET requests with HMAC-SHA256 (`X-Akubrecah-Key-Id`,
 * `X-Akubrecah-Timestamp`, `X-Akubrecah-Nonce`, `X-Akubrecah-Signature`)
 * to fetch aggregate non-PII ecosystem health from `kra.akubrecah.com`.
 */

import crypto from 'crypto';

export interface SignedKraHeaders {
  'X-Akubrecah-Key-Id': string;
  'X-Akubrecah-Timestamp': string;
  'X-Akubrecah-Nonce': string;
  'X-Akubrecah-Signature': string;
}

export interface KraEcosystemSummaryResult {
  status: 'connected' | 'unconfigured' | 'degraded';
  portalUrl: string;
  error?: string;
  metrics?: {
    ordinaryCustomerPriceKes: number;
    totalRequestsCount: number;
    totalDownloads: number;
    completedPaymentsCount: number;
    activePartnersCount: number;
  };
  serverTime?: string;
  correlationId?: string;
}

export function buildSignedEcosystemHeaders(params: {
  method: string;
  pathname: string;
  rawBody?: string;
  apiKeyId: string;
  hmacSecret: string;
  timestamp?: string;
  nonce?: string;
}): SignedKraHeaders {
  const timestamp = params.timestamp || String(Math.floor(Date.now() / 1000));
  const nonce = params.nonce || crypto.randomBytes(16).toString('hex');
  const bodyHash = crypto.createHash('sha256').update(params.rawBody || '', 'utf8').digest('hex');
  const canonical = [timestamp, nonce, params.method.toUpperCase(), params.pathname, bodyHash].join('.');
  const signature = crypto
    .createHmac('sha256', params.hmacSecret)
    .update(canonical, 'utf8')
    .digest('hex');

  return {
    'X-Akubrecah-Key-Id': params.apiKeyId,
    'X-Akubrecah-Timestamp': timestamp,
    'X-Akubrecah-Nonce': nonce,
    'X-Akubrecah-Signature': signature,
  };
}

export function getKraEcosystemClientConfig() {
  const portalUrl = (process.env.KRA_PORTAL_API_URL || 'https://kra.akubrecah.com').replace(/\/+$/, '');
  const apiKeyId = (process.env.KRA_PORTAL_KEY_ID || '').trim();
  const hmacSecret = (process.env.KRA_PORTAL_HMAC_SECRET || '').trim();

  return {
    portalUrl,
    apiKeyId,
    hmacSecret,
    configured: Boolean(portalUrl && apiKeyId && hmacSecret),
  };
}

export async function fetchKraEcosystemSummary(): Promise<KraEcosystemSummaryResult> {
  const config = getKraEcosystemClientConfig();
  if (!config.configured) {
    return {
      status: 'unconfigured',
      portalUrl: config.portalUrl,
      error: 'KRA_PORTAL_KEY_ID and KRA_PORTAL_HMAC_SECRET are not configured yet.',
    };
  }

  const pathname = '/api/enterprise/v1/ecosystem-summary';
  const headers = buildSignedEcosystemHeaders({
    method: 'GET',
    pathname,
    rawBody: '',
    apiKeyId: config.apiKeyId,
    hmacSecret: config.hmacSecret,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(`${config.portalUrl}${pathname}`, {
      method: 'GET',
      headers: {
        ...headers,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return {
        status: 'degraded',
        portalUrl: config.portalUrl,
        error: data?.error || `KRA Portal API returned HTTP ${res.status}`,
        correlationId: data?.correlationId,
      };
    }

    return {
      status: 'connected',
      portalUrl: config.portalUrl,
      metrics: data.metrics,
      serverTime: data.serverTime,
      correlationId: data.correlationId,
    };
  } catch (err: any) {
    return {
      status: 'degraded',
      portalUrl: config.portalUrl,
      error: err?.name === 'AbortError' ? 'KRA Portal API request timed out (4s)' : err?.message || 'Unable to reach KRA Portal API',
    };
  } finally {
    clearTimeout(timeout);
  }
}
