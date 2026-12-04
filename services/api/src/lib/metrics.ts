import type { NextFunction, Request, Response } from 'express';
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { config } from '../config.js';

export const registry = new Registry();
registry.setDefaultLabels({ service: config.serviceName, version: config.version });
collectDefaultMetrics({ register: registry, prefix: 'insurecore_' });

export const httpRequestsTotal = new Counter({
  name: 'insurecore_http_requests_total',
  help: 'HTTP requests by method, route and status',
  labelNames: ['method', 'route', 'status'],
  registers: [registry],
});

export const httpRequestDuration = new Histogram({
  name: 'insurecore_http_request_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

export const claimsSubmitted = new Counter({
  name: 'insurecore_claims_submitted_total',
  help: 'Claims submitted',
  registers: [registry],
});

export const claimDecisions = new Counter({
  name: 'insurecore_claim_decisions_total',
  help: 'Claim decisions by outcome',
  labelNames: ['decision'],
  registers: [registry],
});

export const settlementsTotal = new Counter({
  name: 'insurecore_settlements_total',
  help: 'Settlements by status',
  labelNames: ['status'],
  registers: [registry],
});

export const outboxFailures = new Counter({
  name: 'insurecore_outbox_failures_total',
  help: 'Outbox events that exhausted retries',
  registers: [registry],
});

export const premiumEngineFailures = new Counter({
  name: 'insurecore_premium_engine_failures_total',
  help: 'Premium engine calls that failed after retries',
  registers: [registry],
});

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const route = (req.route?.path as string | undefined) ?? req.path;
    const labels = {
      method: req.method,
      route: route.slice(0, 120),
      status: String(res.statusCode),
    };
    httpRequestsTotal.inc(labels);
    httpRequestDuration.observe(labels, Number(process.hrtime.bigint() - started) / 1e9);
  });
  next();
}

export async function metricsHandler(req: Request, res: Response): Promise<void> {
  const header = req.header('authorization');
  const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  const provided = bearer ?? (typeof req.query.token === 'string' ? req.query.token : undefined);
  if (config.metricsToken && provided !== config.metricsToken) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Metrics token required' } });
    return;
  }
  res.setHeader('content-type', registry.contentType);
  res.send(await registry.metrics());
}
