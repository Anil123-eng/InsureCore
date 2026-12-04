import { Router } from 'express';
import { z } from 'zod';
import {
  endorsementCreateSchema,
  endorsementDecisionSchema,
  policyCancelSchema,
  renewalCreateSchema,
} from '@insurecore/shared';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { idempotency } from '../../middleware/idempotency.js';
import { getPagination } from '../../lib/pagination.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validation.js';
import { auditContextFrom } from '../../lib/audit.js';
import { created, ok, paginated } from '../../lib/http.js';
import { queryMany, queryOne } from '../../db/pool.js';
import { NotFoundError } from '../../lib/errors.js';
import {
  mapEndorsement,
  mapRenewal,
  type EndorsementRow,
  type RenewalRow,
} from '../../lib/serializers.js';
import {
  acceptRenewal,
  cancelPolicy,
  createEndorsement,
  createRenewal,
  decideEndorsement,
  getPolicyDetail,
  listPolicies,
} from './service.js';

export const policiesRouter = Router();
policiesRouter.use(authenticate);

const idParams = z.object({ id: z.uuid() });
const endorsementParams = z.object({ endorsementId: z.uuid() });
const renewalParams = z.object({ renewalId: z.uuid() });

policiesRouter.get('/', async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({
      status: z.enum(['pending', 'active', 'expired', 'cancelled', 'lapsed']).optional(),
      expiringSoon: z.enum(['true', 'false']).optional(),
    }),
  );
  const result = await listPolicies(req.auth!, {
    page: pagination.page,
    pageSize: pagination.pageSize,
    offset: pagination.offset,
    q: pagination.q,
    sort: pagination.sort,
    status: query.status,
    expiringSoon: query.expiringSoon === 'true',
  });
  return paginated(res, {
    data: result.items,
    total: result.total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

policiesRouter.get('/:id', async (req, res) => {
  const { id } = parseParams(req, idParams);
  return ok(res, await getPolicyDetail(req.auth!, id));
});

policiesRouter.post(
  '/:id/cancel',
  requireRole('policyholder', 'agent', 'underwriter', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const { id } = parseParams(req, idParams);
    const input = parseBody(req, policyCancelSchema);
    const policy = await cancelPolicy(req.auth!, id, input.reason, auditContextFrom(req));
    return ok(res, policy);
  },
);

policiesRouter.get('/:id/endorsements', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const detail = await getPolicyDetail(req.auth!, id);
  return ok(res, detail.endorsements);
});

policiesRouter.post(
  '/:id/endorsements',
  requireRole('policyholder', 'agent', 'underwriter', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const { id } = parseParams(req, idParams);
    const input = parseBody(req, endorsementCreateSchema);
    const endorsement = await createEndorsement(req.auth!, id, input, auditContextFrom(req));
    return created(res, endorsement);
  },
);

policiesRouter.get('/:id/renewals', async (req, res) => {
  const { id } = parseParams(req, idParams);
  const detail = await getPolicyDetail(req.auth!, id);
  return ok(res, detail.renewals);
});

policiesRouter.post(
  '/:id/renewals',
  requireRole('agent', 'underwriter', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const { id } = parseParams(req, idParams);
    const input = parseBody(req, renewalCreateSchema);
    const renewal = await createRenewal(
      req.auth!,
      id,
      input.newExpiryDate,
      input.notes,
      auditContextFrom(req),
      String(res.locals.requestId),
    );
    return created(res, renewal);
  },
);

export const endorsementsRouter = Router();
endorsementsRouter.use(authenticate, requireRole('underwriter', 'admin'));

endorsementsRouter.get('/', async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({ status: z.enum(['draft', 'submitted', 'approved', 'rejected']).optional() }),
  );
  const conditions = query.status ? 'WHERE e.status = $1' : '';
  const params = query.status ? [query.status] : [];
  const total = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM endorsements e ${conditions}`,
    params,
  );
  const rows = await queryMany<EndorsementRow>(
    `SELECT e.* FROM endorsements e ${conditions}
      ORDER BY e.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pagination.pageSize, pagination.offset],
  );
  return paginated(res, {
    data: rows.map(mapEndorsement),
    total: total?.total ?? 0,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

endorsementsRouter.post('/:endorsementId/decision', async (req, res) => {
  const { endorsementId } = parseParams(req, endorsementParams);
  const input = parseBody(req, endorsementDecisionSchema);
  const endorsement = await decideEndorsement(
    req.auth!,
    endorsementId,
    input.decision,
    input.notes,
    auditContextFrom(req),
  );
  return ok(res, endorsement);
});

export const renewalsRouter = Router();
renewalsRouter.use(authenticate);

renewalsRouter.get('/', requireRole('agent', 'underwriter', 'admin'), async (req, res) => {
  const pagination = getPagination(req);
  const query = parseQuery(
    req,
    z.object({ status: z.enum(['pending', 'quoted', 'accepted', 'declined', 'completed']).optional() }),
  );
  const conditions = query.status ? 'WHERE status = $1' : '';
  const params = query.status ? [query.status] : [];
  const total = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM renewals ${conditions}`,
    params,
  );
  const rows = await queryMany<RenewalRow>(
    `SELECT * FROM renewals ${conditions}
      ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pagination.pageSize, pagination.offset],
  );
  return paginated(res, {
    data: rows.map(mapRenewal),
    total: total?.total ?? 0,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
});

renewalsRouter.get('/:renewalId', requireRole('agent', 'underwriter', 'admin', 'policyholder'), async (req, res) => {
  const { renewalId } = parseParams(req, renewalParams);
  const row = await queryOne<RenewalRow>('SELECT * FROM renewals WHERE id = $1', [renewalId]);
  if (!row) throw new NotFoundError('Renewal');
  await getPolicyDetail(req.auth!, row.policy_id);
  return ok(res, mapRenewal(row));
});

renewalsRouter.post(
  '/:renewalId/accept',
  requireRole('policyholder', 'agent', 'admin'),
  idempotency({ required: true }),
  async (req, res) => {
    const { renewalId } = parseParams(req, renewalParams);
    const policy = await acceptRenewal(req.auth!, renewalId, auditContextFrom(req));
    return ok(res, policy);
  },
);
