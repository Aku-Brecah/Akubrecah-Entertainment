/**
 * Shared taxpayer lookup helper for Product B Enterprise Partner M2M endpoints.
 * Resolves via live KRA engine (lib/kra-api) with read-only kra_pin_cache fallback.
 */

import prisma from '@/lib/prisma';
import {
  fetchTaxpayerById,
  fetchTaxpayerByPin,
  type TaxpayerProfile,
} from '@/lib/kra-api';

export interface EnterpriseTaxpayerLookupResult {
  found: boolean;
  profile: TaxpayerProfile | null;
  source: 'live_api' | 'itax_live' | 'gateway_cached' | 'not_found';
}

export async function resolveEnterpriseTaxpayerLookup(params: {
  pin?: string;
  nationalId?: string;
}): Promise<EnterpriseTaxpayerLookupResult> {
  const cleanPin = params.pin ? params.pin.trim().toUpperCase() : '';
  const cleanId = params.nationalId ? params.nationalId.trim() : '';

  if (cleanPin) {
    try {
      const profile = await fetchTaxpayerByPin(cleanPin, 'auto');
      return { found: true, profile, source: profile.source };
    } catch {
      // Fall through to persistent kra_pin_cache
    }

    try {
      const cached = await prisma.kra_pin_cache.findUnique({ where: { pin: cleanPin } });
      if (cached) {
        return {
          found: true,
          source: 'gateway_cached',
          profile: {
            pin: cached.pin,
            taxpayerName: cached.name,
            status: 'Active',
            idNumber: cached.id_number || undefined,
            registrationDate: cached.registered_date || undefined,
            station: cached.station || undefined,
            county: cached.county || undefined,
            town: cached.city || undefined,
            district: cached.district || undefined,
            taxArea: cached.tax_area || undefined,
            obligations: [],
            source: 'gateway_cached',
          },
        };
      }
    } catch {
      // DB cache unavailable
    }

    return { found: false, profile: null, source: 'not_found' };
  }

  if (cleanId) {
    try {
      const profile = await fetchTaxpayerById(cleanId, 'auto');
      return { found: true, profile, source: profile.source };
    } catch {
      // Fall through to persistent kra_pin_cache
    }

    try {
      const cached = await prisma.kra_pin_cache.findFirst({ where: { id_number: cleanId } });
      if (cached) {
        return {
          found: true,
          source: 'gateway_cached',
          profile: {
            pin: cached.pin,
            taxpayerName: cached.name,
            status: 'Active',
            idNumber: cached.id_number || undefined,
            registrationDate: cached.registered_date || undefined,
            station: cached.station || undefined,
            county: cached.county || undefined,
            town: cached.city || undefined,
            district: cached.district || undefined,
            taxArea: cached.tax_area || undefined,
            obligations: [],
            source: 'gateway_cached',
          },
        };
      }
    } catch {
      // DB cache unavailable
    }
  }

  return { found: false, profile: null, source: 'not_found' };
}
