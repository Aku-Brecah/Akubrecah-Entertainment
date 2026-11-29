/**
 * Product B — Verifiable Customer Transaction History & Payment Receipt Endpoint
 * Domain boundary: kra.akubrecah.com
 *
 * Allows ordinary customers to look up their verified KES 20 M-Pesa transaction history
 * and retrieve structured official Akubrecah service payment receipts by M-Pesa receipt number,
 * CheckoutRequestID, or authenticated Clerk session.
 */

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import prisma from '@/lib/prisma';
import { getPublicKraCertificatePriceKes } from '@/lib/kra-pricing';

export async function GET(req: NextRequest) {
  try {
    const db = prisma as any;
    const checkoutId = req.nextUrl.searchParams.get('checkoutId')?.trim();
    const mpesaReceipt = req.nextUrl.searchParams.get('receipt')?.trim().toUpperCase();
    const currentPriceKes = await getPublicKraCertificatePriceKes();

    let clerkUserId: string | null = null;
    try {
      const session = await auth();
      clerkUserId = session?.userId || null;
    } catch {
      clerkUserId = null;
    }

    if (!checkoutId && !mpesaReceipt && !clerkUserId) {
      return NextResponse.json(
        {
          success: false,
          error: 'Provide an M-Pesa receipt number, checkoutId, or sign in to view transaction history.',
        },
        { status: 400 }
      );
    }

    const whereClause: Record<string, any> = {};
    if (checkoutId) {
      whereClause.checkoutRequestId = checkoutId;
    } else if (mpesaReceipt) {
      whereClause.mpesaReceiptNumber = mpesaReceipt;
    } else if (clerkUserId) {
      whereClause.clerkId = clerkUserId;
    }

    const transactions =
      (await db.mpesaTransaction
        ?.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          take: 25,
        })
        .catch(() => [])) || [];

    const receipts = transactions.map((tx: any) => {
      const amount = Number(tx.amount || currentPriceKes);
      const netAmount = Math.round((amount / 1.16) * 100) / 100;
      const vatAmount = Math.round((amount - netAmount) * 100) / 100;
      return {
        transactionId: tx.id,
        receiptNumber: tx.mpesaReceiptNumber
          ? `AKU-REC-${tx.mpesaReceiptNumber}`
          : `AKU-PENDING-${String(tx.checkoutRequestId).slice(-6)}`,
        mpesaReceiptNumber: tx.mpesaReceiptNumber || null,
        checkoutRequestId: tx.checkoutRequestId,
        pin: tx.pin || null,
        amountKes: amount,
        netAmountKes: netAmount,
        vatAmountKes: vatAmount,
        currency: tx.currency || 'KES',
        status: tx.status,
        downloadUnlocked: tx.status === 'COMPLETED' && amount >= currentPriceKes,
        serviceDisclosure:
          "Akubrecah public KRA PIN certificate retrieval & document processing service charge (not a claim that KRA charges KES 20).",
        issuedAt: tx.createdAt,
      };
    });

    return NextResponse.json({
      success: true,
      currentServicePriceKes: currentPriceKes,
      count: receipts.length,
      receipts,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to retrieve transaction history.' },
      { status: 500 }
    );
  }
}
