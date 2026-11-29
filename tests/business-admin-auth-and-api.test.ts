import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import crypto from 'crypto';
import {
  buildSignedEcosystemHeaders,
  fetchKraEcosystemSummary,
} from '@/lib/kra-ecosystem-client';

const state = vi.hoisted(() => {
  const staff = new Map<string, any>();
  const sessions = new Map<string, any>();
  return {
    staff,
    sessions,
    reset() {
      staff.clear();
      sessions.clear();
    },
    prismaMock: {
      businessStaffUser: {
        count: vi.fn(async () => staff.size),
        create: vi.fn(async ({ data }: any) => {
          staff.set(data.email, data);
          return data;
        }),
        findUnique: vi.fn(async ({ where }: any) => {
          if (where.email) return staff.get(where.email) || null;
          for (const row of staff.values()) {
            if (row.id === where.id) return row;
          }
          return null;
        }),
        findMany: vi.fn(async () => Array.from(staff.values())),
        update: vi.fn(async ({ where, data }: any) => {
          for (const [k, row] of staff.entries()) {
            if (row.id === where.id || row.email === where.email) {
              const updated = { ...row, ...data };
              staff.set(k, updated);
              return updated;
            }
          }
          return null;
        }),
      },
      businessSession: {
        create: vi.fn(async ({ data }: any) => {
          sessions.set(data.tokenHash, data);
          return data;
        }),
        findUnique: vi.fn(async ({ where }: any) => {
          const row = sessions.get(where.tokenHash);
          if (!row) return null;
          let staffUser = null;
          for (const u of staff.values()) {
            if (u.id === row.staffUserId) staffUser = u;
          }
          return { ...row, staffUser };
        }),
        updateMany: vi.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const [k, row] of sessions.entries()) {
            if (row.tokenHash === where.tokenHash && row.revokedAt == null) {
              sessions.set(k, { ...row, ...data });
              count++;
            }
          }
          return { count };
        }),
      },
    },
  };
});

vi.mock('@/lib/prisma', () => ({
  default: state.prismaMock,
  createSystemLog: vi.fn(),
}));

describe('Independent Main Business Admin Auth & Ecosystem API Client', () => {
  beforeEach(() => {
    state.reset();
    delete process.env.KRA_PORTAL_KEY_ID;
    delete process.env.KRA_PORTAL_HMAC_SECRET;
  });

  it('supports one-time Platform Owner bootstrap and locks bootstrap once initialized', async () => {
    const { GET, POST } = await import('@/app/api/admin/auth/route');
    const { PORTAL_COOKIE_NAMES } = await import('@/lib/security/independent-auth');

    const initGetRes = await GET(new NextRequest('https://admin.akubrecah.com/api/admin/auth'));
    expect(initGetRes.status).toBe(401);
    const initGetJson = await initGetRes.json();
    expect(initGetJson.bootstrapAvailable).toBe(true);

    const bootstrapRes = await POST(
      new NextRequest('https://admin.akubrecah.com/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bootstrap_owner',
          email: 'owner@akubrecah.com',
          fullName: 'Main Owner',
          password: 'StrongOwnerPassword123',
        }),
      })
    );
    expect(bootstrapRes.status).toBe(200);
    const bootstrapJson = await bootstrapRes.json();
    expect(bootstrapJson.success).toBe(true);
    expect(bootstrapJson.staff.role).toBe('Platform Owner');

    const sessionCookie = bootstrapRes.cookies.get(PORTAL_COOKIE_NAMES.business_admin)?.value;
    expect(sessionCookie).toBeTruthy();

    // Subsequent unauthenticated bootstrap attempt must fail with 403
    const repeatBootstrapRes = await POST(
      new NextRequest('https://admin.akubrecah.com/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bootstrap_owner',
          email: 'attacker@example.com',
          fullName: 'Attacker',
          password: 'Password12345',
        }),
      })
    );
    expect(repeatBootstrapRes.status).toBe(403);

    // Authenticated GET with issued cookie succeeds
    const authedGetRes = await GET(
      new NextRequest('https://admin.akubrecah.com/api/admin/auth', {
        headers: { cookie: `${PORTAL_COOKIE_NAMES.business_admin}=${sessionCookie}` },
      })
    );
    expect(authedGetRes.status).toBe(200);
    const authedJson = await authedGetRes.json();
    expect(authedJson.authenticated).toBe(true);
    expect(authedJson.caller.email).toBe('owner@akubrecah.com');
  });

  it('signs KRA Ecosystem API requests with HMAC-SHA256 and degrades cleanly when unconfigured', async () => {
    const unconfigured = await fetchKraEcosystemSummary();
    expect(unconfigured.status).toBe('unconfigured');

    const headers = buildSignedEcosystemHeaders({
      method: 'GET',
      pathname: '/api/enterprise/v1/ecosystem-summary',
      rawBody: '',
      apiKeyId: 'akp_main_web',
      hmacSecret: 'test-hmac-secret',
      timestamp: '1700000000',
      nonce: 'abc123nonce',
    });

    const bodyHash = crypto.createHash('sha256').update('', 'utf8').digest('hex');
    const canonical = `1700000000.abc123nonce.GET./api/enterprise/v1/ecosystem-summary.${bodyHash}`;
    const expectedSig = crypto
      .createHmac('sha256', 'test-hmac-secret')
      .update(canonical, 'utf8')
      .digest('hex');

    expect(headers['X-Akubrecah-Key-Id']).toBe('akp_main_web');
    expect(headers['X-Akubrecah-Signature']).toBe(expectedSig);
  });
});
