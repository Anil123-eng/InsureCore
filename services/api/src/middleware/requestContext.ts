import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Guarantees every request has a correlation id even when pino-http is not in
 * the chain (e.g. isolated router tests) and exposes it downstream.
 */
export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const inbound = req.header('x-request-id');
  const id =
    typeof req.id === 'string' && req.id.length > 0
      ? req.id
      : inbound && inbound.length <= 100
        ? inbound
        : randomUUID();
  req.id = id;
  res.locals.requestId = id;
  res.setHeader('x-request-id', id);
  next();
}
