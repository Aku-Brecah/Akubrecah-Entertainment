import { log } from '@/lib/monitoring/logger';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { isAdminUser } from '@/lib/subscription';
import { safeCompare } from '@/lib/admin-auth';
import { getPublicKraCertificatePriceKes } from '@/lib/kra-pricing';

export const maxDuration = 10;

export async function GET(req: NextRequest) {
  try {
    let isAdminAccount = false;
    let userId: string | null = null;
    try {
      const session = await auth();
      if (session?.userId) {
        userId = session.userId;
        isAdminAccount = await isAdminUser(session.userId);
      }
    } catch {
      // Guest / unauthenticated request
    }

    // Security rule: Even for an admin account, bypassing the KES 20 fee REQUIRES
    // explicitly entering and verifying the Admin PIN (x-admin-pin header).
    // If the admin does NOT enter the Admin PIN, they must pay KES 20 like any customer.
    const providedAdminPin = (req.headers.get('x-admin-pin') || '').trim();
    const expectedAdminPin = (process.env.ADMIN_BOT_PIN || '').trim();
    const hasVerifiedAdminPin =
      isAdminAccount &&
      Boolean(providedAdminPin) &&
      Boolean(expectedAdminPin) &&
      safeCompare(providedAdminPin, expectedAdminPin);

    if (hasVerifiedAdminPin) {
      return NextResponse.json({
        success: true,
        access: 'admin',
        feeKes: 0,
        isAdminAccount: true,
        requiresAdminPinForFreeDownload: false,
        subscription: null,
      });
    }

    // Active subscribers (including Cyber Cafe monthly KES 500 subscribers) bypass download fee
    if (userId) {
      const { getUserSubscriptionStatus } = await import('@/lib/subscription');
      const subStatus = await getUserSubscriptionStatus(userId);
      if (subStatus.isSubscribed && subStatus.subscription) {
        return NextResponse.json({
          success: true,
          access: 'subscription',
          feeKes: 0,
          isAdminAccount,
          requiresAdminPinForFreeDownload: false,
          subscription: subStatus.subscription,
        });
      }
    }

    // Standard user, guest, OR admin who has NOT entered the Admin PIN: must pay configured fee (default KES 20)
    const feeKes = await getPublicKraCertificatePriceKes();
    return NextResponse.json({
      success: true,
      access: 'pay_per_download',
      feeKes,
      isAdminAccount,
      requiresAdminPinForFreeDownload: isAdminAccount,
      subscription: null,
    });
  } catch (error: any) {
    log.error('[check-access] Error:', error.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
