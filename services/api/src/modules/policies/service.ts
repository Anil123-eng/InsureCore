import type { PoolClient } from 'pg';
import type { EndorsementType } from '@insurecore/shared';
import { queryMany, queryOne, withTransaction } from '../../db/pool.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import { recordAudit, type AuditContext } from '../../lib/audit.js';
import { enqueueOutbox } from '../../lib/outbox.js';
import { nextBusinessNumber } from '../../lib/ids.js';
import { addDays, ageOnDate, daysBetween, todayIso } from '../../lib/dates.js';
import { fromCents, toCents } from '../../lib/money.js';
import { getPagination, orderBy, searchPattern } from '../../lib/pagination.js';
import {
  mapDocument,
  mapEndorsement,
  mapInsuredParty,
  mapPolicy,
  mapRenewal,
  type DocumentRow,
  type EndorsementRow,
  type InsuredPartyRow,
  type PolicyCoverageRow,
  type PolicyRow,
  type RenewalRow,
} from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { calculateEndorsementDelta, calculatePremium } from '../../services/premiumClient.js';
import { getRatingRuleForProduct } from '../products/service.js';

export interface PolicyScopeRow extends PolicyRow {
  customer_user_id: string | null;
  customer_agent_id: string | null;
  required_claim_documents?: string[];
}

const POLICY_SELECT = `
  SELECT p.*, c.full_name AS customer_name, c.user_id AS customer_user_id,
         c.agent_id AS customer_agent_id, pr.name AS product_name,
         pr.code AS product_code, pr.required_claim_documents
    FROM policies p
    JOIN customers c ON c.id = p.customer_id
    JOIN products pr ON pr.id = p.product_id
`;

const POLICY_COVERAGES = `
  SELECT pc.*, co.code, co.name, co.waiting_period_days, co.exclusions
    FROM policy_coverages pc
    JOIN coverage_options co ON co.id = pc.coverage_option_id
   WHERE pc.policy_id = $1
   ORDER BY co.name
`;

function scopeFor(auth: AuthContext): { clause: string; params: unknown[] } {
  if (auth.role === 'policyholder') return { clause: 'c.user_id = $1', params: [auth.userId] };
  if (auth.role === 'agent') return { clause: 'c.agent_id = $1', params: [auth.userId] };
  return { clause: '', params: [] };
}

export function canAccessPolicy(auth: AuthContext, row: PolicyScopeRow): boolean {
  if (auth.role === 'policyholder') return row.customer_user_id === auth.userId;
  if (auth.role === 'agent') return row.customer_agent_id === auth.userId;
  return true;
}

export async function listPolicies(
  auth: AuthContext,
  filters: {
    page: number;
    pageSize: number;
    offset: number;
    q?: string;
    sort?: string;
    status?: string;
    expiringSoon?: boolean;
  },
): Promise<{ items: ReturnType<typeof mapPolicy>[]; total: number }> {
  const scope = scopeFor(auth);
  const conditions: string[] = [];
  const params: unknown[] = [...scope.params];
  let index = params.length + 1;

  if (scope.clause) conditions.push(scope.clause);
  if (filters.status) {
    conditions.push(`p.status = $${index++}`);
    params.push(filters.status);
  }
  if (filters.expiringSoon) {
    conditions.push(`p.status = 'active' AND p.expiry_date <= CURRENT_DATE + INTERVAL '30 days'`);
  }
  if (filters.q) {
    conditions.push(`(p.policy_number ILIKE $${index} OR c.full_name ILIKE $${index} OR pr.name ILIKE $${index})`);
    params.push(searchPattern(filters.q));
    index += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total
       FROM policies p JOIN customers c ON c.id = p.customer_id JOIN products pr ON pr.id = p.product_id
       ${where}`,
    params,
  );
  const rows = await queryMany<PolicyScopeRow>(
    `${POLICY_SELECT} ${where}
      ORDER BY ${orderBy(filters.sort, 'p.created_at DESC')}
      LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );

  const policyIds = rows.map((row) => row.id);
  const coverages = policyIds.length
    ? await queryMany<PolicyCoverageRow>(
        `SELECT pc.*, co.code, co.name, co.waiting_period_days, co.exclusions
           FROM policy_coverages pc JOIN coverage_options co ON co.id = pc.coverage_option_id
          WHERE pc.policy_id = ANY($1::uuid[])`,
        [policyIds],
      )
    : [];
  const byPolicy = new Map<string, PolicyCoverageRow[]>();
  for (const coverage of coverages) {
    const list = byPolicy.get(coverage.policy_id) ?? [];
    list.push(coverage);
    byPolicy.set(coverage.policy_id, list);
  }

  return { items: rows.map((row) => mapPolicy(row, byPolicy.get(row.id) ?? [])), total: total?.total ?? 0 };
}

export async function loadPolicyById(policyId: string): Promise<PolicyScopeRow> {
  const row = await queryOne<PolicyScopeRow>(`${POLICY_SELECT} WHERE p.id = $1`, [policyId]);
  if (!row) throw new NotFoundError('Policy');
  return row;
}

export async function getPolicyDetail(auth: AuthContext, policyId: string) {
  const row = await loadPolicyById(policyId);
  if (!canAccessPolicy(auth, row)) throw new ForbiddenError('You do not have access to this policy');
  const [coverages, insured, endorsements, renewals, documents] = await Promise.all([
    queryMany<PolicyCoverageRow>(POLICY_COVERAGES, [policyId]),
    queryMany<InsuredPartyRow>('SELECT * FROM insured_parties WHERE policy_id = $1 ORDER BY created_at', [policyId]),
    queryMany<EndorsementRow>('SELECT * FROM endorsements WHERE policy_id = $1 ORDER BY created_at DESC', [policyId]),
    queryMany<RenewalRow>('SELECT * FROM renewals WHERE policy_id = $1 ORDER BY created_at DESC', [policyId]),
    queryMany<DocumentRow>('SELECT * FROM documents WHERE policy_id = $1 ORDER BY created_at DESC', [policyId]),
  ]);
  const policy = mapPolicy(row, coverages, insured);
  return {
    ...policy,
    endorsements: endorsements.map(mapEndorsement),
    renewals: renewals.map(mapRenewal),
    documents: documents.map(mapDocument),
  };
}

export async function cancelPolicy(
  auth: AuthContext,
  policyId: string,
  reason: string,
  context: AuditContext,
): Promise<ReturnType<typeof mapPolicy>> {
  return withTransaction(async (client) => {
    const result = await client.query<PolicyScopeRow>(`${POLICY_SELECT} WHERE p.id = $1 FOR UPDATE OF p`, [policyId]);
    const row = result.rows[0];
    if (!row) throw new NotFoundError('Policy');
    if (!canAccessPolicy(auth, row)) throw new ForbiddenError('You do not have access to this policy');
    if (row.status !== 'active' && row.status !== 'pending') {
      throw new ConflictError(`A policy in status ${row.status} cannot be cancelled`);
    }
    await client.query(
      `UPDATE policies SET status = 'cancelled', cancelled_at = now(), cancel_reason = $2,
              version = version + 1
        WHERE id = $1`,
      [policyId, reason],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason)
       VALUES ('policy', $1, $2, 'cancelled', $3, $4)`,
      [policyId, row.status, auth.userId, reason],
    );
    await recordAudit(client, context, {
      action: 'policy.cancelled',
      entityType: 'policy',
      entityId: policyId,
      before: { status: row.status },
      after: { status: 'cancelled', reason },
    });
    await enqueueOutbox(client, {
      eventType: 'policy.cancelled',
      aggregateType: 'policy',
      aggregateId: policyId,
      dedupeKey: `policy.cancelled:${policyId}`,
      payload: { policyId, policyNumber: row.policy_number, reason },
    });
    const coverages = await client.query<PolicyCoverageRow>(POLICY_COVERAGES, [policyId]);
    return mapPolicy({ ...row, status: 'cancelled' }, coverages.rows);
  });
}

interface EndorsementInput {
  type: EndorsementType;
  effectiveDate: string;
  coverageOptionId?: string;
  limitAmount?: string;
  deductibleAmount?: string;
  address?: string;
  reason: string;
}

async function loadEndorsementContext(
  client: PoolClient,
  policyId: string,
  input: EndorsementInput,
  policy: PolicyScopeRow,
): Promise<{
  delta: string;
  changes: Record<string, unknown>;
  coverageId?: string;
}> {
  if (input.type === 'change_address') {
    if (!input.address) throw new ValidationError('address is required for an address endorsement');
    return { delta: '0.00', changes: { address: input.address } };
  }
  if (input.type === 'other') {
    return { delta: '0.00', changes: { reason: input.reason } };
  }

  if (!input.coverageOptionId) throw new ValidationError('coverageOptionId is required for this endorsement');
  const coverage = await client.query<{
    id: string;
    coverage_option_id: string;
    code: string;
    limit_amount: string;
    deductible_amount: string;
    option_limit: string;
    option_deductible: string;
  }>(
    `SELECT pc.id, pc.coverage_option_id, co.code, pc.limit_amount, pc.deductible_amount,
            co.limit_amount AS option_limit, co.deductible_amount AS option_deductible
       FROM policy_coverages pc JOIN coverage_options co ON co.id = pc.coverage_option_id
      WHERE pc.policy_id = $1 AND pc.coverage_option_id = $2`,
    [policyId, input.coverageOptionId],
  );
  const existing = coverage.rows[0];

  let oldLimit = existing?.limit_amount ?? '0.00';
  let newLimit = input.limitAmount ?? existing?.limit_amount ?? '0.00';
  let oldDeductible = existing?.deductible_amount ?? '0.00';
  let newDeductible = input.deductibleAmount ?? existing?.deductible_amount ?? '0.00';
  let coverageCode = existing?.code;

  if (input.type === 'add_coverage') {
    if (existing) throw new ConflictError('This coverage is already on the policy');
    const option = await client.query<{ id: string; code: string; limit_amount: string; deductible_amount: string }>(
      'SELECT id, code, limit_amount, deductible_amount FROM coverage_options WHERE id = $1 AND product_id = $2',
      [input.coverageOptionId, policy.product_id],
    );
    const row = option.rows[0];
    if (!row) throw new ValidationError('Coverage option does not belong to this product');
    coverageCode = row.code;
    oldLimit = '0.00';
    newLimit = input.limitAmount ?? row.limit_amount;
    oldDeductible = '0.00';
    newDeductible = input.deductibleAmount ?? row.deductible_amount;
  }
  if (input.type === 'remove_coverage') {
    if (!existing) throw new ConflictError('This coverage is not on the policy');
    const count = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM policy_coverages WHERE policy_id = $1',
      [policyId],
    );
    if ((count.rows[0]?.count ?? 0) <= 1) {
      throw new ConflictError('A policy must retain at least one coverage');
    }
    newLimit = '0.00';
    newDeductible = '0.00';
  }
  if (input.type === 'change_limit') {
    if (!existing) throw new ConflictError('This coverage is not on the policy');
    if (!input.limitAmount) throw new ValidationError('limitAmount is required');
  }
  if (input.type === 'change_deductible') {
    if (!existing) throw new ConflictError('This coverage is not on the policy');
    if (!input.deductibleAmount) throw new ValidationError('deductibleAmount is required');
  }

  if (toCents(newLimit) < 0 || toCents(newDeductible) < 0) {
    throw new ValidationError('Coverage values cannot be negative');
  }
  if (toCents(newLimit) > 0 && toCents(newDeductible) >= toCents(newLimit)) {
    throw new ValidationError('Deductible must be below the coverage limit');
  }

  const rating = await getRatingRuleForProduct(policy.product_id, todayIso());
  const termDays = Math.max(1, daysBetween(policy.effective_date, policy.expiry_date));
  const daysRemaining = Math.max(0, daysBetween(todayIso(), policy.expiry_date));
  const delta = await calculateEndorsementDelta({
    ratingConfig: rating.config,
    coverageCode: coverageCode ?? 'unknown',
    oldLimit,
    newLimit,
    oldDeductible,
    newDeductible,
    daysRemaining,
    termDays,
  });

  return {
    delta: delta.premiumDelta,
    coverageId: existing?.id,
    changes: {
      coverageOptionId: input.coverageOptionId,
      coverageCode,
      oldLimit,
      newLimit,
      oldDeductible,
      newDeductible,
      prorationFactor: delta.prorationFactor,
    },
  };
}

export async function createEndorsement(
  auth: AuthContext,
  policyId: string,
  input: EndorsementInput,
  context: AuditContext,
): Promise<ReturnType<typeof mapEndorsement>> {
  const policy = await loadPolicyById(policyId);
  if (!canAccessPolicy(auth, policy)) throw new ForbiddenError('You do not have access to this policy');
  if (policy.status !== 'active') throw new ConflictError('Only active policies can be endorsed');

  return withTransaction(async (client) => {
    const { delta, changes } = await loadEndorsementContext(client, policyId, input, policy);
    const endorsementNumber = await nextBusinessNumber(client, 'endorsement');
    const inserted = await client.query<EndorsementRow>(
      `INSERT INTO endorsements
         (endorsement_number, policy_id, type, status, effective_date, changes, premium_delta, reason, requested_by)
       VALUES ($1,$2,$3,'submitted',$4,$5,$6,$7,$8)
       RETURNING *`,
      [endorsementNumber, policyId, input.type, input.effectiveDate, JSON.stringify(changes), delta, input.reason, auth.userId],
    );
    await recordAudit(client, context, {
      action: 'endorsement.requested',
      entityType: 'endorsement',
      entityId: inserted.rows[0]!.id,
      after: { policyId, type: input.type, premiumDelta: delta },
    });
    return mapEndorsement(inserted.rows[0]!);
  });
}

export async function decideEndorsement(
  auth: AuthContext,
  endorsementId: string,
  decision: 'approve' | 'reject',
  notes: string,
  context: AuditContext,
): Promise<ReturnType<typeof mapEndorsement>> {
  if (auth.role !== 'underwriter' && auth.role !== 'admin') {
    throw new ForbiddenError('Only an underwriter or administrator may approve endorsements');
  }
  return withTransaction(async (client) => {
    const result = await client.query<EndorsementRow>(
      'SELECT * FROM endorsements WHERE id = $1 FOR UPDATE',
      [endorsementId],
    );
    const endorsement = result.rows[0];
    if (!endorsement) throw new NotFoundError('Endorsement');
    if (endorsement.status !== 'submitted') {
      throw new ConflictError(`An endorsement in status ${endorsement.status} cannot be decided`);
    }
    if (decision === 'reject') {
      const updated = await client.query<EndorsementRow>(
        `UPDATE endorsements SET status = 'rejected', reviewed_by = $2, reviewed_at = now(), review_notes = $3
          WHERE id = $1 RETURNING *`,
        [endorsementId, auth.userId, notes],
      );
      await recordAudit(client, context, {
        action: 'endorsement.rejected',
        entityType: 'endorsement',
        entityId: endorsementId,
        before: { status: endorsement.status },
        after: { status: 'rejected', notes },
      });
      return mapEndorsement(updated.rows[0]!);
    }

    const policyResult = await client.query<PolicyScopeRow>(`${POLICY_SELECT} WHERE p.id = $1 FOR UPDATE OF p`, [
      endorsement.policy_id,
    ]);
    const policy = policyResult.rows[0];
    if (!policy) throw new NotFoundError('Policy');
    if (policy.status !== 'active') throw new ConflictError('The policy is no longer active');

    const changes = endorsement.changes as {
      coverageOptionId?: string;
      coverageCode?: string;
      newLimit?: string;
      newDeductible?: string;
    };

    if (endorsement.type === 'add_coverage' && changes.coverageOptionId) {
      await client.query(
        `INSERT INTO policy_coverages (policy_id, coverage_option_id, limit_amount, deductible_amount, premium_amount)
         VALUES ($1,$2,$3,$4,$5)`,
        [
          endorsement.policy_id,
          changes.coverageOptionId,
          changes.newLimit ?? '0.00',
          changes.newDeductible ?? '0.00',
          endorsement.premium_delta,
        ],
      );
    } else if (endorsement.type === 'remove_coverage' && changes.coverageOptionId) {
      await client.query('DELETE FROM policy_coverages WHERE policy_id = $1 AND coverage_option_id = $2', [
        endorsement.policy_id,
        changes.coverageOptionId,
      ]);
    } else if (
      (endorsement.type === 'change_limit' || endorsement.type === 'change_deductible') &&
      changes.coverageOptionId
    ) {
      await client.query(
        `UPDATE policy_coverages
            SET limit_amount = COALESCE($3, limit_amount),
                deductible_amount = COALESCE($4, deductible_amount)
          WHERE policy_id = $1 AND coverage_option_id = $2`,
        [endorsement.policy_id, changes.coverageOptionId, changes.newLimit ?? null, changes.newDeductible ?? null],
      );
    }

    const newPremium = toCents(policy.premium_amount) + toCents(endorsement.premium_delta);
    if (newPremium < 0) throw new ConflictError('The endorsement would make the policy premium negative');
    await client.query(
      `UPDATE policies SET premium_amount = $2, version = version + 1 WHERE id = $1`,
      [policy.id, fromCents(newPremium)],
    );
    const updated = await client.query<EndorsementRow>(
      `UPDATE endorsements SET status = 'approved', reviewed_by = $2, reviewed_at = now(), review_notes = $3
        WHERE id = $1 RETURNING *`,
      [endorsementId, auth.userId, notes],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('endorsement', $1, 'submitted', 'approved', $2, $3, $4)`,
      [endorsementId, auth.userId, notes, JSON.stringify({ policyId: policy.id })],
    );
    await recordAudit(client, context, {
      action: 'endorsement.approved',
      entityType: 'endorsement',
      entityId: endorsementId,
      before: { status: endorsement.status, premium: policy.premium_amount },
      after: { status: 'approved', premium: fromCents(newPremium), notes },
    });
    await enqueueOutbox(client, {
      eventType: 'policy.endorsed',
      aggregateType: 'policy',
      aggregateId: policy.id,
      dedupeKey: `policy.endorsed:${endorsementId}`,
      payload: { policyId: policy.id, endorsementId, premiumDelta: endorsement.premium_delta },
    });
    return mapEndorsement(updated.rows[0]!);
  });
}

export async function createRenewal(
  auth: AuthContext,
  policyId: string,
  newExpiryDate: string,
  notes: string | undefined,
  context: AuditContext,
  requestId: string,
): Promise<ReturnType<typeof mapRenewal>> {
  if (!['agent', 'underwriter', 'admin'].includes(auth.role)) {
    throw new ForbiddenError('Only staff can prepare a renewal');
  }
  const policy = await loadPolicyById(policyId);
  if (!canAccessPolicy(auth, policy)) throw new ForbiddenError('You do not have access to this policy');
  if (policy.status !== 'active') throw new ConflictError('Only active policies can be renewed');

  const newEffective = addDays(policy.expiry_date, 1);
  if (newExpiryDate <= newEffective) {
    throw new ValidationError('The new expiry date must be after the renewal start date');
  }

  const coverages = await queryMany<PolicyCoverageRow & { co_limit: string; premium_factor: string; option_code: string }>(
    `SELECT pc.*, co.limit_amount AS co_limit, co.premium_factor, co.code AS option_code,
            co.code, co.name, co.waiting_period_days, co.exclusions
       FROM policy_coverages pc JOIN coverage_options co ON co.id = pc.coverage_option_id
      WHERE pc.policy_id = $1`,
    [policyId],
  );
  const rule = await getRatingRuleForProduct(policy.product_id, newEffective);
  const customer = await queryOne<{ date_of_birth: string; region: string }>(
    'SELECT date_of_birth::text, region FROM customers WHERE id = $1',
    [policy.customer_id],
  );
  if (!customer) throw new NotFoundError('Customer');

  const premium = await calculatePremium(
    {
      productCode: policy.product_code ?? 'unknown',
      ratingVersion: rule.version,
      ratingConfig: rule.config,
      age: Math.max(18, Math.min(100, ageOnDate(customer.date_of_birth, newEffective))),
      region: (customer.region as 'metro' | 'regional' | 'remote') ?? 'regional',
      channel: 'agent',
      termMonths: 12,
      priorClaims: 0,
      coverages: coverages.map((coverage) => ({
        code: coverage.code,
        limitAmount: coverage.limit_amount,
        deductibleAmount: coverage.deductible_amount,
        premiumFactor: Number(coverage.premium_factor).toFixed(4),
      })),
    },
    requestId,
  );

  return withTransaction(async (client) => {
    const existing = await client.query(
      "SELECT 1 FROM renewals WHERE policy_id = $1 AND status IN ('pending','quoted')",
      [policyId],
    );
    if (existing.rowCount) throw new ConflictError('A renewal is already in progress for this policy');
    const renewalNumber = await nextBusinessNumber(client, 'renewal');
    const inserted = await client.query<RenewalRow>(
      `INSERT INTO renewals
         (renewal_number, policy_id, current_expiry, new_effective, new_expiry, premium_amount,
          status, quote_snapshot, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'quoted',$7,$8,$9)
       RETURNING *`,
      [
        renewalNumber,
        policyId,
        policy.expiry_date,
        newEffective,
        newExpiryDate,
        premium.total,
        JSON.stringify({ premium, ratingVersion: rule.version, ratingRuleId: rule.id }),
        notes ?? null,
        auth.userId,
      ],
    );
    await recordAudit(client, context, {
      action: 'renewal.quoted',
      entityType: 'renewal',
      entityId: inserted.rows[0]!.id,
      after: { policyId, newExpiryDate, premium: premium.total, ratingVersion: rule.version },
    });
    return mapRenewal(inserted.rows[0]!);
  });
}

export async function acceptRenewal(
  auth: AuthContext,
  renewalId: string,
  context: AuditContext,
): Promise<ReturnType<typeof mapPolicy>> {
  return withTransaction(async (client) => {
    const result = await client.query<RenewalRow>('SELECT * FROM renewals WHERE id = $1 FOR UPDATE', [renewalId]);
    const renewal = result.rows[0];
    if (!renewal) throw new NotFoundError('Renewal');
    const policy = await client.query<PolicyScopeRow>(`${POLICY_SELECT} WHERE p.id = $1 FOR UPDATE OF p`, [renewal.policy_id]);
    const row = policy.rows[0];
    if (!row) throw new NotFoundError('Policy');
    if (!canAccessPolicy(auth, row)) throw new ForbiddenError('You do not have access to this policy');
    if (renewal.status !== 'quoted') throw new ConflictError(`A renewal in status ${renewal.status} cannot be accepted`);
    if (row.status !== 'active') throw new ConflictError('Only active policies can be renewed');

    const snapshot = renewal.quote_snapshot as { ratingVersion?: string; ratingRuleId?: string };
    await client.query(
      `UPDATE policies
          SET expiry_date = $2, premium_amount = $3, rating_version = $4,
              rating_version_id = $5, version = version + 1
        WHERE id = $1`,
      [row.id, renewal.new_expiry, renewal.premium_amount, snapshot.ratingVersion ?? row.rating_version, snapshot.ratingRuleId ?? null],
    );
    const updatedRenewal = await client.query<RenewalRow>(
      `UPDATE renewals SET status = 'completed', accepted_at = now() WHERE id = $1 RETURNING *`,
      [renewalId],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('policy', $1, 'active', 'active', $2, 'Renewal accepted', $3)`,
      [row.id, auth.userId, JSON.stringify({ renewalId, newExpiry: renewal.new_expiry })],
    );
    await recordAudit(client, context, {
      action: 'renewal.accepted',
      entityType: 'renewal',
      entityId: renewalId,
      before: { expiry: row.expiry_date, premium: row.premium_amount },
      after: { expiry: renewal.new_expiry, premium: renewal.premium_amount },
    });
    await enqueueOutbox(client, {
      eventType: 'policy.renewed',
      aggregateType: 'policy',
      aggregateId: row.id,
      dedupeKey: `policy.renewed:${renewalId}`,
      payload: { policyId: row.id, renewalId, newExpiry: renewal.new_expiry, premium: renewal.premium_amount },
    });
    const coverages = await client.query<PolicyCoverageRow>(POLICY_COVERAGES, [row.id]);
    const insured = await client.query<InsuredPartyRow>('SELECT * FROM insured_parties WHERE policy_id = $1', [row.id]);
    return mapPolicy(
      { ...row, expiry_date: renewal.new_expiry, premium_amount: renewal.premium_amount, rating_version: snapshot.ratingVersion ?? row.rating_version },
      coverages.rows,
      insured.rows,
    );
  });
}

export { getPagination, mapInsuredParty };
