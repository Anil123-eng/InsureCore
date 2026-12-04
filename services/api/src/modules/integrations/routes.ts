import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { identityVerifySchema, webhookEventSchema } from '@insurecore/shared';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { parseBody, parseQuery } from '../../lib/validation.js';
import { auditContextFrom, auditContextForService } from '../../lib/audit.js';
import { created, ok, paginated } from '../../lib/http.js';
import { getPagination } from '../../lib/pagination.js';
import { queryMany, queryOne } from '../../db/pool.js';
import { safeEqualHex } from '../../lib/crypto.js';
import { logger } from '../../lib/logger.js';
import { mapNotification, type NotificationRow } from '../../lib/serializers.js';
import { verifyIdentity } from './service.js';
import { applyPaymentWebhook } from '../settlements/service.js';
import { paymentWebhookSignature } from '../../services/integrations/paymentProvider.js';

export const integrationsRouter = Router();
integrationsRouter.use(authenticate);

integrationsRouter.post(
  '/identity/verify',
  requireRole('policyholder', 'agent', 'underwriter', 'admin'),
  idempotency(),
  async (req, res) => {
    const input = parseBody(req, identityVerifySchema);
    const result = await verifyIdentity(
      req.auth!,
      input.customerId,
      input.documentNumber,
      auditContextFrom(req),
    );
    return created(res, result);
  },
);

integrationsRouter.get(
  '/notifications',
  requireRole('agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin'),
  async (req, res) => {
    const pagination = getPagination(req);
    const query = parseQuery(
      req,
      z.object({
        status: z.enum(['queued', 'sent', 'failed']).optional(),
        channel: z.enum(['email', 'sms']).optional(),
      }),
    );
    const conditions: string[] = [];
    const params: unknown[] = [];
    let index = 1;
    if (query.status) {
      conditions.push(`status = $${index++}`);
      params.push(query.status);
    }
    if (query.channel) {
      conditions.push(`channel = $${index++}`);
      params.push(query.channel);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const total = await queryOne<{ total: number }>(
      `SELECT count(*)::int AS total FROM notifications ${where}`,
      params,
    );
    const rows = await queryMany<NotificationRow>(
      `SELECT * FROM notifications ${where} ORDER BY created_at DESC
        LIMIT $${index++} OFFSET $${index++}`,
      [...params, pagination.pageSize, pagination.offset],
    );
    return paginated(res, {
      data: rows.map(mapNotification),
      total: total?.total ?? 0,
      page: pagination.page,
      pageSize: pagination.pageSize,
    });
  },
);

/** Sandbox webhook receiver. Mounted with raw-body access in app.ts. */
export async function paymentWebhookHandler(req: Request, res: Response): Promise<Response> {
  const timestamp = req.header('x-insurecore-timestamp');
  const signature = req.header('x-insurecore-signature');
  const rawBody: Buffer | undefined = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!timestamp || !signature || !rawBody) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing webhook signature' } });
  }
  const ageSeconds = Math.abs(Date.now() - Number(timestamp)) / 1000;
  if (!Number.isFinite(ageSeconds) || ageSeconds > 300) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Webhook timestamp is outside the tolerance' } });
  }
  const expected = paymentWebhookSignature(rawBody, timestamp);
  if (!safeEqualHex(expected, signature)) {
    logger.warn({ ip: req.ip }, 'Rejected payment webhook with invalid signature');
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid webhook signature' } });
  }

  const parsed = webhookEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Invalid webhook payload', requestId: res.locals.requestId },
    });
  }

  const result = await applyPaymentWebhook(parsed.data, auditContextForService(null));
  return res.status(result.applied ? 200 : 200).json({
    data: { received: true, ...result },
    meta: { requestId: res.locals.requestId },
  });
}
