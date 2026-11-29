/**
 * POST /api/certificate/admin-unlock
 *
 * Explicit server-side Admin PIN verification for KES 0 certificate downloads.
 * If an administrator does NOT provide a valid Admin PIN, they are NOT unlocked
 * and must pay KES 20 via M-Pesa like any ordinary customer.
 */

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import prisma from '@/lib/prisma';
import { isAdminUser, getOrCreateDbUser } from '@/lib/subscription';
import { safeCompare, isIpLockedOutFromAdminAuth } from '@/lib/admin-auth';
import { verifyKraAdminCaller } from '@/lib/kra-admin-auth';
import { tryResolveKraPin } from '@/lib/masking';

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get('cf-connecting-ip') ||
      req.headers.get('x-real-ip') ||
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'unknown';

    if (isIpLockedOutFromAdminAuth(ip)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Too many failed Admin PIN attempts. Please wait 15 minutes or complete KES 20 M-Pesa payment.',
        },
        { status: 429 }
      );
    }

    let clerkUserId: string | null = null;
    try {
      const session = await auth();
      clerkUserId = session?.userId || null;
    } catch {
      clerkUserId = null;
    }

    const kraAdmin = await verifyKraAdminCaller(req);
    const isClerkAdmin = clerkUserId ? await isAdminUser(clerkUserId) : false;

    if (!kraAdmin && !isClerkAdmin) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Administrator account required.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const submittedPin = String(body.adminPin || req.headers.get('x-admin-pin') || '').trim();
    const rawTargetKraPin = String(body.pin || '').trim().toUpperCase();
    const targetKraPin = tryResolveKraPin(rawTargetKraPin) || rawTargetKraPin;

    const expectedAdminPin = (process.env.ADMIN_BOT_PIN || '').trim();
    if (!expectedAdminPin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Admin download PIN is not configured on the server. Please complete KES 20 M-Pesa payment.',
        },
        { status: 503 }
      );
    }

    if (!submittedPin || !safeCompare(submittedPin, expectedAdminPin)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid Admin PIN. Enter the authorized Admin PIN or pay KES 20 via M-Pesa to download.',
        },
        { status: 401 }
      );
    }

    if (!targetKraPin) {
      return NextResponse.json(
        { success: false, error: 'Target KRA PIN is required.' },
        { status: 400 }
      );
    }

    const db = prisma as any;
    const effectiveClerkId = clerkUserId || kraAdmin?.id || 'admin_pin_user';
    const actorEmail = kraAdmin?.email || 'admin@akubrecah.co.ke';
    let downloadId = `admin_pin_${Date.now()}`;

    try {
      const dbUser = await getOrCreateDbUser(effectiveClerkId, actorEmail, 'Administrator');
      const record = await db.certificateDownload?.create({
        data: {
          userId: dbUser.id,
          clerkId: effectiveClerkId,
          pin: targetKraPin,
          downloadType: 'admin',
          amountCharged: 0,
          currency: 'KES',
          redemptionStatus: 'ACTIVE',
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });
      if (record?.id) downloadId = record.id;
    } catch {
      // Fallback if DB is unavailable in isolated tests
    }

    return NextResponse.json({
      success: true,
      downloadId,
      pin: targetKraPin,
      feeKes: 0,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Admin PIN verification failed.' },
      { status: 500 }
    );
  }
}
