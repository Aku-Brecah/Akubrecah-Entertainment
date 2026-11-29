/**
 * Authorized SMTP Health Check & Test-Email Verification Endpoint (Section 11)
 * Supports both Product A (admin.akubrecah.com) and Product B (kra-admin.akubrecah.com)
 * via their respective independent session verifiers.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminCaller } from '@/lib/admin-auth';
import { verifyKraAdminCaller } from '@/lib/kra-admin-auth';
import { verifySmtpHealth, sendAuthorizedTestEmail } from '@/lib/email/reply';

async function resolveAuthorizedMailer(req: NextRequest): Promise<{ email: string; portalLabel: string } | null> {
  const kraAdmin = await verifyKraAdminCaller(req);
  if (kraAdmin) {
    return { email: kraAdmin.email, portalLabel: 'Akubrecah KRA Administration (kra-admin.akubrecah.com)' };
  }
  const bizAdmin = await verifyAdminCaller(req);
  if (bizAdmin) {
    return { email: bizAdmin.email, portalLabel: 'Akubrecah Business Admin (admin.akubrecah.com)' };
  }
  return null;
}

export async function GET(req: NextRequest) {
  const caller = await resolveAuthorizedMailer(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const health = await verifySmtpHealth();
  return NextResponse.json({ success: true, portal: caller.portalLabel, smtp: health });
}

export async function POST(req: NextRequest) {
  const caller = await resolveAuthorizedMailer(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const recipientEmail = String(body.recipientEmail || caller.email).trim();
  const result = await sendAuthorizedTestEmail({
    recipientEmail,
    portalLabel: caller.portalLabel,
    actorEmail: caller.email,
  });
  return NextResponse.json(result, { status: result.success ? 200 : 400 });
}
