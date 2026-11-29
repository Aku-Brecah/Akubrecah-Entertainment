import { NextRequest, NextResponse } from 'next/server';
import {
  recordEnterpriseApiAudit,
  verifyEnterprisePartnerRequest,
} from '@/lib/kra-enterprise-partner';
import { extractClientIp } from '@/lib/rate-limit/ip';

async function handleStatus(req: NextRequest, rawBody: string) {
  const startedAt = Date.now();
  const verification = await verifyEnterprisePartnerRequest(req, rawBody, {
    requiredScope: 'kra:status:read',
    allowInactiveForStatusCheck: true,
  });

  if (!verification.ok || !verification.partner) {
    return NextResponse.json(
      {
        success: false,
        errorCode: verification.errorCode,
        error: verification.error,
        correlationId: verification.correlationId,
      },
      { status: verification.statusCode }
    );
  }

  const partner = verification.partner;
  const active = partner.status === 'ACTIVE';

  await recordEnterpriseApiAudit({
    partnerId: partner.id,
    endpoint: req.nextUrl.pathname,
    action: 'PARTNER_STATUS_SYNC',
    statusCode: 200,
    outcome: active ? 'ALLOWED' : 'BLOCKED_INACTIVE',
    correlationId: verification.correlationId,
    ipAddress: extractClientIp(req),
    durationMs: Date.now() - startedAt,
  });

  return NextResponse.json({
    success: true,
    partnerCode: partner.partnerCode,
    active,
    status: partner.status,
    scopes: partner.scopes,
    leaseTtlSeconds: partner.leaseTtlSeconds,
    rateLimitPerMin: partner.rateLimitPerMin,
    serverTime: new Date().toISOString(),
    correlationId: verification.correlationId,
  });
}

export async function GET(req: NextRequest) {
  return handleStatus(req, '');
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  return handleStatus(req, rawBody);
}
