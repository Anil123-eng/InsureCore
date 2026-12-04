import { Router } from 'express';
import { z } from 'zod';
import { customerCreateSchema, customerUpdateSchema } from '@insurecore/shared';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { getPagination } from '../../lib/pagination.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validation.js';
import { auditContextFrom } from '../../lib/audit.js';
import { created, ok, paginated } from '../../lib/http.js';
import {
  createCustomer,
  getCustomer,
  getMyCustomer,
  listCustomers,
  revealCustomerPii,
  updateCustomer,
} from './service.js';

export const customersRouter = Router();

customersRouter.use(authenticate);

const idParams = z.object({ id: z.uuid() });

customersRouter.get('/me', requireRole('policyholder'), async (req, res) => {
  const customer = await getMyCustomer(req.auth!);
  return ok(res, customer);
});

customersRouter.get(
  '/',
  requireRole('agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin'),
  async (req, res) => {
    const pagination = getPagination(req);
    const query = parseQuery(
      req,
      z.object({ kycStatus: z.enum(['unverified', 'pending', 'verified', 'failed']).optional() }),
    );
    const result = await listCustomers(req.auth!, {
      page: pagination.page,
      pageSize: pagination.pageSize,
      offset: pagination.offset,
      q: pagination.q,
      sort: pagination.sort,
      kycStatus: query.kycStatus,
    });
    return paginated(res, {
      data: result.items,
      total: result.total,
      page: pagination.page,
      pageSize: pagination.pageSize,
    });
  },
);

customersRouter.post(
  '/',
  requireRole('agent', 'admin'),
  idempotency(),
  async (req, res) => {
    const input = parseBody(req, customerCreateSchema);
    const customer = await createCustomer(req.auth!, input, auditContextFrom(req));
    return created(res, customer);
  },
);

customersRouter.get('/:id', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const customer = await getCustomer(req.auth!, id);
  return ok(res, customer);
});

customersRouter.patch('/:id', requireRole('agent', 'admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, customerUpdateSchema);
  const customer = await updateCustomer(req.auth!, id, input, auditContextFrom(req));
  return ok(res, customer);
});

customersRouter.post('/:id/reveal', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const result = await revealCustomerPii(req.auth!, id, auditContextFrom(req));
  return ok(res, result);
});
