import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  maskTargetIdentifier,
  recordEnterpriseApiAudit,
  verifyEnterprisePartnerRequest,
} from '@/lib/kra-enterprise-partner';
import { resolveEnterpriseTaxpayerLookup } from '@/lib/kra-enterprise-lookup';
import { maskPin } from '@/lib/masking';
import { extractClientIp } from '@/lib/rate-limit/ip';

const certStatusSchema = z.object({
  pin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[AP]\d{9}[A-Z]$/, 'Valid 11-character KRA PIN is required.'),
});

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const rawBody = await req.text();

  let jsonBody: unknown = {};
  if (rawBody.trim().length > 0) {
    try {
      jsonBody = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { success: false, error: 'Malformed JSON request payload.' },
        { status: 400 }
      );
    }
  }

  const verification = await verifyEnterprisePartnerRequest(req, rawBody, {
    requiredScope: 'kra:certificate:status',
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

  const parsed = certStatusSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid certificate status request.',
        correlationId: verification.correlationId,
      },
      { status: 400 }
    );
  }

  const lookup = await resolveEnterpriseTaxpayerLookup({ pin: parsed.data.pin });

  await recordEnterpriseApiAudit({
    partnerId: verification.partner.id,
    endpoint: req.nextUrl.pathname,
    action: 'CERTIFICATE_STATUS',
    maskedTarget: maskTargetIdentifier({ pin: parsed.data.pin }),
    statusCode: 200,
    outcome: 'ALLOWED',
    correlationId: verification.correlationId,
    ipAddress: extractClientIp(req),
    durationMs: Date.now() - startedAt,
  });

  if (!lookup.found || !lookup.profile) {
    return NextResponse.json({
      success: true,
      pinMasked: maskPin(parsed.data.pin),
      eligibleForCompliance: false,
      taxpayerName: null,
      status: 'NOT_FOUND',
      station: null,
      registrationDate: null,
      obligations: [],
      source: lookup.source,
      correlationId: verification.correlationId,
    });
  }

  const p = lookup.profile;
  return NextResponse.json({
    success: true,
    pinMasked: maskPin(p.pin),
    eligibleForCompliance: Boolean(p.pin && p.taxpayerName),
    taxpayerName: p.taxpayerName,
    status: p.status || 'Active',
    station: p.station || null,
    registrationDate: p.registrationDate || null,
    obligations: p.obligations || [],
    source: lookup.source,
    correlationId: verification.correlationId,
  });
}
