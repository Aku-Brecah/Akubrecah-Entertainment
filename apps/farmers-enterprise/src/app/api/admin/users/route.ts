import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { farmersDb } from '../../../../lib/db';
import {
  canManageClientUsers,
  createExpiringInvitation,
  type EnterpriseRole,
} from '../../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import { extractClientIp } from '../../../../lib/rate-limit';

const VALID_ROLES = [
  'CLIENT_ORG_ADMIN',
  'CLIENT_FIELD_OFFICER',
  'CLIENT_PROCUREMENT_OFFICER',
  'CLIENT_FINANCE_OFFICER',
  'CLIENT_COMPLIANCE_OFFICER',
  'AUTHORIZED_AUDITOR',
  'INVITED_FARMER',
] as const;

const createInviteSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().min(9).max(20).optional().or(z.literal('')),
  role: z.enum(VALID_ROLES),
  farmerId: z.string().uuid().optional().nullable(),
  ttlHours: z.number().int().min(1).max(168).default(48),
});

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const allowedRoles: EnterpriseRole[] = ['CLIENT_ORG_ADMIN', 'AKUBRECAH_PROJECT_ADMIN', 'AUTHORIZED_AUDITOR'];
  if (!allowedRoles.includes(session.actor.role)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const [users, invites] = await Promise.all([
    farmersDb.enterpriseUser.findMany({
      where: { clientId: session.clientId },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        adminScope: true,
        farmerId: true,
        totpEnabled: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    farmersDb.enterpriseInvite.findMany({
      where: { clientId: session.clientId },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        farmerId: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  ]);

  return NextResponse.json({ success: true, users, invites });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageClientUsers(session.actor)) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Only Client Organization Administrators may provision or invite users.' },
      { status: 403 }
    );
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const parsed = createInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Invalid invitation payload.' },
      { status: 400 }
    );
  }

  if (parsed.data.role === 'INVITED_FARMER' && !parsed.data.farmerId) {
    return NextResponse.json(
      { success: false, error: 'farmerId is required when inviting a farmer for self-service access.' },
      { status: 400 }
    );
  }

  if (!parsed.data.email && !parsed.data.phone) {
    return NextResponse.json(
      { success: false, error: 'Either email or phone is required to create an invitation.' },
      { status: 400 }
    );
  }

  const inv = createExpiringInvitation(parsed.data.ttlHours);
  const created = await farmersDb.enterpriseInvite.create({
    data: {
      clientId: session.clientId,
      email: parsed.data.email ? parsed.data.email.trim().toLowerCase() : null,
      phone: parsed.data.phone ? parsed.data.phone.trim() : null,
      fullName: parsed.data.fullName.trim(),
      role: parsed.data.role,
      farmerId: parsed.data.farmerId || null,
      tokenHash: inv.tokenHash,
      otpHash: inv.otpHash,
      expiresAt: inv.expiresAt,
      createdById: session.actor.userId,
    },
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'USER_INVITED',
    resource: 'EnterpriseInvite',
    resourceId: created.id,
    ipAddress: ip,
    details: { role: parsed.data.role, farmerId: parsed.data.farmerId ?? null },
  });

  const portalBase = process.env.FARMERS_PORTAL_URL || 'https://farmers.akubrecah.com';
  return NextResponse.json(
    {
      success: true,
      inviteId: created.id,
      inviteToken: inv.rawInviteToken,
      otpCode: inv.otpCode,
      inviteUrl: `${portalBase}/invite?token=${encodeURIComponent(inv.rawInviteToken)}`,
      expiresAt: inv.expiresAt.toISOString(),
    },
    { status: 201 }
  );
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
  const action = String(body.action || '');

  if (action === 'toggle_user_active' && typeof body.userId === 'string') {
    if (body.userId === session.actor.userId) {
      return NextResponse.json({ success: false, error: 'You cannot deactivate your own account.' }, { status: 400 });
    }
    const target = await farmersDb.enterpriseUser.findFirst({
      where: { id: body.userId, clientId: session.clientId },
    });
    if (!target) {
      return NextResponse.json({ success: false, error: 'User not found.' }, { status: 404 });
    }
    const updated = await farmersDb.enterpriseUser.update({
      where: { id: target.id },
      data: { isActive: !target.isActive },
      select: { id: true, email: true, isActive: true },
    });
    if (!updated.isActive) {
      await farmersDb.enterpriseSession.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: updated.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      resource: 'EnterpriseUser',
      resourceId: target.id,
      ipAddress: ip,
    });
    return NextResponse.json({ success: true, user: updated });
  }

  if (action === 'revoke_invite' && typeof body.inviteId === 'string') {
    const updated = await farmersDb.enterpriseInvite.updateMany({
      where: { id: body.inviteId, clientId: session.clientId, acceptedAt: null },
      data: { revokedAt: new Date() },
    });
    if (updated.count === 0) {
      return NextResponse.json({ success: false, error: 'Pending invite not found.' }, { status: 404 });
    }
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'INVITE_REVOKED',
      resource: 'EnterpriseInvite',
      resourceId: body.inviteId,
      ipAddress: ip,
    });
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
}
