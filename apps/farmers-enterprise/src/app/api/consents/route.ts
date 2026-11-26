import { NextRequest, NextResponse } from 'next/server';
import {
  FARMERS_PORTAL_COOKIE,
  FARMERS_ADMIN_COOKIE,
  verifyEnterpriseSession,
} from '../../../lib/auth';
import {
  buildFarmerConsentNotice,
  evaluateSupplierInvoiceEligibility,
  type ConsentPurpose,
} from '../../../lib/consent-engine';

function requireCaller(req: NextRequest) {
  return (
    verifyEnterpriseSession(req.cookies.get(FARMERS_ADMIN_COOKIE)?.value, 'FARMERS_ADMIN') ||
    verifyEnterpriseSession(req.cookies.get(FARMERS_PORTAL_COOKIE)?.value, 'FARMERS_PORTAL')
  );
}

export async function GET(req: NextRequest) {
  const caller = requireCaller(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const purposeParam = req.nextUrl.searchParams.get('purpose') as ConsentPurpose | null;
  if (purposeParam === 'DATA_PROCESSING_AND_PIN_ASSISTANCE' || purposeParam === 'ETIMS_REVERSE_INVOICING') {
    return NextResponse.json({ success: true, notice: buildFarmerConsentNotice(purposeParam) });
  }
  return NextResponse.json({
    success: true,
    notices: {
      dataProcessingAndPinAssistance: buildFarmerConsentNotice('DATA_PROCESSING_AND_PIN_ASSISTANCE'),
      etimsReverseInvoicing: buildFarmerConsentNotice('ETIMS_REVERSE_INVOICING'),
    },
  });
}

export async function POST(req: NextRequest) {
  const caller = requireCaller(req);
  if (!caller) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const eligibility = evaluateSupplierInvoiceEligibility({
    pinStatus: String(body.pinStatus || 'UNVERIFIED'),
    dataProcessingConsent: body.dataProcessingConsent || 'PENDING',
    reverseInvoicingConsent: body.reverseInvoicingConsent || 'PENDING',
    hasActiveSupplierAgreement: Boolean(body.hasActiveSupplierAgreement),
    secondaryDeviceStatus: String(body.secondaryDeviceStatus || 'NOT_PROVISIONED'),
  });
  return NextResponse.json({ success: true, eligibility });
}
