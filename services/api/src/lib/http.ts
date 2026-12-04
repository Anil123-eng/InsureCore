import type { Request, Response } from 'express';
import type { ApiMeta } from '@insurecore/shared';

export function getRequestId(res: Response): string {
  return String(res.locals.requestId ?? 'unknown');
}

export function meta(res: Response, extra: Omit<ApiMeta, 'requestId'> = {}): ApiMeta {
  return { requestId: getRequestId(res), ...extra };
}

export function ok<T>(res: Response, data: T, extra: Omit<ApiMeta, 'requestId'> = {}): Response {
  return res.status(200).json({ data, meta: meta(res, extra) });
}

export function created<T>(res: Response, data: T, extra: Omit<ApiMeta, 'requestId'> = {}): Response {
  return res.status(201).json({ data, meta: meta(res, extra) });
}

export function accepted<T>(res: Response, data: T, extra: Omit<ApiMeta, 'requestId'> = {}): Response {
  return res.status(202).json({ data, meta: meta(res, extra) });
}

export function noContent(res: Response): Response {
  return res.status(204).send();
}

export interface PaginatedPayload<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function paginated<T>(res: Response, payload: PaginatedPayload<T>): Response {
  const totalPages = Math.max(1, Math.ceil(payload.total / payload.pageSize));
  return res.status(200).json({
    data: payload.data,
    meta: meta(res, {
      page: payload.page,
      pageSize: payload.pageSize,
      total: payload.total,
      totalPages,
    }),
  });
}

export function parseInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'string' ? Number.parseInt(value, 10) : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

export function clientIp(req: Request): string | null {
  return req.ip ?? req.socket.remoteAddress ?? null;
}

export function userAgent(req: Request): string | null {
  return req.header('user-agent')?.slice(0, 400) ?? null;
}
