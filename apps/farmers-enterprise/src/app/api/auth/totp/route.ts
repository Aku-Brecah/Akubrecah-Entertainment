import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import { encryptEnterprisePii, decryptEnterprisePii } from '../../../../lib/auth';
import {
  buildEnterpriseTotpUri,
  generateEnterpriseTotpSecret,
  resolveEnterpriseRequestSession,
  verifyEnterpriseTotpCode,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import { extractClientIp } from '../../../../lib/rate-limit';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const user = await farmersDb.enterpriseUser.findUnique({
    where: { id: session.actor.userId },
    select: { totpEnabled: true },
  });
  return NextResponse.json({ success: true, totpEnabled: Boolean(user?.totpEnabled) });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const ip = extractClientIp(req);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || '');

  if (action === 'enroll') {
    const secret = generateEnterpriseTotpSecret();
    await farmersDb.enterpriseUser.update({
      where: { id: session.actor.userId },
      data: {
        totpSecretEncrypted: encryptEnterprisePii(secret),
        totpEnabled: false,
      },
    });
    return NextResponse.json({
      success: true,
      secret,
      otpauthUri: buildEnterpriseTotpUri({ email: session.actor.email, secretBase32: secret }),
    });
  }

  if (action === 'confirm') {
    const code = String(body.code || '').trim();
    const user = await farmersDb.enterpriseUser.findUnique({
      where: { id: session.actor.userId },
    });
    if (!user?.totpSecretEncrypted) {
      return NextResponse.json({ success: false, error: 'Initiate TOTP enrollment first.' }, { status: 400 });
    }
    const secret = decryptEnterprisePii(user.totpSecretEncrypted);
    const check = secret
      ? verifyEnterpriseTotpCode(secret, code, { userId: user.id })
      : { valid: false, reason: 'Unable to verify TOTP secret.' };
    if (!check.valid) {
      return NextResponse.json({ success: false, error: check.reason }, { status: 400 });
    }
    await farmersDb.enterpriseUser.update({
      where: { id: user.id },
      data: { totpEnabled: true },
    });
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'TOTP_ENABLED',
      resource: 'EnterpriseUser',
      resourceId: user.id,
      ipAddress: ip,
    });
    return NextResponse.json({ success: true, totpEnabled: true });
  }

  if (action === 'disable') {
    const code = String(body.code || '').trim();
    const user = await farmersDb.enterpriseUser.findUnique({
      where: { id: session.actor.userId },
    });
    if (!user?.totpEnabled || !user.totpSecretEncrypted) {
      return NextResponse.json({ success: false, error: 'TOTP is not currently enabled.' }, { status: 400 });
    }
    const secret = decryptEnterprisePii(user.totpSecretEncrypted);
    const check = secret
      ? verifyEnterpriseTotpCode(secret, code, { userId: user.id })
      : { valid: false, reason: 'Invalid TOTP code.' };
    if (!check.valid) {
      return NextResponse.json({ success: false, error: check.reason }, { status: 400 });
    }
    await farmersDb.enterpriseUser.update({
      where: { id: user.id },
      data: { totpEnabled: false, totpSecretEncrypted: null },
    });
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'TOTP_DISABLED',
      resource: 'EnterpriseUser',
      resourceId: user.id,
      ipAddress: ip,
    });
    return NextResponse.json({ success: true, totpEnabled: false });
  }

  return NextResponse.json({ success: false, error: 'Unsupported TOTP action.' }, { status: 400 });
}
