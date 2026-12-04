import { Router } from 'express';
import type { HealthStatus } from '@insurecore/shared';
import { config } from '../../config.js';
import { ok } from '../../lib/http.js';
import { databaseHealth } from '../../db/pool.js';
import { redisHealth } from '../../lib/redis.js';

const startedAt = Date.now();

async function engineHealth(): Promise<{ status: 'ok' | 'degraded'; latencyMs?: number; detail?: string }> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(`${config.premiumEngineUrl.replace(/\/$/, '')}/healthz`, {
      signal: controller.signal,
    });
    return response.ok
      ? { status: 'ok', latencyMs: Math.round(performance.now() - started) }
      : { status: 'degraded', latencyMs: Math.round(performance.now() - started), detail: `HTTP ${response.status}` };
  } catch {
    return { status: 'degraded', latencyMs: Math.round(performance.now() - started), detail: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

export const healthRouter = Router();

healthRouter.get('/live', (_req, res) => res.status(200).json({ status: 'ok' }));

healthRouter.get('/ready', async (_req, res) => {
  const [database, redis, engine] = await Promise.all([databaseHealth(), redisHealth(), engineHealth()]);
  const status: HealthStatus['status'] =
    database.status === 'ok' ? (redis.status === 'ok' && engine.status === 'ok' ? 'ok' : 'degraded') : 'down';
  const body: HealthStatus = {
    status,
    service: config.serviceName,
    version: config.version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    checks: { database, redis, premiumEngine: engine },
  };
  res.status(status === 'down' ? 503 : 200).json({ data: body, meta: { requestId: String(res.locals.requestId ?? '') } });
});

healthRouter.get('/', async (_req, res) => {
  const [database, redis, engine] = await Promise.all([databaseHealth(), redisHealth(), engineHealth()]);
  const status: HealthStatus['status'] =
    database.status === 'ok' ? (redis.status === 'ok' && engine.status === 'ok' ? 'ok' : 'degraded') : 'down';
  return ok(res, {
    status,
    service: config.serviceName,
    version: config.version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    checks: { database, redis, premiumEngine: engine },
  } satisfies HealthStatus);
});
