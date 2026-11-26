/**
 * Product B — KRA Administrator Step-Up Download Verification Endpoint
 * Domain boundary: kra-admin.akubrecah.com
 *
 * Verifies the KRA Administrator's session, role, and live TOTP code (or rotating code),
 * enforces failed-attempt rate limiting & 15-minute lockouts, writes an immutable
 * KraAdminDownloadAudit entry, and issues a short-lived single-use download token.
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  verifyKraAdminCaller,
  authorizeKraAdminCertificateDownload,
} from '@/lib/kra-admin-auth';

export async function POST(req: NextRequest) {
  const admin = await verifyKraAdminCaller(req);
  if (!admin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Unauthorized: Independent KRA Administrator login on kra-admin.akubrecah.com is required.',
      },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const targetPin = String(body.pin || body.targetPin || '').trim().toUpperCase();
  const totpCode = body.totpCode ? String(body.totpCode).trim() : undefined;
  const rotatingCode = body.rotatingCode ? String(body.rotatingCode).trim() : undefined;
  const reason = body.reason ? String(body.reason).trim() : undefined;

  const result = await authorizeKraAdminCertificateDownload({
    req,
    admin,
    targetPin,
    totpCode,
    rotatingCode,
    reason,
  });

  if (!result.authorized) {
    return NextResponse.json(
      {
        success: false,
        error: result.error || 'Administrator download step-up verification failed.',
      },
      { status: result.statusCode }
    );
  }

  return NextResponse.json({
    success: true,
    downloadAuthToken: result.downloadAuthToken,
    expiresAt: result.expiresAt,
  });
}
