import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { verifyKraAdminCaller } from '@/lib/kra-admin-auth';
import {
  decryptSensitiveValue,
  verifyTotpCode,
} from '@/lib/security/independent-auth';
import {
  dispatchPartnerActivationWebhook,
  generatePartnerCredentials,
  isAllowedPartnerWebhookUrl,
  PARTNER_SCOPES,
} from '@/lib/kra-enterprise-partner';

const provisionSchema = z.object({
  action: z.literal('provision'),
  partnerCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,40}$/, 'Partner code must be 3-40 uppercase alphanumeric characters.'),
  name: z.string().trim().min(2).max(120),
  portalUrl: z.string().trim().url().optional().or(z.literal('')),
  webhookUrl: z.string().trim().optional().or(z.literal('')),
  rateLimitPerMin: z.number().int().min(10).max(5000).default(120),
  scopes: z.array(z.enum(PARTNER_SCOPES)).min(1).default([...PARTNER_SCOPES]),
  status: z.enum(['ACTIVE', 'SUSPENDED']).default('ACTIVE'),
  totpCode: z.string().trim().optional(),
});

const toggleStatusSchema = z.object({
  action: z.literal('toggle_status'),
  partnerId: z.string().uuid(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']),
  totpCode: z.string().trim().optional(),
});

const rotateSchema = z.object({
  action: z.literal('rotate_credentials'),
  partnerId: z.string().uuid(),
  totpCode: z.string().trim().optional(),
});

const partnerMutationSchema = z.discriminatedUnion('action', [
  provisionSchema,
  toggleStatusSchema,
  rotateSchema,
]);

function sanitizePartner(partner: Record<string, unknown>) {
  const { apiKeyHash: _h, hmacSecretEncrypted: _s, ...safe } = partner;
  void _h;
  void _s;
  return safe;
}

async function verifyAdminStepUpTotp(
  adminId: string,
  totpEnabled: boolean,
  totpCode?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!totpEnabled) {
    return { ok: true };
  }
  if (!totpCode || !/^\d{6}$/.test(totpCode)) {
    return { ok: false, error: 'A valid 6-digit TOTP authenticator code is required.' };
  }
  const dbAdmin = await prisma.kraAdminUser.findUnique({ where: { id: adminId } });
  if (!dbAdmin?.totpSecretEncrypted) {
    return { ok: false, error: 'Administrator TOTP secret is not enrolled.' };
  }
  const secretPlain = decryptSensitiveValue(dbAdmin.totpSecretEncrypted);
  if (!secretPlain) {
    return { ok: false, error: 'Unable to decrypt administrator TOTP secret.' };
  }
  const check = verifyTotpCode(secretPlain, totpCode);
  if (!check.valid) {
    return { ok: false, error: check.reason || 'Invalid TOTP verification code.' };
  }
  return { ok: true };
}

export async function GET(req: NextRequest) {
  const admin = await verifyKraAdminCaller(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Independent KRA Administrator session required.' },
      { status: 401 }
    );
  }

  try {
    const [partners, recentAudits] = await Promise.all([
      prisma.kraEnterprisePartner.findMany({
        orderBy: { createdAt: 'desc' },
      }),
      prisma.kraEnterpriseApiAudit.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          partner: { select: { partnerCode: true, name: true } },
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      partners: partners.map((p) => sanitizePartner(p as unknown as Record<string, unknown>)),
      recentAudits,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error:
          (err as Error)?.message ||
          'Failed to load enterprise partners. Ensure database migrations have been applied.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const admin = await verifyKraAdminCaller(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Independent KRA Administrator session required.' },
      { status: 401 }
    );
  }

  if (admin.role !== 'KRA Super Administrator') {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: Only a KRA Super Administrator can manage enterprise partner API links.',
      },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = partnerMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid enterprise partner payload.',
      },
      { status: 400 }
    );
  }

  const stepUp = await verifyAdminStepUpTotp(admin.id, admin.totpEnabled, parsed.data.totpCode);
  if (!stepUp.ok) {
    return NextResponse.json({ success: false, error: stepUp.error }, { status: 401 });
  }

  if (parsed.data.action === 'provision') {
    const { partnerCode, name, portalUrl, webhookUrl, rateLimitPerMin, scopes, status } =
      parsed.data;

    if (webhookUrl && !isAllowedPartnerWebhookUrl(webhookUrl)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Invalid webhook URL. Must use HTTPS (or internal http://farmers-enterprise:3010/api/...).',
        },
        { status: 400 }
      );
    }

    const existing = await prisma.kraEnterprisePartner.findUnique({
      where: { partnerCode },
    });

    if (existing) {
      const updated = await prisma.kraEnterprisePartner.update({
        where: { id: existing.id },
        data: {
          name,
          portalUrl: portalUrl || null,
          webhookUrl: webhookUrl || null,
          rateLimitPerMin,
          scopes,
          status,
          activatedAt: status === 'ACTIVE' ? new Date() : existing.activatedAt,
          suspendedAt: status === 'SUSPENDED' ? new Date() : existing.suspendedAt,
          updatedByEmail: admin.email,
        },
      });

      const secretPlain = decryptSensitiveValue(updated.hmacSecretEncrypted);
      const webhookResult = secretPlain
        ? await dispatchPartnerActivationWebhook(updated, secretPlain)
        : { delivered: false, error: 'Unable to decrypt HMAC secret for webhook.' };

      return NextResponse.json({
        success: true,
        partner: sanitizePartner(updated as unknown as Record<string, unknown>),
        webhookResult,
      });
    }

    const creds = generatePartnerCredentials();
    const created = await prisma.kraEnterprisePartner.create({
      data: {
        partnerCode,
        name,
        portalUrl: portalUrl || null,
        webhookUrl: webhookUrl || null,
        apiKeyId: creds.apiKeyId,
        apiKeyHash: creds.apiKeyHash,
        hmacSecretEncrypted: creds.hmacSecretEncrypted,
        rateLimitPerMin,
        scopes,
        status,
        activatedAt: status === 'ACTIVE' ? new Date() : null,
        suspendedAt: status === 'SUSPENDED' ? new Date() : null,
        updatedByEmail: admin.email,
      },
    });

    const webhookResult = await dispatchPartnerActivationWebhook(created, creds.hmacSecret);

    return NextResponse.json(
      {
        success: true,
        partner: sanitizePartner(created as unknown as Record<string, unknown>),
        issuedCredentials: {
          apiKeyId: creds.apiKeyId,
          hmacSecret: creds.hmacSecret,
        },
        webhookResult,
      },
      { status: 201 }
    );
  }

  if (parsed.data.action === 'toggle_status') {
    const partner = await prisma.kraEnterprisePartner.findUnique({
      where: { id: parsed.data.partnerId },
    });
    if (!partner) {
      return NextResponse.json({ success: false, error: 'Partner not found.' }, { status: 404 });
    }

    const updated = await prisma.kraEnterprisePartner.update({
      where: { id: partner.id },
      data: {
        status: parsed.data.status,
        activatedAt: parsed.data.status === 'ACTIVE' ? new Date() : partner.activatedAt,
        suspendedAt: parsed.data.status !== 'ACTIVE' ? new Date() : partner.suspendedAt,
        updatedByEmail: admin.email,
      },
    });

    const secretPlain = decryptSensitiveValue(updated.hmacSecretEncrypted);
    const webhookResult = secretPlain
      ? await dispatchPartnerActivationWebhook(updated, secretPlain)
      : { delivered: false, error: 'Unable to decrypt HMAC secret for webhook.' };

    return NextResponse.json({
      success: true,
      partner: sanitizePartner(updated as unknown as Record<string, unknown>),
      webhookResult,
    });
  }

  // action === 'rotate_credentials'
  const partner = await prisma.kraEnterprisePartner.findUnique({
    where: { id: parsed.data.partnerId },
  });
  if (!partner) {
    return NextResponse.json({ success: false, error: 'Partner not found.' }, { status: 404 });
  }

  const creds = generatePartnerCredentials();
  const updated = await prisma.kraEnterprisePartner.update({
    where: { id: partner.id },
    data: {
      apiKeyId: creds.apiKeyId,
      apiKeyHash: creds.apiKeyHash,
      hmacSecretEncrypted: creds.hmacSecretEncrypted,
      updatedByEmail: admin.email,
    },
  });

  return NextResponse.json({
    success: true,
    partner: sanitizePartner(updated as unknown as Record<string, unknown>),
    issuedCredentials: {
      apiKeyId: creds.apiKeyId,
      hmacSecret: creds.hmacSecret,
    },
  });
}
