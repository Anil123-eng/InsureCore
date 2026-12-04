import { z } from 'zod';
import { config } from '../config.js';
import { DependencyError, ValidationError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export interface AnalyticsQuery {
  [key: string]: string | number | boolean | undefined;
}

/**
 * Read-only analytics gateway. The Node API authenticates and authorises the
 * caller, then forwards the request to the Python service using the internal
 * service token. The Python side runs in a READ ONLY transaction with a
 * statement timeout and only executes whitelisted SQL.
 */
export async function analyticsGet<T>(
  path: string,
  query: AnalyticsQuery,
  schema: z.ZodType<T>,
  requestId?: string,
): Promise<T> {
  const url = new URL(path.replace(/^\//, ''), `${config.analyticsUrl.replace(/\/$/, '')}/`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.analyticsTimeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'x-internal-token': config.internalServiceToken,
        ...(requestId ? { 'x-request-id': requestId } : {}),
      },
      signal: controller.signal,
    });

    if (response.status === 422) {
      const payload = (await response.json().catch(() => null)) as { detail?: unknown } | null;
      throw new ValidationError('The analytics service rejected the query', payload?.detail as never);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      logger.warn({ path, status: response.status }, 'Analytics request failed');
      throw new DependencyError('analytics', { status: response.status, detail: text.slice(0, 200) });
    }

    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) {
      logger.error({ path }, 'Analytics response failed schema validation');
      throw new DependencyError('analytics', { reason: 'invalid_response' });
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DependencyError) throw error;
    logger.warn(
      { path, err: error instanceof Error ? error.message : error },
      'Analytics request could not be completed',
    );
    throw new DependencyError('analytics', { reason: 'unreachable' });
  } finally {
    clearTimeout(timer);
  }
}

export const analyticsSummarySchema = z.object({
  dateFrom: z.string(),
  dateTo: z.string(),
  claims: z.object({
    total: z.number(),
    open: z.number(),
    approved: z.number(),
    rejected: z.number(),
    settled: z.number(),
    claimedAmount: z.string(),
    approvedAmount: z.string(),
    paidAmount: z.string(),
    averageDecisionDays: z.number().nullable().optional(),
  }),
  policies: z.object({
    active: z.number(),
    expiringSoon: z.number(),
    cancelled: z.number(),
    writtenPremium: z.string(),
  }),
  settlements: z.object({
    pending: z.number(),
    paid: z.number(),
    failed: z.number(),
    pendingAmount: z.string(),
    paidAmount: z.string(),
  }),
});
export type AnalyticsSummary = z.infer<typeof analyticsSummarySchema>;

export const analyticsBreakdownSchema = z.object({
  dimension: z.string(),
  dateFrom: z.string(),
  dateTo: z.string(),
  rows: z.array(z.record(z.string(), z.unknown())),
});

export const analyticsExpiringSchema = z.object({
  days: z.number(),
  rows: z.array(z.record(z.string(), z.unknown())),
});

export const analyticsFraudSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())),
});
