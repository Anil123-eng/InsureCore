import { Router } from 'express';
import { z } from 'zod';
import { quoteDeclineSchema, quoteRequestSchema } from '@insurecore/shared';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { getPagination } from '../../lib/pagination.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validation.js';
import { auditContextFrom } from '../../lib/audit.js';
import { created, ok, paginated } from '../../lib/http.js';
import { acceptQuote, createQuote, declineQuote, getQuote, listQuotes } from './service.js';

export const quotesRouter = Router();

quotesRouter.use(authenticate);

const idParams = z.object({ id: z.uuid() });

quotesRouter.get('/', async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({
      status: z.enum(['draft', 'quoted', 'accepted', 'declined', 'expired']).optional(),
      productId: z.uuid().optional(),
    }),
  );
  const result = await listQuotes(req.auth!, {
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
    q: pagination.q,
    sort: pagination.sort,
    status: query.status,
    productId: query.productId,
  });
  return paginated(res, {
    data: result.items,
    total: result.total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

quotesRouter.post(
  '/',
  requireRole('policyholder', 'agent', 'underwriter', 'admin'),
  idempotency(),
  async (req, res) => {
    const input = parseBody(req, quoteRequestSchema);
    const quote = await createQuote(req.auth!, input, auditContextFrom(req), String(res.locals.requestId));
    return created(res, quote);
  },
);

quotesRouter.get('/:id', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const quote = await getQuote(req.auth!, id);
  return ok(res, quote);
});

quotesRouter.post(
  '/:id/accept',
  requireRole('policyholder', 'agent', 'underwriter', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const { id } = parseParams(req, idParams);
    const policy = await acceptQuote(req.auth!, id, auditContextFrom(req));
    return created(res, policy);
  },
);

quotesRouter.post('/:id/decline', requireRole('policyholder', 'agent', 'underwriter', 'admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, quoteDeclineSchema);
  const quote = await declineQuote(req.auth!, id, input.reason, auditContextFrom(req));
  return ok(res, quote);
});
