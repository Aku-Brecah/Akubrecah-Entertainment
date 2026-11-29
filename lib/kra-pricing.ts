/**
 * Product B — Dynamic Public KRA Certificate Service Fee Configuration
 * Default ordinary customer price: KES 20 per certificate download.
 * Configurable from kra-admin.akubrecah.com (stored in app_settings).
 *
 * Explicit statutory notice:
 * This is Akubrecah's service charge for retrieval & document processing,
 * NOT a claim that KRA charges KES 20.
 */

import prisma from '@/lib/prisma';

export const KRA_PRICING_SETTING_KEY = 'kra_public_certificate_price_kes';
export const DEFAULT_KRA_CERTIFICATE_PRICE_KES = 20;

let cachedPriceKes: number | null = null;
let cachedAtMs = 0;
const CACHE_TTL_MS = 30_000;

export async function getPublicKraCertificatePriceKes(): Promise<number> {
  const now = Date.now();
  if (cachedPriceKes !== null && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedPriceKes;
  }

  const envFallback = Number(process.env.MPESA_DOWNLOAD_FEE_KES || DEFAULT_KRA_CERTIFICATE_PRICE_KES);
  const safeDefault = Number.isFinite(envFallback) && envFallback > 0 ? envFallback : DEFAULT_KRA_CERTIFICATE_PRICE_KES;

  try {
    const db = prisma as any;
    const setting = await db.app_settings?.findUnique({
      where: { setting_key: KRA_PRICING_SETTING_KEY },
    });
    const configured = Number((setting?.value as any)?.priceKes);
    if (Number.isFinite(configured) && configured >= 1 && configured <= 10000) {
      cachedPriceKes = configured;
      cachedAtMs = now;
      return configured;
    }
  } catch {
    // Fallback to env/default when DB is offline
  }

  cachedPriceKes = safeDefault;
  cachedAtMs = now;
  return safeDefault;
}

export async function setPublicKraCertificatePriceKes(
  newPriceKes: number,
  updatedByEmail: string
): Promise<{ priceKes: number; updatedAt: string }> {
  const cleanPrice = Math.round(Number(newPriceKes));
  if (!Number.isFinite(cleanPrice) || cleanPrice < 1 || cleanPrice > 10000) {
    throw new Error('Certificate service price must be between KES 1 and KES 10,000.');
  }

  const nowIso = new Date().toISOString();
  const db = prisma as any;
  await db.app_settings?.upsert({
    where: { setting_key: KRA_PRICING_SETTING_KEY },
    update: {
      category: 'kra_pricing',
      value: {
        priceKes: cleanPrice,
        currency: 'KES',
        disclosure: 'Akubrecah public retrieval & document processing service fee (not a KRA statutory fee).',
        updatedBy: updatedByEmail,
        updatedAt: nowIso,
      },
      updated_at: new Date(),
    },
    create: {
      id: KRA_PRICING_SETTING_KEY,
      category: 'kra_pricing',
      setting_key: KRA_PRICING_SETTING_KEY,
      value: {
        priceKes: cleanPrice,
        currency: 'KES',
        disclosure: 'Akubrecah public retrieval & document processing service fee (not a KRA statutory fee).',
        updatedBy: updatedByEmail,
        updatedAt: nowIso,
      },
      updated_at: new Date(),
    },
  });

  cachedPriceKes = cleanPrice;
  cachedAtMs = Date.now();
  return { priceKes: cleanPrice, updatedAt: nowIso };
}
