import { Router } from 'express';
import { z } from 'zod';
import { settlementCreateSchema, settlementExecuteSchema } from '@insurecore/shared';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { getPagination } from '../../lib/pagination.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validation.js';
import { auditContextFrom } from '../../lib/audit.js';
import { created, ok, paginated } from '../../lib/http.js';
import {
  createSettlement,
  executeSettlement,
  getSettlement,
  listSettlements,
} from './service.js';

export const settlementsRouter = Router();
settlementsRouter.use(authenticate);

const idParams = z.object({ id: z.uuid() });
const claimParams = z.object({ claimId: z.uuid() });

settlementsRouter.get(
  '/',
  requireRole('finance_officer', 'claims_officer', 'admin'),
  async (req, res) => {
    const pagination = getPagination(req);
    const query = parseQuery(
      req,
      z.object({ status: z.enum(['pending', 'processing', 'paid', 'failed', 'reversed']).optional() }),
    );
    const result = await listSettlements(req.auth!, {
      page: pagination.page,
      pageSize: pagination.pageSize,
      offset: pagination.offset,
      q: pagination.q,
      sort: pagination.sort,
      status: query.status,
    });
    return paginated(res, {
      data: result.items,
      total: result.total,
      page: pagination.page,
      pageSize: pagination.pageSize,
    });
  },
);

settlementsRouter.get('/:id', async (req, res) => {
  const { id } = parseParams(req, idParams);
  return ok(res, await getSettlement(req.auth!, id));
});

settlementsRouter.post(
  '/claims/:claimId',
  requireRole('finance_officer', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const { claimId } = parseParams(req, claimParams);
    const input = parseBody(req, settlementCreateSchema);
    const settlement = await createSettlement(
      req.auth!,
      claimId,
      input,
      req.header('idempotency-key') ?? null,
      auditContextFrom(req),
    );
    return created(res, settlement);
  },
);

settlementsRouter.post(
  '/:id/execute',
  requireRole('finance_officer', 'admin'),
  idempotency(),
  async (req, res) => {
    const { id } = parseParams(req, idParams);
    const input = parseBody(req, settlementExecuteSchema);
    const settlement = await executeSettlement(
      req.auth!,
      id,
      input,
      req.header('idempotency-key') ?? null,
      auditContextFrom(req),
    );
    return ok(res, settlement);
  },
);
