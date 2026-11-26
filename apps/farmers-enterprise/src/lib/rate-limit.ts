import crypto from 'crypto';
import Redis from 'ioredis';
import type { NextRequest } from 'next/server';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetAtEpochSec: number;
}

interface MemoryBucket {
  timestamps: number[];
}

const memoryBuckets = new Map<string, MemoryBucket>();
const MAX_MEMORY_BUCKETS = 5000;

let redisClient: Redis | null | undefined;

function getRedis(): Redis | null {
  if (redisClient !== undefined) return redisClient;
  const url = process.env.FARMERS_REDIS_URL?.trim();
  if (!url || process.env.NODE_ENV === 'test') {
    redisClient = null;
    return null;
  }
  try {
    const client = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      connectTimeout: 1500,
    });
    client.on('error', () => {
      // Fallback to bounded memory store on Redis outage
    });
    redisClient = client;
    return client;
  } catch {
    redisClient = null;
    return null;
  }
}

export function extractClientIp(req: NextRequest): string {
  const proxySecret = process.env.INTERNAL_PROXY_SECRET?.trim();
  const headerSecret = req.headers.get('x-internal-proxy-secret') || '';

  const trustProxyHeaders =
    process.env.NODE_ENV !== 'production' ||
    (typeof proxySecret === 'string' &&
      proxySecret.length > 0 &&
      headerSecret.length === proxySecret.length &&
      crypto.timingSafeEqual(Buffer.from(headerSecret), Buffer.from(proxySecret)));

  if (trustProxyHeaders) {
    const xRealIp = req.headers.get('x-real-ip')?.trim();
    if (xRealIp) return xRealIp;
    const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (xff) return xff;
  }

  return 'untrusted-origin';
}

export async function checkEnterpriseRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const nowMs = Date.now();
  const windowMs = params.windowSeconds * 1000;
  const resetAtEpochSec = Math.ceil((nowMs + windowMs) / 1000);

  const redis = getRedis();
  if (redis) {
    try {
      const redisKey = `farmers_rl:${params.key}`;
      const multi = redis.multi();
      multi.zremrangebyscore(redisKey, 0, nowMs - windowMs);
      multi.zadd(redisKey, nowMs, `${nowMs}:${crypto.randomBytes(4).toString('hex')}`);
      multi.zcard(redisKey);
      multi.expire(redisKey, params.windowSeconds + 1);
      const results = await multi.exec();
      const count = Number(results?.[2]?.[1] ?? 1);
      return {
        allowed: count <= params.limit,
        remaining: Math.max(0, params.limit - count),
        limit: params.limit,
        resetAtEpochSec,
      };
    } catch {
      // Fall through to in-memory limiter
    }
  }

  if (memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
    const oldestKey = memoryBuckets.keys().next().value;
    if (oldestKey) memoryBuckets.delete(oldestKey);
  }

  const bucket = memoryBuckets.get(params.key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > nowMs - windowMs);
  bucket.timestamps.push(nowMs);
  memoryBuckets.set(params.key, bucket);

  const count = bucket.timestamps.length;
  return {
    allowed: count <= params.limit,
    remaining: Math.max(0, params.limit - count),
    limit: params.limit,
    resetAtEpochSec,
  };
}

export function resetRateLimitsForTests(): void {
  memoryBuckets.clear();
}
