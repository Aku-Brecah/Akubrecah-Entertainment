import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import {
  sendEnterpriseNotificationChannel,
  verifyEnterpriseSmtpHealth,
} from '../../../../lib/notifications';
import { extractClientIp } from '../../../../lib/rate-limit';

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!['CLIENT_ORG_ADMIN', 'AKUBRECAH_PROJECT_ADMIN'].includes(session.actor.role)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const [smtp, recentNotifications] = await Promise.all([
    verifyEnterpriseSmtpHealth(),
    farmersDb.etimsNotificationLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);

  return NextResponse.json({ success: true, smtp, recentNotifications });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!['CLIENT_ORG_ADMIN', 'AKUBRECAH_PROJECT_ADMIN'].includes(session.actor.role)) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const recipient = String(body.recipient || session.actor.email).trim();
  const channel: 'EMAIL' | 'SMS' | 'WHATSAPP' =
    body.channel === 'SMS' || body.channel === 'WHATSAPP' ? body.channel : 'EMAIL';

  const result = await sendEnterpriseNotificationChannel({
    channel,
    recipient,
    subject: 'Akubrecah Farmers Enterprise — Notification Channel Health Test',
    message: `Enterprise notification test initiated by ${session.actor.email} at ${new Date().toISOString()}.`,
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'NOTIFICATION_TEST',
    resource: 'NotificationChannel',
    ipAddress: extractClientIp(req),
    details: { channel, sent: result.sent },
  });

  return NextResponse.json({ success: result.sent, ...result }, { status: result.sent ? 200 : 502 });
}
