import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { farmersDb } from '../../../../lib/db';
import { canConfigureEnterpriseInfrastructure } from '../../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import { extractClientIp } from '../../../../lib/rate-limit';

const updateClientSchema = z.object({
  organizationName: z.string().min(2).max(150).optional(),
  buyerKraPin: z.string().regex(/^[AP]\d{9}[A-Z]$/).nullable().optional(),
  buyerBranchId: z.string().min(2).max(4).optional(),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  supportEmail: z.string().email().optional(),
  supportPhone: z.string().min(7).max(25).optional(),
  emailSenderName: z.string().min(3).max(160).optional(),
  customHostname: z.string().max(150).nullable().optional(),
  farmerOnboardingTarget: z.number().int().min(1).max(1_000_000).optional(),
});

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!['CLIENT_ORG_ADMIN', 'AKUBRECAH_PROJECT_ADMIN', 'AUTHORIZED_AUDITOR'].includes(session.actor.role)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const [client, integrations, milestones, buyerInitiatedConfig] = await Promise.all([
    farmersDb.enterpriseClient.findUnique({ where: { id: session.clientId } }),
    farmersDb.integrationConfiguration.findMany({
      where: { clientId: session.clientId },
      orderBy: { integrationType: 'asc' },
    }),
    farmersDb.enterpriseContractMilestone.findMany({
      where: { clientId: session.clientId },
      orderBy: { dueDate: 'asc' },
    }),
    farmersDb.buyerInitiatedInvoiceConfig.findUnique({
      where: { clientId: session.clientId },
    }),
  ]);

  return NextResponse.json({
    success: true,
    client,
    integrations,
    milestones,
    buyerInitiatedConfig,
  });
}

export async function PATCH(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (
    !canConfigureEnterpriseInfrastructure(session.actor) &&
    session.actor.role !== 'CLIENT_ORG_ADMIN'
  ) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const parsed = updateClientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Invalid client configuration payload.' },
      { status: 400 }
    );
  }

  const updated = await farmersDb.enterpriseClient.update({
    where: { id: session.clientId },
    data: parsed.data,
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'CLIENT_CONFIG_UPDATED',
    resource: 'EnterpriseClient',
    resourceId: updated.id,
    ipAddress: ip,
    details: { updatedFields: Object.keys(parsed.data) },
  });

  return NextResponse.json({ success: true, client: updated });
}
