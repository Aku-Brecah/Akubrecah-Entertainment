import { log } from '@/lib/monitoring/logger';
import { NextRequest, NextResponse } from 'next/server';
import { auth, clerkClient } from '@clerk/nextjs/server';
import { createSystemLog } from '@/lib/prisma';
import { getOrCreateDbUser } from '@/lib/subscription';
import { tryResolveKraPin } from '@/lib/masking';
import fs from 'fs';
import path from 'path';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    // 1. Check authentication (allow guest downloads if they have a confirmed downloadId)
    let userId: string | null = null;
    try {
      const session = await auth();
      userId = session?.userId || null;
    } catch {
      // Guest download
    }

    // 2. Parse request payload
    const body = await req.json();
    const {
      pin,
      name,
      idNumber,
      email,
      building,
      street,
      city,
      county,
      district,
      taxArea,
      station,
      poBox,
      postalCode,
      mobileNumber,
      registeredDate,
      downloadId: incomingDownloadId,
    } = body;

    // Resolve sealed transport blobs (kraseal1:...) to plaintext PINs server-side
    const clientResolvedPin = tryResolveKraPin(pin) || '';

    let downloadId = incomingDownloadId;
    const prismaModule = await import('@/lib/prisma');
    const db = prismaModule.default as any;

    // 3. Server-side authorization: require a valid downloadId, verified admin access, or service secret (n8n/workers)
    // No hardcoded fallbacks — if the env vars are unset, service access fails closed.
    // Secrets are compared timing-safe against each accepted header credential.
    // SECURITY: EVOLUTION_API_KEY is an outbound WhatsApp integration key and is
    // never accepted from request bodies; service callers must authenticate via
    // headers (`x-service-secret` / `Authorization`) using N8N_DISPATCH_SECRET
    // or EVOLUTION_WEBHOOK_SECRET.
    const acceptedServiceSecrets = [
      process.env.EVOLUTION_WEBHOOK_SECRET,
      process.env.N8N_DISPATCH_SECRET,
    ].filter(Boolean) as string[];
    const providedHeaderSecret =
      req.headers.get('x-service-secret') ||
      req.headers.get('apikey') ||
      req.headers.get('x-api-key') ||
      req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    const { safeCompare } = await import('@/lib/admin-auth');
    const isServiceAuthorized =
      acceptedServiceSecrets.length > 0 &&
      Boolean(providedHeaderSecret) &&
      acceptedServiceSecrets.some((s) => safeCompare(providedHeaderSecret!, s));

    const { verifyCertificateDownloadEligibility } = await import('@/lib/mpesa-redemption');
    const { isAdminUser } = await import('@/lib/subscription');
    const { verifyAdminCaller } = await import('@/lib/admin-auth');
    const { verifyKraAdminCaller, consumeKraAdminDownloadToken } = await import('@/lib/kra-admin-auth');

    const requestedPin = (clientResolvedPin || (pin || '')).toUpperCase().trim();
    const kraAdminCaller = await verifyKraAdminCaller(req);
    const adminDownloadToken =
      req.headers.get('x-kra-admin-download-token') ||
      (body.adminDownloadToken ? String(body.adminDownloadToken) : null);

    // If caller is on kra-admin.akubrecah.com or supplies a KRA Admin step-up token, enforce single-use token verification
    let isKraStepUpAuthorized = false;
    if (kraAdminCaller || adminDownloadToken) {
      const tokenCheck = await consumeKraAdminDownloadToken({
        rawToken: adminDownloadToken,
        targetPin: requestedPin,
      });
      if (!tokenCheck.valid) {
        return NextResponse.json(
          {
            success: false,
            error:
              tokenCheck.reason ||
              'Additional KRA Administrator step-up verification (TOTP or rotating download code) is required for KES 0 certificate downloads.',
          },
          { status: 403 }
        );
      }
      isKraStepUpAuthorized = true;
    }

    // Explicit Admin PIN verification (x-admin-pin header): if an admin does NOT enter
    // the required Admin PIN (or TOTP step-up token), they must pay KES 20 like any customer.
    const providedAdminPin = (req.headers.get('x-admin-pin') || (body.adminPin ? String(body.adminPin) : '')).trim();
    const expectedAdminPin = (process.env.ADMIN_BOT_PIN || '').trim();
    const hasVerifiedAdminPin =
      Boolean(providedAdminPin) &&
      Boolean(expectedAdminPin) &&
      safeCompare(providedAdminPin, expectedAdminPin);

    const adminCaller = hasVerifiedAdminPin ? await verifyAdminCaller(req) : null;
    const isAdmin = isKraStepUpAuthorized || Boolean(adminCaller) || (hasVerifiedAdminPin && Boolean(userId && (await isAdminUser(userId))));

    let eligibility: any = null;
    if (!isServiceAuthorized) {
      if (!downloadId) {
        if (isAdmin) {
          try {
            const effectiveClerkId = userId || 'admin_user';
            const dbUser = await getOrCreateDbUser(effectiveClerkId, 'admin@akubrecah.co.ke', 'Administrator');
            const adminDownloadRecord = await db.certificateDownload?.create({
              data: {
                userId: dbUser.id,
                clerkId: effectiveClerkId,
                pin: clientResolvedPin || String(pin || 'KRA_CERT').toUpperCase().trim(),
                downloadType: 'admin',
                amountCharged: 0,
                currency: 'KES',
              },
            });
            downloadId = adminDownloadRecord?.id || `admin_${Date.now()}`;
          } catch (adminDbErr: any) {
            log.warn('[generate-certificate] Admin download audit record fallback:', adminDbErr?.message);
            downloadId = `admin_${Date.now()}`;
          }
        } else {
          return NextResponse.json(
            { success: false, error: 'Download authorization required. Please complete the payment flow.' },
            { status: 403 }
          );
        }
      }

      // Authoritative 5-minute redemption window check
      eligibility = await verifyCertificateDownloadEligibility({
        downloadId,
        requestedPinInput: requestedPin,
        isServiceAuthorized: false,
        isAdmin,
      });

      if (!eligibility.allowed) {
        return NextResponse.json(
          { success: false, error: eligibility.error || 'Download window expired or unauthorized.' },
          { status: eligibility.httpStatus || 403 }
        );
      }
    }

    // Validate the download record exists in DB (or fallback)
    let downloadRecord = downloadId
      ? await db.certificateDownload?.findFirst({
        where: {
          id: downloadId,
        },
      }).catch(() => null)
      : null;

    if (!downloadRecord && isServiceAuthorized) {
      // Try to auto-provision download record for internal service dispatch (e.g. n8n workflow)
      try {
        const effectivePin = clientResolvedPin || String(pin || 'KRA_CERT').toUpperCase().trim();
        const dbUser = await getOrCreateDbUser('service_n8n', 'service@akubrecah.co.ke', 'n8n Dispatcher');
        downloadRecord = await db.certificateDownload?.create({
          data: {
            id: downloadId || ('dl_svc_' + Date.now()),
            userId: dbUser.id,
            clerkId: 'service_n8n',
            pin: effectivePin,
            downloadType: 'service_dispatch',
            amountCharged: 0,
            currency: 'KES',
          },
        });
      } catch (err: any) {
        log.warn('[generate-certificate] Service record creation note:', err.message);
      }
    }

    if (!downloadRecord && !isServiceAuthorized && !eligibility?.allowed) {
      return NextResponse.json(
        { success: false, error: 'Invalid or unauthorized download. Please retry the payment flow.' },
        { status: 403 }
      );
    }

    // Enforce that payment for certificate A cannot download certificate B.
    // Fail closed: the legacy 'KRA_CERT'/empty placeholder no longer bypasses
    // the lock — only service dispatch (secret-gated, payload PIN is the
    // authority) and admin-created records may resolve through it.
    const recordPin = (downloadRecord?.pin || '').toUpperCase().trim();
    const payloadPin = (clientResolvedPin || (pin || '')).toUpperCase().trim();
    const recordPinPlaceholder = !recordPin || recordPin === 'KRA_CERT';
    if (!isServiceAuthorized) {
      if (recordPinPlaceholder && downloadRecord?.downloadType !== 'admin' && !isAdmin) {
        return NextResponse.json(
          { success: false, error: 'This download token is not bound to a KRA PIN. Please initiate a new payment so the certificate is issued for your KRA PIN.' },
          { status: 403 }
        );
      }
      if (recordPin && !recordPinPlaceholder && payloadPin && !payloadPin.includes('*') && recordPin !== payloadPin) {
        return NextResponse.json(
          { success: false, error: 'Download token is not authorized for this KRA PIN.' },
          { status: 403 }
        );
      }
    }

    // Resolve or auto-provision DB user
    const effectiveClerkId = userId || downloadRecord?.clerkId || 'guest_user';
    let dbUser: any = null;
    try {
      dbUser = await getOrCreateDbUser(effectiveClerkId, 'guest@akubrecah.co.ke', 'Guest Taxpayer');
    } catch { }

    // Prioritize clean unmasked PIN from eligibility / download record, fallback to payload
    let cleanPin = eligibility?.cleanPin || '';
    if (!cleanPin && downloadRecord?.pin && !downloadRecord.pin.includes('*') && downloadRecord.pin !== 'KRA_CERT') {
      cleanPin = downloadRecord.pin.toUpperCase().trim();
    } else if (!cleanPin && clientResolvedPin) {
      cleanPin = clientResolvedPin;
    } else if (pin && !pin.includes('*')) {
      cleanPin = pin.toUpperCase().trim();
    }

    // Helper to detect masked, empty, or internal system placeholder values
    const isMaskedOrEmpty = (val: any) => !val || typeof val !== 'string' || val.includes('•') || val.includes('***') || val.includes('*****');
    const isSystemEmail = (val: any) =>
      typeof val === 'string' &&
      /@akubrecah\.(com|co\.ke|local)\b|^akubrecah@gmail\.com$/i.test(val.trim());

    // Strict Zero-Storage: Never rely on persistent kra_pin_cache.
    const cachedRecord: any = null;

    // Always resolve authoritative unmasked taxpayer & manufacturer details directly from KRA
    // so certificate email, name, and address match the official KRA iTax/manufacturer record.
    let liveProfile: any = null;
    if (cleanPin && /^[A-Z]\d{9}[A-Z]$/i.test(cleanPin)) {
      try {
        const { fetchTaxpayerByPin } = await import('@/lib/kra-api');
        liveProfile = await fetchTaxpayerByPin(cleanPin);
      } catch (err: any) {
        log.warn('[generate-certificate] Live profile fetch notice:', err.message);
      }
    }

    const resolvedPin = cleanPin || clientResolvedPin || cachedRecord?.pin || liveProfile?.pin || (pin && !pin.includes('*') ? pin.toUpperCase() : 'KRA_CERT');
    const resolvedName = !isMaskedOrEmpty(liveProfile?.taxpayerName) && liveProfile?.taxpayerName !== 'Registered Taxpayer'
      ? liveProfile.taxpayerName
      : (!isMaskedOrEmpty(name) ? name : (cachedRecord?.name || liveProfile?.taxpayerName || 'Registered Taxpayer'));
    // Strictly use KRA manufacturer/taxpayer email — never substitute admin/system @akubrecah emails
    const resolvedEmail = !isMaskedOrEmpty(liveProfile?.email) && !isSystemEmail(liveProfile?.email)
      ? liveProfile.email
      : (!isMaskedOrEmpty(email) && !isSystemEmail(email) ? email : '');
    const resolvedBuilding = !isMaskedOrEmpty(liveProfile?.building)
      ? liveProfile.building
      : (!isMaskedOrEmpty(building) ? building : '');
    const resolvedStreet = !isMaskedOrEmpty(liveProfile?.street)
      ? liveProfile.street
      : (!isMaskedOrEmpty(street) ? street : '');
    const resolvedCity = !isMaskedOrEmpty(liveProfile?.town)
      ? liveProfile.town
      : (!isMaskedOrEmpty(city) ? city : '');
    const resolvedCounty = !isMaskedOrEmpty(liveProfile?.county)
      ? liveProfile.county
      : (!isMaskedOrEmpty(county) ? county : '');
    const resolvedDistrict = !isMaskedOrEmpty(liveProfile?.district)
      ? liveProfile.district
      : (!isMaskedOrEmpty(district) ? district : '');
    const resolvedTaxArea = !isMaskedOrEmpty(liveProfile?.taxArea)
      ? liveProfile.taxArea
      : (!isMaskedOrEmpty(taxArea) ? taxArea : '');
    const resolvedStation = !isMaskedOrEmpty(liveProfile?.station)
      ? liveProfile.station
      : (!isMaskedOrEmpty(station) ? station : '');
    const resolvedPoBox = !isMaskedOrEmpty(liveProfile?.poBox)
      ? liveProfile.poBox
      : (!isMaskedOrEmpty(poBox) ? poBox : '');
    const resolvedPostalCode = !isMaskedOrEmpty(liveProfile?.postalCode)
      ? liveProfile.postalCode
      : (!isMaskedOrEmpty(postalCode) ? postalCode : '');
    const resolvedRegDate = !isMaskedOrEmpty(liveProfile?.registrationDate)
      ? liveProfile.registrationDate
      : (!isMaskedOrEmpty(registeredDate) ? registeredDate : '');

    // 4. Resolve template PDF file path
    let templatePath = path.join(process.cwd(), 'public', 'receipt-template.pdf');

    if (!fs.existsSync(templatePath)) {
      const rootFallback = path.join(process.cwd(), 'receipt-template.pdf');
      if (fs.existsSync(rootFallback)) {
        templatePath = rootFallback;
      } else {
        const relativeFallback = path.join(__dirname, '..', '..', '..', '..', 'public', 'receipt-template.pdf');
        if (fs.existsSync(relativeFallback)) {
          templatePath = relativeFallback;
        } else {
          log.error(`[generate-certificate] Template file not found: ${templatePath}`);
          return NextResponse.json({ success: false, error: 'Certificate template not found on server.' }, { status: 500 });
        }
      }
    }

    // 5. Load PDF and draw
    const pdfBytes = fs.readFileSync(templatePath);
    const pdfDoc = await PDFDocument.load(pdfBytes);
    const page = pdfDoc.getPages()[0];
    const { height } = page.getSize();

    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const BLACK = rgb(0, 0, 0);
    const today = new Date().toLocaleDateString('en-GB');

    const drawText = (text: string | null | undefined, x: number, y: number, size = 11) => {
      const value = String(text || '').trim();
      if (!value) return;
      page.drawText(value, { x, y, size, font: regularFont, color: BLACK });
    };

    // Core identity
    drawText(resolvedPin.toUpperCase(), 495, height - 130, 10);
    drawText(today, 510, height - 103, 10);
    drawText(resolvedName.toUpperCase(), 245, height - 242, 12);
    drawText(resolvedEmail ? resolvedEmail.toUpperCase() : '', 245, height - 257, 12);

    // Address
    drawText(resolvedBuilding, 354, height - 310, 12);
    drawText(resolvedStreet, 121, height - 327, 12);
    drawText(resolvedCity, 364, height - 327, 12);
    drawText(resolvedCounty, 100, height - 346, 12);
    drawText(resolvedDistrict, 348, height - 346, 12);
    drawText(resolvedTaxArea, 108, height - 365, 12);
    drawText(resolvedStation, 348, height - 365, 12);
    drawText(resolvedPoBox, 112, height - 382, 12);
    drawText(resolvedPostalCode, 374, height - 382, 12);

    // Registration / effective date
    drawText(resolvedRegDate || today, 270, height - 455, 12);

    // 6. Serialize
    const outBytes = await pdfDoc.save();

    // Audit log
    let userEmail: string = userId || 'guest@akubrecah.co.ke';
    if (userId) {
      try {
        const client = await clerkClient();
        const user = await client.users.getUser(userId);
        userEmail = user.primaryEmailAddress?.emailAddress || userId;
      } catch { }
    }

    const ip = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '127.0.0.1';

    await createSystemLog({
      level: 'info',
      service: 'Certificate-Generation',
      message: `Compliance certificate generated for PIN ${resolvedPin}`,
      actor: userEmail,
      ip,
      details: { pin: resolvedPin, downloadId, downloadType: downloadRecord?.downloadType || 'service_dispatch' },
    });

    return new NextResponse(Buffer.from(outBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="KRA_Certificate_${resolvedPin}.pdf"`,
        'Cache-Control': 'no-store, max-age=0',
      },
    });

  } catch (error: any) {
    log.error('[generate-certificate] Error:', error.message);
    return NextResponse.json({ success: false, error: 'Internal server error during certificate generation' }, { status: 500 });
  }
}
