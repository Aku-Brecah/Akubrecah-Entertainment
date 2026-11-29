/**
 * Pure edge-routing decisions (7-domain host classification + redirect safety).
 * Shared by proxy.ts and unit tests.
 */

export type EcosystemProduct = 'business' | 'kra' | 'farmers';
export type EcosystemSurface =
  | 'public'
  | 'redirect_canonical'
  | 'business_admin'
  | 'kra_portal'
  | 'kra_admin'
  | 'farmers_portal'
  | 'farmers_admin'
  | 'localhost';

export interface HostClassification {
  /** Cleaned hostname without port. */
  hostname: string;
  /** Product boundary this hostname belongs to. */
  product: EcosystemProduct;
  /** Operational surface within the product boundary. */
  surface: EcosystemSurface;
  /** Host is the canonical main business website (akubrecah.com). */
  isMainDomain: boolean;
  /** Host is www.akubrecah.com (must redirect 301 to akubrecah.com). */
  isWwwDomain: boolean;
  /** Host is the public KRA subdomain (kra.akubrecah.com) — never true for kra-admin. */
  isKraSubdomain: boolean;
  /** Host is the independent KRA administration subdomain (kra-admin.akubrecah.com). */
  isKraAdminSubdomain: boolean;
  /** Host is the main business administration subdomain (admin.akubrecah.com) — never true for kra-admin or farmers-admin. */
  isAdminSubdomain: boolean;
  /** Host is the private client enterprise farmer portal (farmers.akubrecah.com or configured client domain). */
  isFarmersSubdomain: boolean;
  /** Host is the private enterprise administration portal (farmers-admin.akubrecah.com). */
  isFarmersAdminSubdomain: boolean;
  /** Host is local development (localhost / 127.0.0.1). */
  isLocalhost: boolean;
  /** Host is a legacy *.vercel.app preview deployment. */
  isLegacyVercelHost: boolean;
}

export function classifyHost(rawHost: string, customFarmersDomain?: string): HostClassification {
  const host = (rawHost || '').trim().toLowerCase();
  const hostname = (host.split(':')[0] || '').trim();
  const clientDomain = (customFarmersDomain || process.env.FARMERS_CLIENT_DOMAIN || '')
    .trim()
    .toLowerCase()
    .split(':')[0];

  const isLocalhost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname.endsWith('.localhost');

  const isLegacyVercelHost = hostname.endsWith('.vercel.app');
  const isWwwDomain = hostname === 'www.akubrecah.com';
  const isMainDomain = hostname === 'akubrecah.com' || isWwwDomain;

  const isKraAdminSubdomain =
    hostname === 'kra-admin.akubrecah.com' || hostname.startsWith('kra-admin.');

  const isFarmersAdminSubdomain =
    hostname === 'farmers-admin.akubrecah.com' || hostname.startsWith('farmers-admin.');

  const isFarmersSubdomain =
    !isFarmersAdminSubdomain &&
    (hostname === 'farmers.akubrecah.com' ||
      hostname.startsWith('farmers.') ||
      (Boolean(clientDomain) && hostname === clientDomain));

  const isKraSubdomain =
    !isKraAdminSubdomain &&
    (hostname === 'kra.akubrecah.com' || hostname.startsWith('kra.'));

  const isAdminSubdomain =
    !isKraAdminSubdomain &&
    !isFarmersAdminSubdomain &&
    (hostname === 'admin.akubrecah.com' || hostname.startsWith('admin.'));

  let product: EcosystemProduct = 'business';
  let surface: EcosystemSurface = 'public';

  if (isFarmersAdminSubdomain) {
    product = 'farmers';
    surface = 'farmers_admin';
  } else if (isFarmersSubdomain) {
    product = 'farmers';
    surface = 'farmers_portal';
  } else if (isKraAdminSubdomain) {
    product = 'kra';
    surface = 'kra_admin';
  } else if (isKraSubdomain) {
    product = 'kra';
    surface = 'kra_portal';
  } else if (isAdminSubdomain) {
    product = 'business';
    surface = 'business_admin';
  } else if (isWwwDomain) {
    product = 'business';
    surface = 'redirect_canonical';
  } else if (isLocalhost) {
    product = 'business';
    surface = 'localhost';
  }

  return {
    hostname,
    product,
    surface,
    isMainDomain,
    isWwwDomain,
    isKraSubdomain,
    isKraAdminSubdomain,
    isAdminSubdomain,
    isFarmersSubdomain,
    isFarmersAdminSubdomain,
    isLocalhost,
    isLegacyVercelHost,
  };
}

/**
 * Open-redirect guard: only same-origin relative paths are honoured.
 * Absolute URLs (https://evil.com), protocol-relative (//evil.com),
 * backslash tricks and scheme-containing strings are rejected.
 */
export function isSafeRedirectPath(redirectUrl: string): boolean {
  return (
    redirectUrl.startsWith('/') &&
    !redirectUrl.startsWith('//') &&
    !redirectUrl.includes('\\') &&
    !redirectUrl.includes(':')
  );
}

/**
 * Canonical production target for legacy *.vercel.app traffic:
 * farmers-admin → farmers-admin.akubrecah.com
 * farmers → farmers.akubrecah.com
 * kra-admin → kra-admin.akubrecah.com
 * admin hosts → admin.akubrecah.com
 * KRA/certificate hosts → kra.akubrecah.com
 * everything else → https://akubrecah.com
 */
export function canonicalTargetForLegacyVercelHost(rawHost: string): string {
  const host = (rawHost || '').toLowerCase();
  if (host.includes('farmers-admin')) {
    return 'https://farmers-admin.akubrecah.com';
  }
  if (host.includes('farmers')) {
    return 'https://farmers.akubrecah.com';
  }
  if (host.includes('kra-admin')) {
    return 'https://kra-admin.akubrecah.com';
  }
  if (host.includes('admin')) {
    return 'https://admin.akubrecah.com';
  }
  if (host.includes('kra') || host.includes('certificate')) {
    return 'https://kra.akubrecah.com';
  }
  return 'https://akubrecah.com';
}
