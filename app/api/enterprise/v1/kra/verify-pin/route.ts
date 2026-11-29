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

const verifyPinSchema = z
  .object({
    pin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[AP]\d{9}[A-Z]$/, 'Invalid 11-character KRA PIN format.')
      .optional(),
    nationalId: z
      .string()
      .trim()
      .regex(/^\d{7,9}$/, 'National ID must be 7 to 9 numeric digits.')
      .optional(),
  })
  .refine((v) => Boolean(v.pin || v.nationalId), {
    message: 'Either pin or nationalId is required.',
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

  const parsed = verifyPinSchema.safeParse(jsonBody);
  const requiredScope =
    parsed.success && !parsed.data.pin && parsed.data.nationalId
      ? 'kra:id:resolve'
      : 'kra:pin:verify';

  const verification = await verifyEnterprisePartnerRequest(req, rawBody, {
    requiredScope,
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

  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid verification payload.',
        correlationId: verification.correlationId,
      },
      { status: 400 }
    );
  }

  const maskedTarget = maskTargetIdentifier(parsed.data);
  const lookup = await resolveEnterpriseTaxpayerLookup(parsed.data);

  await recordEnterpriseApiAudit({
    partnerId: verification.partner.id,
    endpoint: req.nextUrl.pathname,
    action: parsed.data.pin ? 'VERIFY_PIN' : 'RESOLVE_ID',
    maskedTarget,
    statusCode: 200,
    outcome: 'ALLOWED',
    correlationId: verification.correlationId,
    ipAddress: extractClientIp(req),
    durationMs: Date.now() - startedAt,
  });

  if (!lookup.found || !lookup.profile) {
    return NextResponse.json({
      success: true,
      verified: false,
      pinMasked: parsed.data.pin ? maskPin(parsed.data.pin) : null,
      resolvedPin: null,
      taxpayerName: null,
      status: 'NOT_FOUND',
      station: null,
      county: null,
      registrationDate: null,
      obligations: [],
      source: lookup.source,
      referenceId: verification.correlationId,
      correlationId: verification.correlationId,
    });
  }

  const p = lookup.profile;
  return NextResponse.json({
    success: true,
    verified: true,
    pinMasked: maskPin(p.pin),
    resolvedPin: p.pin,
    taxpayerName: p.taxpayerName,
    status: p.status || 'Active',
    station: p.station || null,
    county: p.county || null,
    registrationDate: p.registrationDate || null,
    obligations: p.obligations || [],
    source: lookup.source,
    referenceId: verification.correlationId,
    correlationId: verification.correlationId,
  });
}
