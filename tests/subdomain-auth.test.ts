import { describe, it, expect } from 'vitest';
import {
  classifyHost,
  isSafeRedirectPath,
  canonicalTargetForLegacyVercelHost,
} from '@/lib/edge/routing';

/**
 * Real-module tests for subdomain routing & auth isolation decisions.
 * Targets lib/edge/routing.ts — the exact helpers proxy.ts (clerk middleware)
 * uses, not a reimplementation.
 */
describe('Subdomain classification (lib/edge/routing.ts)', () => {
  it('classifies kra.* hosts as the KRA subdomain', () => {
    const c1 = classifyHost('kra.akubrecah.com');
    expect(c1.isKraSubdomain).toBe(true);
    expect(c1.isAdminSubdomain).toBe(false);

    const c2 = classifyHost('kra-betasite.akubrecah.com'.replace('kra-betasite', 'kra')); // kra.* prefix form
    expect(c2.isKraSubdomain).toBe(true);
  });

  it('classifies admin.* hosts as the admin subdomain without colliding with kra-admin or farmers-admin', () => {
    const c = classifyHost('admin.akubrecah.com');
    expect(c.isAdminSubdomain).toBe(true);
    expect(c.isKraSubdomain).toBe(false);
    expect(c.isKraAdminSubdomain).toBe(false);
    expect(c.isFarmersAdminSubdomain).toBe(false);
    expect(c.product).toBe('business');
    expect(c.surface).toBe('business_admin');
  });

  it('strictly isolates kra-admin.akubrecah.com from kra.akubrecah.com and admin.akubrecah.com', () => {
    const ka = classifyHost('kra-admin.akubrecah.com');
    expect(ka.isKraAdminSubdomain).toBe(true);
    expect(ka.isKraSubdomain).toBe(false);
    expect(ka.isAdminSubdomain).toBe(false);
    expect(ka.isFarmersSubdomain).toBe(false);
    expect(ka.isFarmersAdminSubdomain).toBe(false);
    expect(ka.product).toBe('kra');
    expect(ka.surface).toBe('kra_admin');
  });

  it('strictly isolates farmers.akubrecah.com, farmers-admin.akubrecah.com, and custom client domains', () => {
    const fp = classifyHost('farmers.akubrecah.com');
    expect(fp.isFarmersSubdomain).toBe(true);
    expect(fp.isFarmersAdminSubdomain).toBe(false);
    expect(fp.isAdminSubdomain).toBe(false);
    expect(fp.isKraSubdomain).toBe(false);
    expect(fp.product).toBe('farmers');
    expect(fp.surface).toBe('farmers_portal');

    const fa = classifyHost('farmers-admin.akubrecah.com');
    expect(fa.isFarmersAdminSubdomain).toBe(true);
    expect(fa.isFarmersSubdomain).toBe(false);
    expect(fa.isAdminSubdomain).toBe(false);
    expect(fa.isKraAdminSubdomain).toBe(false);
    expect(fa.product).toBe('farmers');
    expect(fa.surface).toBe('farmers_admin');

    const custom = classifyHost('portal.clientdomain.co.ke', 'portal.clientdomain.co.ke');
    expect(custom.isFarmersSubdomain).toBe(true);
    expect(custom.product).toBe('farmers');
    expect(custom.surface).toBe('farmers_portal');
  });

  it('distinguishes www.akubrecah.com for canonical 301 redirect to akubrecah.com', () => {
    const wwwHost = classifyHost('www.akubrecah.com');
    expect(wwwHost.isWwwDomain).toBe(true);
    expect(wwwHost.isMainDomain).toBe(true);
    expect(wwwHost.surface).toBe('redirect_canonical');

    const apexHost = classifyHost('akubrecah.com');
    expect(apexHost.isWwwDomain).toBe(false);
    expect(apexHost.isMainDomain).toBe(true);
    expect(apexHost.surface).toBe('public');
  });

  it('treats the primary domain and local dev as neutral hosts', () => {
    for (const host of ['akubrecah.com', 'www.akubrecah.com', 'localhost:3000', '127.0.0.1:3000']) {
      const c = classifyHost(host);
      expect(c.isKraSubdomain, host).toBe(false);
      expect(c.isAdminSubdomain, host).toBe(false);
    }
    expect(classifyHost('localhost:3000').isLocalhost).toBe(true);
    expect(classifyHost('127.0.0.1').isLocalhost).toBe(true);
    expect(classifyHost('akubrecah.com').isLocalhost).toBe(false);
  });

  it('flags legacy vercel preview hosts for canonical redirection', () => {
    expect(classifyHost('akubrecah.vercel.app').isLegacyVercelHost).toBe(true);
    expect(classifyHost('kra.akubrecah.com').isLegacyVercelHost).toBe(false);
  });
});

describe('Canonical domain enforcement (*.vercel.app → production targets)', () => {
  it('sends KRA/certificate preview traffic to kra.akubrecah.com', () => {
    expect(canonicalTargetForLegacyVercelHost('akubrecah-kra.vercel.app')).toBe('https://kra.akubrecah.com');
    expect(canonicalTargetForLegacyVercelHost('certificate-portal.vercel.app')).toBe('https://kra.akubrecah.com');
  });

  it('sends admin preview traffic to admin.akubrecah.com', () => {
    expect(canonicalTargetForLegacyVercelHost('akubrecah-admin.vercel.app')).toBe('https://admin.akubrecah.com');
  });

  it('sends everything else to the primary domain', () => {
    expect(canonicalTargetForLegacyVercelHost('akubrecah.vercel.app')).toBe('https://akubrecah.com');
  });
});

describe('Open-redirect guard on post-auth redirect_url (lib/edge/routing.ts)', () => {
  it('accepts same-origin relative paths only', () => {
    expect(isSafeRedirectPath('/dashboard')).toBe(true);
    expect(isSafeRedirectPath('/pin-checker?x=1')).toBe(true);
  });

  it('rejects absolute and protocol-relative attacker URLs', () => {
    expect(isSafeRedirectPath('https://evil.com')).toBe(false); // ':' rejected
    expect(isSafeRedirectPath('//evil.com')).toBe(false); // protocol-relative
  });

  it('rejects backslash and scheme tricks', () => {
    expect(isSafeRedirectPath('/\\evil.com')).toBe(false);
    expect(isSafeRedirectPath('javascript:alert(1)')).toBe(false);
    expect(isSafeRedirectPath('/redirect:https://evil.com')).toBe(false);
  });
});
