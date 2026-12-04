import { Router } from 'express';
import { z } from 'zod';
import {
  productCreateSchema,
  productUpdateSchema,
  ratingRuleApprovalSchema,
  ratingRuleSchema,
} from '@insurecore/shared';
import { parseBody, parseParams, parseQuery } from '../../lib/validation.js';
import { created, ok, paginated } from '../../lib/http.js';
import { auditContextFrom } from '../../lib/audit.js';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { getPagination } from '../../lib/pagination.js';
import {
  approveRatingRule,
  createProduct,
  createRatingRule,
  getProduct,
  listProducts,
  listRatingRules,
  updateProduct,
} from './service.js';

export const productsRouter = Router();

productsRouter.use(authenticate);

const idParams = z.object({ id: z.uuid() });
const ruleParams = z.object({ ruleId: z.uuid() });
const listQuery = z.object({
  includeAll: z.enum(['true', 'false']).optional(),
  status: z.string().max(30).optional(),
  lineOfBusiness: z.string().max(30).optional(),
});

productsRouter.get('/', async (req, res) => {
  const pagination = getPagination(req);
  const filters = parseQuery(req, listQuery);
  const staff = req.auth!.role !== 'policyholder';
  const includeAll = staff && filters.includeAll === 'true';
  const result = await listProducts({
    includeAll,
    search: pagination.q,
    status: filters.status,
    lineOfBusiness: filters.lineOfBusiness,
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
    sort: pagination.sort,
  });
  return paginated(res, { data: result.items, total: result.total, page: pagination.page, pageSize: pagination.pageSize });
});

productsRouter.post(
  '/',
  requireRole('admin'),
  idempotency(),
  async (req, res) => {
    const input = parseBody(req, productCreateSchema);
    const product = await createProduct(input, auditContextFrom(req));
    return created(res, product);
  },
);

productsRouter.get('/:id', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const staff = req.auth!.role !== 'policyholder';
  const product = await getProduct(id, staff);
  return ok(res, product);
});

productsRouter.patch('/:id', requireRole('admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, productUpdateSchema);
  const product = await updateProduct(id, input, auditContextFrom(req));
  return ok(res, product);
});

productsRouter.get('/:id/rating-rules', requireRole('underwriter', 'admin', 'agent'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const pagination = getPagination(req);
  const result = await listRatingRules({
    productId: id,
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
  });
  return paginated(res, {
    data: result.items,
    total: result.total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

productsRouter.post('/:id/rating-rules', requireRole('underwriter', 'admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, ratingRuleSchema);
  const rule = await createRatingRule(id, input, auditContextFrom(req), req.auth!.userId);
  return created(res, rule);
});

export const ratingRulesRouter = Router();

ratingRulesRouter.use(authenticate, requireRole('underwriter', 'admin'));

ratingRulesRouter.get('/', async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({ productId: z.uuid().optional(), status: z.enum(['draft', 'approved', 'retired']).optional() }),
  );
  const result = await listRatingRules({
    productId: query.productId,
    status: query.status,
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
  });
  return paginated(res, {
    data: result.items,
    total: result.total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

ratingRulesRouter.post('/:ruleId/approve', async (req, res) => {
  const { ruleId } = parseParams(req, ruleParams);
  const input = parseBody(req, ratingRuleApprovalSchema);
  const rule = await approveRatingRule(
    ruleId,
    input.approvalNote,
    req.auth!.userId,
    req.auth!.role,
    auditContextFrom(req),
  );
  return ok(res, rule);
});
