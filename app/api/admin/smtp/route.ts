/**
 * Authorized SMTP Health Check & Test-Email Verification Endpoint (admin.akubrecah.com)
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminCaller } from '@/lib/admin-auth';
import { verifySmtpHealth, sendAuthorizedTestEmail } from '@/lib/email/reply';

const BIZ_PORTAL_LABEL = 'Akubrecah Business Admin (admin.akubrecah.com)';

export async function GET(req: NextRequest) {
  const caller = await verifyAdminCaller(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const health = await verifySmtpHealth();
  return NextResponse.json({ success: true, portal: BIZ_PORTAL_LABEL, smtp: health });
}

export async function POST(req: NextRequest) {
  const caller = await verifyAdminCaller(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const recipientEmail = String(body.recipientEmail || caller.email).trim();
  const result = await sendAuthorizedTestEmail({
    recipientEmail,
    portalLabel: BIZ_PORTAL_LABEL,
    actorEmail: caller.email,
  });
  return NextResponse.json(result, { status: result.success ? 200 : 400 });
}
