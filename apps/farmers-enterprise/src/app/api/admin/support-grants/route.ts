import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { farmersDb } from '../../../../lib/db';
import { canManageClientUsers } from '../../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import { extractClientIp } from '../../../../lib/rate-limit';

const createGrantSchema = z.object({
  granteeUserId: z.string().uuid(),
  scope: z.enum(['FARMER_PII_READ', 'BATCH_IMPORT_ASSIST', 'ETIMS_DIAGNOSTICS']),
  reason: z.string().min(10).max(500),
  durationHours: z.number().int().min(1).max(72).default(4),
});

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!['CLIENT_ORG_ADMIN', 'AKUBRECAH_PROJECT_ADMIN', 'AUTHORIZED_AUDITOR'].includes(session.actor.role)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const grants = await farmersDb.supportAccessGrant.findMany({
    where: {
      grantee: { clientId: session.clientId },
    },
    include: {
      grantee: { select: { id: true, email: true, fullName: true, role: true } },
      approvedBy: { select: { id: true, email: true, fullName: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return NextResponse.json({ success: true, grants });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  // Only CLIENT_ORG_ADMIN (Data Controller) can approve time-boxed PII support grants
  if (!canManageClientUsers(session.actor)) {
    return NextResponse.json(
      {
        success: false,
        error:
          'Forbidden: Only a Client Organization Administrator (Data Controller) may approve Akubrecah Support Access Grants.',
      },
      { status: 403 }
    );
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const parsed = createGrantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Invalid support grant request.' },
      { status: 400 }
    );
  }

  const grantee = await farmersDb.enterpriseUser.findFirst({
    where: {
      id: parsed.data.granteeUserId,
      clientId: session.clientId,
      role: 'AKUBRECAH_PROJECT_ADMIN',
      isActive: true,
    },
  });
  if (!grantee) {
    return NextResponse.json(
      { success: false, error: 'Grantee must be an active AKUBRECAH_PROJECT_ADMIN user.' },
      { status: 404 }
    );
  }

  const expiresAt = new Date(Date.now() + parsed.data.durationHours * 60 * 60 * 1000);
  const grant = await farmersDb.supportAccessGrant.create({
    data: {
      granteeUserId: grantee.id,
      approvedByUserId: session.actor.userId,
      scope: parsed.data.scope,
      reason: parsed.data.reason.trim(),
      expiresAt,
    },
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'SUPPORT_GRANT',
    resource: 'SupportAccessGrant',
    resourceId: grant.id,
    ipAddress: ip,
    details: {
      granteeEmail: grantee.email,
      scope: grant.scope,
      durationHours: parsed.data.durationHours,
      expiresAt: expiresAt.toISOString(),
    },
  });

  return NextResponse.json({ success: true, grant }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageClientUsers(session.actor)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const grantId = String(body.grantId || '');
  if (!grantId) {
    return NextResponse.json({ success: false, error: 'grantId is required.' }, { status: 400 });
  }

  const grant = await farmersDb.supportAccessGrant.findFirst({
    where: { id: grantId, grantee: { clientId: session.clientId } },
  });
  if (!grant) {
    return NextResponse.json({ success: false, error: 'Support access grant not found.' }, { status: 404 });
  }

  const updated = await farmersDb.supportAccessGrant.update({
    where: { id: grant.id },
    data: { revokedAt: new Date() },
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'SUPPORT_GRANT_REVOKED',
    resource: 'SupportAccessGrant',
    resourceId: grant.id,
    ipAddress: ip,
  });

  return NextResponse.json({ success: true, grant: updated });
}
