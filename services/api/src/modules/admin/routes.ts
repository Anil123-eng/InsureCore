import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { getPagination } from '../../lib/pagination.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validation.js';
import { auditContextFrom } from '../../lib/audit.js';
import { ok, paginated } from '../../lib/http.js';
import {
  analytics,
  listAuditEntries,
  listUsers,
  updateUserAccess,
  verifyAudit,
} from './service.js';

export const adminRouter = Router();
adminRouter.use(authenticate, requireRole('admin'));

adminRouter.get('/users', async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({
      role: z
        .enum(['policyholder', 'agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin'])
        .optional(),
      status: z.enum(['active', 'suspended', 'disabled']).optional(),
    }),
  );
  const result = await listUsers({
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
    q: pagination.q,
    sort: pagination.sort,
    role: query.role,
    status: query.status,
  });
  return paginated(res, {
    data: result.items,
    total: result.total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

adminRouter.patch(
  '/users/:id/access',
  idempotency(),
  async (req, res) => {
    const { id } = parseParams(req, z.object({ id: z.uuid() }));
    const input = parseBody(
      req,
      z
        .object({
          status: z.enum(['active', 'suspended', 'disabled']).optional(),
          role: z
            .enum(['policyholder', 'agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin'])
            .optional(),
        })
        .refine((value) => value.status !== undefined || value.role !== undefined, 'Provide a change'),
    );
    return ok(res, await updateUserAccess(req.auth!, id, input, auditContextFrom(req)));
  },
);

adminRouter.get('/audit', async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({ action: z.string().trim().max(80).optional(), entityType: z.string().trim().max(60).optional(), entityId: z.string().trim().max(120).optional() }),
  );
  const result = await listAuditEntries({
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
    action: query.action,
    entityType: query.entityType,
    entityId: query.entityId,
  });
  return paginated(res, {
    data: result.items,
    total: result.total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

adminRouter.get('/audit/verify', async (_req, res) => ok(res, await verifyAudit()));

adminRouter.get('/analytics/summary', async (req, res) => {
  const query = parseQuery(
    req,
    z.object({ dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  );
  return ok(res, await analytics.summary(query, String(res.locals.requestId)));
});

adminRouter.get('/analytics/breakdown', async (req, res) => {
  const query = parseQuery(
    req,
    z.object({
      dimension: z.enum(['status', 'claim_type', 'product', 'line_of_business', 'region']).optional(),
      dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  );
  return ok(res, await analytics.breakdown(query, String(res.locals.requestId)));
});

adminRouter.get('/analytics/expiring-policies', async (req, res) => {
  const query = parseQuery(req, z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }));
  return ok(res, await analytics.expiringPolicies(query, String(res.locals.requestId)));
});

adminRouter.get('/analytics/fraud-signals', async (req, res) => {
  const query = parseQuery(
    req,
    z.object({
      minimumClaims: z.coerce.number().int().min(2).max(50).default(3),
      dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  );
  return ok(res, await analytics.fraudSignals(query, String(res.locals.requestId)));
});
