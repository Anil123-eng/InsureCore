import Redis from 'ioredis';
import { config } from '../config.js';
import { logger } from './logger.js';

let client: Redis | null = null;
let initialised = false;

export function getRedis(): Redis | null {
  return client;
}

/**
 * Cache and rate-limit connection. Failure is non-fatal: the platform keeps
 * serving from PostgreSQL and logs a degraded-health signal.
 */
export async function initRedis(): Promise<void> {
  if (initialised) return;
  initialised = true;
  if (!config.redisEnabled) {
    logger.warn('Redis disabled by configuration; cache and distributed limits are off');
    return;
  }
  const candidate = new Redis(config.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    connectTimeout: 3000,
    retryStrategy: (times) => (times > 10 ? null : Math.min(times * 200, 2000)),
  });
  candidate.on('error', (error) => {
    logger.warn({ err: error.message }, 'Redis connection error');
  });
  candidate.on('ready', () => logger.info('Redis connection ready'));
  try {
    await candidate.connect();
    client = candidate;
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : error }, 'Redis unavailable; continuing degraded');
    candidate.disconnect();
    client = null;
  }
}

/** Dedicated connection for BullMQ (it requires maxRetriesPerRequest = null). */
export function createBullConnection(): Redis | null {
  if (!config.redisEnabled) return null;
  return new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 250, 5000),
  });
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!client) return null;
  try {
    const raw = await client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch (error) {
    logger.debug({ err: error, key }, 'Cache read failed');
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  if (!client) return;
  try {
    await client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch (error) {
    logger.debug({ err: error, key }, 'Cache write failed');
  }
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (!client || keys.length === 0) return;
  try {
    await client.del(...keys);
  } catch (error) {
    logger.debug({ err: error, keys }, 'Cache delete failed');
  }
}

export async function cacheDeletePrefix(prefix: string): Promise<void> {
  if (!client) return;
  try {
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length > 0) await client.del(...keys);
    } while (cursor !== '0');
  } catch (error) {
    logger.debug({ err: error, prefix }, 'Cache prefix delete failed');
  }
}

export async function redisHealth(): Promise<{ status: 'ok' | 'degraded'; latencyMs: number; detail?: string }> {
  if (!client) return { status: 'degraded', latencyMs: 0, detail: 'not connected' };
  const started = performance.now();
  try {
    await client.ping();
    return { status: 'ok', latencyMs: Math.round(performance.now() - started) };
  } catch (error) {
    return {
      status: 'degraded',
      latencyMs: Math.round(performance.now() - started),
      detail: error instanceof Error ? error.message : 'unknown error',
    };
  }
}

export async function closeRedis(): Promise<void> {
  if (client) {
    client.disconnect();
    client = null;
  }
}
