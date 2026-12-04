import type { NextFunction, Request, Response } from 'express';
import { clientIp } from '../lib/http.js';
import { getRedis } from '../lib/redis.js';
import { RateLimitError } from '../lib/errors.js';

interface Bucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, Bucket>();
let lastSweep = Date.now();

function sweep(now: number): void {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of memoryBuckets) {
    if (bucket.resetAt <= now) memoryBuckets.delete(key);
  }
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  scope: string;
  /** Include the authenticated user id when available, otherwise use IP. */
  perUser?: boolean;
}

/**
 * Fixed-window limiter. Uses Redis when available so limits are shared across
 * replicas, and falls back to a process-local map (documented trade-off).
 */
export function rateLimit(options: RateLimitOptions) {
  return async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    const identity = options.perUser && req.auth ? req.auth.userId : (clientIp(req) ?? 'unknown');
    const windowIndex = Math.floor(Date.now() / options.windowMs);
    const key = `rl:${options.scope}:${identity}:${windowIndex}`;
    const redis = getRedis();

    let count = 0;
    let ttlSeconds = Math.ceil(options.windowMs / 1000);

    if (redis) {
      try {
        count = await redis.incr(key);
        if (count === 1) await redis.expire(key, ttlSeconds);
        const ttl = await redis.ttl(key);
        ttlSeconds = ttl > 0 ? ttl : ttlSeconds;
      } catch {
        count = 0;
        redis.disconnect();
      }
    }

    if (!redis) {
      const now = Date.now();
      sweep(now);
      const existing = memoryBuckets.get(key);
      if (!existing || existing.resetAt <= now) {
        memoryBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
        count = 1;
      } else {
        existing.count += 1;
        count = existing.count;
        ttlSeconds = Math.ceil((existing.resetAt - now) / 1000);
      }
    }

    res.setHeader('x-ratelimit-limit', String(options.max));
    res.setHeader('x-ratelimit-remaining', String(Math.max(0, options.max - count)));
    res.setHeader('x-ratelimit-reset', String(Math.max(1, ttlSeconds)));

    if (count > options.max) {
      res.setHeader('retry-after', String(Math.max(1, ttlSeconds)));
      throw new RateLimitError(Math.max(1, ttlSeconds));
    }
    next();
  };
}
