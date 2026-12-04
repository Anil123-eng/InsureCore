import { Router } from 'express';
import { z } from 'zod';
import {
  appealCreateSchema,
  appealDecisionSchema,
  claimAssessmentSchema,
  claimAssignSchema,
  claimCreateSchema,
  claimDecisionSchema,
  claimWithdrawSchema,
} from '@insurecore/shared';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { getPagination } from '../../lib/pagination.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validation.js';
import { auditContextFrom } from '../../lib/audit.js';
import { created, ok, paginated } from '../../lib/http.js';
import {
  assessClaim,
  assignClaim,
  createClaim,
  decideAppeal,
  decideClaim,
  getClaimDetail,
  getClaimTimeline,
  listClaims,
  submitAppeal,
  withdrawClaim,
} from './service.js';

export const claimsRouter = Router();

claimsRouter.use(authenticate);

const idParams = z.object({ id: z.uuid() });
const appealParams = z.object({ appealId: z.uuid() });

claimsRouter.get('/', async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({
      status: z
        .enum([
          'submitted',
          'completeness_check',
          'under_review',
          'info_requested',
          'approved',
          'partially_approved',
          'rejected',
          'appealing',
          'settled',
          'closed',
          'withdrawn',
        ])
        .optional(),
      unassigned: z.enum(['true', 'false']).optional(),
      assignedToMe: z.enum(['true', 'false']).optional(),
      productId: z.uuid().optional(),
    }),
  );
  const result = await listClaims(req.auth!, {
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
    q: pagination.q,
    sort: pagination.sort,
    status: query.status,
    unassigned: query.unassigned === 'true',
    assignedToMe: query.assignedToMe === 'true',
    productId: query.productId,
  });
  return paginated(res, {
    data: result.items,
    total: result.total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

claimsRouter.post(
  '/',
  requireRole('policyholder', 'agent', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const input = parseBody(req, claimCreateSchema);
    const claim = await createClaim(
      req.auth!,
      input,
      req.header('idempotency-key') ?? null,
      auditContextFrom(req),
      String(res.locals.requestId),
    );
    return created(res, claim);
  },
);

claimsRouter.get('/:id', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const claim = await getClaimDetail(req.auth!, id);
  return ok(res, claim);
});

claimsRouter.get('/:id/timeline', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const timeline = await getClaimTimeline(req.auth!, id);
  return ok(res, timeline);
});

claimsRouter.post('/:id/assign', requireRole('claims_officer', 'admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, claimAssignSchema);
  const claim = await assignClaim(req.auth!, id, input.officerId, input.note, auditContextFrom(req));
  return ok(res, claim);
});

claimsRouter.post('/:id/assess', requireRole('claims_officer', 'admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, claimAssessmentSchema);
  const assessment = await assessClaim(
    req.auth!,
    id,
    input,
    auditContextFrom(req),
    String(res.locals.requestId),
  );
  return created(res, assessment);
});

claimsRouter.post(
  '/:id/decision',
  requireRole('claims_officer', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const { id } = parseParams(req, idParams);
    const input = parseBody(req, claimDecisionSchema);
    const claim = await decideClaim(
      req.auth!,
      id,
      input,
      req.header('idempotency-key') ?? null,
      auditContextFrom(req),
    );
    return ok(res, claim);
  },
);

claimsRouter.post('/:id/appeal', requireRole('policyholder', 'agent', 'admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, appealCreateSchema);
  const claim = await submitAppeal(req.auth!, id, input.reason, auditContextFrom(req));
  return created(res, claim);
});

claimsRouter.post('/:id/withdraw', requireRole('policyholder', 'agent', 'admin'), async (req, res) => {
  const { id } = parseParams(req, idParams);
  const input = parseBody(req, claimWithdrawSchema);
  const claim = await withdrawClaim(req.auth!, id, input.reason, auditContextFrom(req));
  return ok(res, claim);
});

export const appealsRouter = Router();

appealsRouter.use(authenticate, requireRole('underwriter', 'admin'));

appealsRouter.post('/:appealId/decide', async (req, res) => {
  const { appealId } = parseParams(req, appealParams);
  const input = parseBody(req, appealDecisionSchema);
  const claim = await decideAppeal(req.auth!, appealId, input.outcome, input.notes, auditContextFrom(req));
  return ok(res, claim);
});
