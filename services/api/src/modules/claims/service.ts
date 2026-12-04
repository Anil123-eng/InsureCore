import type { PoolClient } from 'pg';
import type { ClaimCreateInput, ClaimDecisionInput, ClaimStatus } from '@insurecore/shared';
import { CLAIM_TRANSITIONS } from '@insurecore/shared';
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
import { daysBetween, todayIso } from '../../lib/dates.js';
import { fromCents, minMoney, toCents } from '../../lib/money.js';
import { getPagination, orderBy, searchPattern } from '../../lib/pagination.js';
import {
  mapAppeal,
  mapAssessment,
  mapClaim,
  mapDecision,
  mapDocument,
  mapSettlement,
  mapTimeline,
  type AppealRow,
  type AssessmentRow,
  type ClaimCoverageRow,
  type ClaimRow,
  type DecisionRow,
  type DocumentRow,
  type SettlementRow,
  type TimelineRow,
} from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { checkEligibility, type EligibilityResult } from '../../services/premiumClient.js';
import { claimsSubmitted, claimDecisions } from '../../lib/metrics.js';
import type { ClaimDetail } from '@insurecore/shared';

export interface ClaimScopeRow extends ClaimRow {
  customer_user_id: string | null;
  customer_agent_id: string | null;
  policy_effective_date: string;
  policy_expiry_date: string;
  policy_status: string;
  product_id: string;
  rating_version: string;
  required_claim_documents: string[];
}

const CLAIM_SELECT = `
  SELECT c.*, p.policy_number, p.effective_date AS policy_effective_date,
         p.expiry_date AS policy_expiry_date, p.status AS policy_status,
         p.product_id, p.rating_version,
         cu.full_name AS customer_name, cu.user_id AS customer_user_id,
         cu.agent_id AS customer_agent_id, pr.required_claim_documents,
         ao.full_name AS assigned_to_name
    FROM claims c
    JOIN policies p ON p.id = c.policy_id
    JOIN customers cu ON cu.id = c.customer_id
    JOIN products pr ON pr.id = p.product_id
    LEFT JOIN users ao ON ao.id = c.assigned_to
`;

function scopeFor(auth: AuthContext): { clause: string; params: unknown[] } {
  if (auth.role === 'policyholder') return { clause: 'cu.user_id = $1', params: [auth.userId] };
  if (auth.role === 'agent') return { clause: 'cu.agent_id = $1', params: [auth.userId] };
  return { clause: '', params: [] };
}

export function canAccessClaim(auth: AuthContext, row: ClaimScopeRow): boolean {
  if (auth.role === 'policyholder') return row.customer_user_id === auth.userId;
  if (auth.role === 'agent') return row.customer_agent_id === auth.userId;
  return true;
}

export async function loadClaimRow(claimId: string): Promise<ClaimScopeRow> {
  const row = await queryOne<ClaimScopeRow>(`${CLAIM_SELECT} WHERE c.id = $1`, [claimId]);
  if (!row) throw new NotFoundError('Claim');
  return row;
}

export async function listClaims(
  auth: AuthContext,
  filters: {
    page: number;
    pageSize: number;
    offset: number;
    q?: string;
    sort?: string;
    status?: string;
    unassigned?: boolean;
    assignedToMe?: boolean;
    productId?: string;
  },
): Promise<{ items: ReturnType<typeof mapClaim>[]; total: number }> {
  const scope = scopeFor(auth);
  const conditions: string[] = [];
  const params: unknown[] = [...scope.params];
  let index = params.length + 1;

  if (scope.clause) conditions.push(scope.clause);
  if (filters.status) {
    conditions.push(`c.status = $${index++}`);
    params.push(filters.status);
  }
  if (filters.unassigned) conditions.push('c.assigned_to IS NULL');
  if (filters.assignedToMe) {
    conditions.push(`c.assigned_to = $${index++}`);
    params.push(auth.userId);
  }
  if (filters.productId) {
    conditions.push(`p.product_id = $${index++}`);
    params.push(filters.productId);
  }
  if (filters.q) {
    conditions.push(`(c.claim_number ILIKE $${index} OR cu.full_name ILIKE $${index} OR p.policy_number ILIKE $${index})`);
    params.push(searchPattern(filters.q));
    index += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total
       FROM claims c JOIN policies p ON p.id = c.policy_id JOIN customers cu ON cu.id = c.customer_id
       ${where}`,
    params,
  );
  const rows = await queryMany<ClaimScopeRow>(
    `${CLAIM_SELECT} ${where}
      ORDER BY ${orderBy(filters.sort, 'c.created_at DESC')}
      LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );

  return { items: rows.map((row) => mapClaim(row)), total: total?.total ?? 0 };
}

async function loadRelations(claimId: string) {
  const [coverages, documents, assessments, decisions, appeals, settlement] = await Promise.all([
    queryMany<ClaimCoverageRow & { code: string; name: string }>(
      `SELECT cc.*, co.code, co.name
         FROM claim_coverages cc
         JOIN policy_coverages pc ON pc.id = cc.policy_coverage_id
         JOIN coverage_options co ON co.id = pc.coverage_option_id
        WHERE cc.claim_id = $1`,
      [claimId],
    ),
    queryMany<DocumentRow>('SELECT * FROM documents WHERE claim_id = $1 ORDER BY created_at DESC', [claimId]),
    queryMany<AssessmentRow>('SELECT * FROM claim_assessments WHERE claim_id = $1 ORDER BY created_at DESC', [claimId]),
    queryMany<DecisionRow>('SELECT * FROM claim_decisions WHERE claim_id = $1 ORDER BY round ASC', [claimId]),
    queryMany<AppealRow>('SELECT * FROM appeals WHERE claim_id = $1 ORDER BY created_at DESC', [claimId]),
    queryOne<SettlementRow>(
      `SELECT s.*, c.claim_number FROM settlements s JOIN claims c ON c.id = s.claim_id
        WHERE s.claim_id = $1 ORDER BY s.created_at DESC LIMIT 1`,
      [claimId],
    ),
  ]);
  return { coverages, documents, assessments, decisions, appeals, settlement };
}

export interface EvidenceState {
  required: string[];
  present: string[];
  missing: string[];
  complete: boolean;
}

export async function getEvidenceState(claimId: string, required: string[]): Promise<EvidenceState> {
  const rows = await queryMany<{ document_type: string }>(
    "SELECT DISTINCT document_type FROM documents WHERE claim_id = $1 AND status = 'clean'",
    [claimId],
  );
  const present = rows.map((row) => row.document_type);
  const missing = required.filter((type) => !present.includes(type));
  return { required, present, missing, complete: missing.length === 0 };
}

export async function getClaimDetail(auth: AuthContext, claimId: string): Promise<ClaimDetail> {
  const row = await loadClaimRow(claimId);
  if (!canAccessClaim(auth, row)) throw new ForbiddenError('You do not have access to this claim');
  const relations = await loadRelations(claimId);
  const evidence = await getEvidenceState(claimId, row.required_claim_documents);
  return {
    ...mapClaim(row, relations),
    evidence,
  };
}

export async function createClaim(
  auth: AuthContext,
  input: ClaimCreateInput,
  idempotencyKey: string | null,
  context: AuditContext,
  requestId: string,
): Promise<ClaimDetail> {
  const policy = await queryOne<ClaimScopeRow>(
    `SELECT p.id, p.policy_number, p.customer_id, p.status AS policy_status,
            p.effective_date AS policy_effective_date, p.expiry_date AS policy_expiry_date,
            p.product_id, p.rating_version, c.user_id AS customer_user_id, c.agent_id AS customer_agent_id,
            pr.required_claim_documents
       FROM policies p JOIN customers c ON c.id = p.customer_id JOIN products pr ON pr.id = p.product_id
      WHERE p.id = $1`,
    [input.policyId],
  );
  if (!policy) throw new NotFoundError('Policy');
  if (!canAccessClaim(auth, policy as ClaimScopeRow)) throw new ForbiddenError('You do not have access to this policy');

  if (policy.policy_status !== 'active') {
    throw new ConflictError(`A claim cannot be submitted against a ${policy.policy_status} policy`);
  }
  const today = todayIso();
  if (input.incidentDate < policy.policy_effective_date || input.incidentDate > policy.policy_expiry_date) {
    throw new ConflictError('The incident date is outside the policy coverage period', {
      effectiveDate: policy.policy_effective_date,
      expiryDate: policy.policy_expiry_date,
    });
  }
  if (input.incidentDate > today) {
    throw new ValidationError('The incident date cannot be in the future');
  }
  if (input.reportedDate && input.reportedDate < input.incidentDate) {
    throw new ValidationError('The reported date cannot precede the incident date');
  }

  const policyCoverages = await queryMany<{
    id: string;
    coverage_option_id: string;
    code: string;
    limit_amount: string;
    deductible_amount: string;
  }>(
    `SELECT pc.id, pc.coverage_option_id, co.code, pc.limit_amount, pc.deductible_amount
       FROM policy_coverages pc JOIN coverage_options co ON co.id = pc.coverage_option_id
      WHERE pc.policy_id = $1`,
    [input.policyId],
  );
  const coverageById = new Map(policyCoverages.map((coverage) => [coverage.id, coverage]));
  let claimedTotal = 0;
  for (const claimed of input.coverages) {
    if (!coverageById.has(claimed.policyCoverageId)) {
      throw new ValidationError('A claimed coverage does not belong to this policy');
    }
    claimedTotal += toCents(claimed.claimedAmount);
  }
  if (claimedTotal !== toCents(input.claimAmount)) {
    throw new ValidationError('The sum of coverage amounts must equal the total claim amount', {
      expected: input.claimAmount,
      actual: fromCents(claimedTotal),
    });
  }

  const duplicate = await queryOne<{ id: string; claim_number: string; status: string }>(
    `SELECT id, claim_number, status FROM claims
      WHERE policy_id = $1 AND incident_date = $2::date AND claim_type = $3
        AND status NOT IN ('rejected','withdrawn')
      LIMIT 1`,
    [input.policyId, input.incidentDate, input.claimType],
  );
  if (duplicate) {
    throw new ConflictError(
      `A claim (${duplicate.claim_number}) already exists for this policy, incident date and type`,
      { existingClaimId: duplicate.id, status: duplicate.status },
    );
  }

  // Validate any pre-uploaded evidence and compute completeness.
  const documents = input.documentIds.length
    ? await queryMany<DocumentRow>(
        `SELECT * FROM documents WHERE id = ANY($1::uuid[]) AND claim_id IS NULL`,
        [input.documentIds],
      )
    : [];
  if (documents.length !== input.documentIds.length) {
    throw new ValidationError('One or more evidence documents are unavailable or already attached');
  }
  for (const document of documents) {
    if (document.uploaded_by !== auth.userId && auth.role === 'policyholder') {
      throw new ForbiddenError('You can only attach documents you uploaded');
    }
    if (document.status !== 'clean') {
      throw new ConflictError(`Document ${document.file_name} has not passed the security scan yet`);
    }
    if (document.policy_id !== input.policyId) {
      throw new ValidationError('Evidence must belong to the claimed policy');
    }
  }
  const presentTypes = new Set<string>(documents.map((document) => String(document.document_type)));
  const required = (policy.required_claim_documents ?? []) as string[];
  const complete = required.every((type) => presentTypes.has(type));
  const initialStatus: ClaimStatus = complete ? 'under_review' : 'completeness_check';

  const claim = await withTransaction(async (client) => {
    const claimNumber = await nextBusinessNumber(client, 'claim');
    const inserted = await client.query<ClaimRow>(
      `INSERT INTO claims
         (claim_number, policy_id, customer_id, status, claim_type, incident_date, reported_date,
          description, claim_amount, reserve_amount, created_by, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        claimNumber,
        input.policyId,
        policy.customer_id,
        initialStatus,
        input.claimType,
        input.incidentDate,
        input.reportedDate ?? today,
        input.description,
        input.claimAmount,
        input.claimAmount,
        auth.userId,
        idempotencyKey,
      ],
    );
    const row = inserted.rows[0]!;

    for (const claimed of input.coverages) {
      await client.query(
        `INSERT INTO claim_coverages (claim_id, policy_coverage_id, claimed_amount, approved_amount)
         VALUES ($1,$2,$3,0)`,
        [row.id, claimed.policyCoverageId, claimed.claimedAmount],
      );
    }
    if (documents.length) {
      await client.query('UPDATE documents SET claim_id = $2 WHERE id = ANY($1::uuid[])', [
        documents.map((document) => document.id),
        row.id,
      ]);
    }

    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('claim', $1, NULL, $2, $3, 'Claim submitted', $4)`,
      [row.id, initialStatus, auth.userId, JSON.stringify({ claimNumber, complete })],
    );
    await recordAudit(client, context, {
      action: 'claim.submitted',
      entityType: 'claim',
      entityId: row.id,
      after: {
        claimNumber,
        policyId: input.policyId,
        claimType: input.claimType,
        claimAmount: input.claimAmount,
        status: initialStatus,
      },
    });
    await enqueueOutbox(client, {
      eventType: 'claim.submitted',
      aggregateType: 'claim',
      aggregateId: row.id,
      dedupeKey: `claim.submitted:${row.id}`,
      payload: { claimId: row.id, claimNumber, policyId: input.policyId, customerId: policy.customer_id },
    });
    return row;
  });

  claimsSubmitted.inc();
  const relations = await loadRelations(claim.id);
  const evidence = await getEvidenceState(claim.id, required);
  return {
    ...mapClaim({ ...claim, policy_number: policy.policy_number, customer_name: undefined }, relations),
    evidence,
  };
}

export async function assignClaim(
  auth: AuthContext,
  claimId: string,
  officerId: string,
  note: string | undefined,
  context: AuditContext,
): Promise<ClaimDetail> {
  if (auth.role !== 'claims_officer' && auth.role !== 'admin') {
    throw new ForbiddenError('Only claims officers or administrators can assign claims');
  }
  const officer = await queryOne<{ id: string; role: string; status: string }>(
    'SELECT id, role, status FROM users WHERE id = $1',
    [officerId],
  );
  if (!officer || officer.role !== 'claims_officer' || officer.status !== 'active') {
    throw new ValidationError('The selected user is not an active claims officer');
  }
  await withTransaction(async (client) => {
    const current = await client.query<ClaimRow>('SELECT * FROM claims WHERE id = $1 FOR UPDATE', [claimId]);
    const claim = current.rows[0];
    if (!claim) throw new NotFoundError('Claim');
    await client.query(
      'UPDATE claims SET assigned_to = $2, version = version + 1 WHERE id = $1',
      [claimId, officerId],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('claim', $1, $2, $2, $3, 'Claim assigned', $4)`,
      [claimId, claim.status, auth.userId, JSON.stringify({ officerId, note })],
    );
    await recordAudit(client, context, {
      action: 'claim.assigned',
      entityType: 'claim',
      entityId: claimId,
      before: { assignedTo: claim.assigned_to },
      after: { assignedTo: officerId, note },
    });
    return undefined;
  });
  return getClaimDetail(auth, claimId);
}

export async function assessClaim(
  auth: AuthContext,
  claimId: string,
  input: {
    findings: string;
    coverageApplicable: boolean;
    exclusionsApplied: string[];
    recommendedAmount: string;
  },
  context: AuditContext,
  requestId: string,
): Promise<ReturnType<typeof mapAssessment>> {
  if (auth.role !== 'claims_officer' && auth.role !== 'admin') {
    throw new ForbiddenError('Only claims officers can assess claims');
  }
  const claim = await loadClaimRow(claimId);
  if (!canAccessClaim(auth, claim)) throw new ForbiddenError('You do not have access to this claim');
  if (claim.status !== 'under_review') {
    throw new ConflictError(`A claim in status ${claim.status} cannot be assessed`);
  }
  if (claim.assigned_to && claim.assigned_to !== auth.userId && auth.role !== 'admin') {
    throw new ForbiddenError('This claim is assigned to another officer');
  }
  const evidence = await getEvidenceState(claimId, claim.required_claim_documents);
  if (!evidence.complete) {
    throw new ConflictError('All required evidence must be submitted before assessment', {
      missing: evidence.missing,
    });
  }

  const coverages = await queryMany<{
    policy_coverage_id: string;
    code: string;
    limit_amount: string;
    deductible_amount: string;
    waiting_period_days: number;
    exclusions: string[];
    claimed_amount: string;
    prior_paid: string;
  }>(
    `SELECT cc.policy_coverage_id, co.code, pc.limit_amount, pc.deductible_amount,
            co.waiting_period_days, co.exclusions, cc.claimed_amount,
            COALESCE((
              SELECT SUM(cc2.approved_amount)
                FROM claim_coverages cc2 JOIN claims c2 ON c2.id = cc2.claim_id
               WHERE cc2.policy_coverage_id = cc.policy_coverage_id
                 AND c2.id <> cc.claim_id
                 AND c2.status IN ('approved','partially_approved','settled')
            ), 0)::text AS prior_paid
       FROM claim_coverages cc
       JOIN policy_coverages pc ON pc.id = cc.policy_coverage_id
       JOIN coverage_options co ON co.id = pc.coverage_option_id
      WHERE cc.claim_id = $1`,
    [claimId],
  );

  const eligibility = await checkEligibility(
    {
      rulesVersion: claim.rating_version,
      policy: {
        effectiveDate: claim.policy_effective_date,
        expiryDate: claim.policy_expiry_date,
        status: claim.policy_status,
      },
      incidentDate: claim.incident_date,
      claimType: claim.claim_type,
      claimAmount: claim.claim_amount,
      duplicateClaim: false,
      coverages: coverages.map((coverage) => ({
        code: coverage.code,
        limitAmount: coverage.limit_amount,
        deductibleAmount: coverage.deductible_amount,
        waitingPeriodDays: coverage.waiting_period_days,
        exclusions: coverage.exclusions,
        priorPaidAmount: coverage.prior_paid,
      })),
    },
    requestId,
  );

  const payable = eligibility.eligible ? eligibility.payableAmount : '0.00';
  const recommended = eligibility.eligible
    ? minMoney(input.recommendedAmount === '0.00' ? payable : input.recommendedAmount, payable)
    : '0.00';

  return withTransaction(async (client) => {
    if (!claim.assigned_to) {
      await client.query('UPDATE claims SET assigned_to = $2 WHERE id = $1', [claimId, auth.userId]);
    }
    const inserted = await client.query<AssessmentRow>(
      `INSERT INTO claim_assessments
         (claim_id, assessor_id, findings, coverage_applicable, exclusions_applied, recommended_amount,
          eligibility, notes, status, finalized_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'final',now())
       RETURNING *`,
      [
        claimId,
        auth.userId,
        input.findings,
        input.coverageApplicable && eligibility.eligible,
        JSON.stringify(input.exclusionsApplied),
        recommended,
        JSON.stringify(eligibility),
        input.findings,
      ],
    );
    await recordAudit(client, context, {
      action: 'claim.assessed',
      entityType: 'claim',
      entityId: claimId,
      after: {
        assessmentId: inserted.rows[0]!.id,
        decision: eligibility.decision,
        recommendedAmount: recommended,
        eligiblePayable: eligibility.payableAmount,
      },
    });
    return mapAssessment(inserted.rows[0]!);
  });
}

export async function decideClaim(
  auth: AuthContext,
  claimId: string,
  input: ClaimDecisionInput,
  idempotencyKey: string | null,
  context: AuditContext,
): Promise<ClaimDetail> {
  if (auth.role !== 'claims_officer' && auth.role !== 'admin') {
    throw new ForbiddenError('Only claims officers can decide claims');
  }
  const claim = await loadClaimRow(claimId);
  if (claim.status !== 'under_review') {
    throw new ConflictError(`A claim in status ${claim.status} cannot be decided`);
  }
  if (claim.assigned_to && claim.assigned_to !== auth.userId && auth.role !== 'admin') {
    throw new ForbiddenError('This claim is assigned to another officer');
  }
  const evidence = await getEvidenceState(claimId, claim.required_claim_documents);
  if (!evidence.complete) {
    throw new ConflictError('All required evidence must be submitted before a decision', {
      missing: evidence.missing,
    });
  }

  const isApproval = input.decision === 'approve' || input.decision === 'partial_approve';
  let assessment: AssessmentRow | null = null;
  if (isApproval) {
    assessment = input.assessmentId
      ? await queryOne<AssessmentRow>('SELECT * FROM claim_assessments WHERE id = $1 AND claim_id = $2', [
          input.assessmentId,
          claimId,
        ])
      : await queryOne<AssessmentRow>(
          "SELECT * FROM claim_assessments WHERE claim_id = $1 AND status = 'final' ORDER BY created_at DESC LIMIT 1",
          [claimId],
        );
    if (!assessment) {
      throw new ConflictError('An approval requires a completed assessment');
    }
    if (!assessment.coverage_applicable) {
      throw new ConflictError('The latest assessment found the loss is not covered');
    }
    const eligibility = assessment.eligibility as unknown as EligibilityResult;
    if (eligibility && eligibility.eligible === false) {
      throw new ConflictError('The eligibility engine did not approve this loss');
    }
    const approved = input.approvedAmount ?? '0.00';
    if (toCents(approved) > toCents(assessment.recommended_amount)) {
      throw new ConflictError(
        `The approved amount cannot exceed the assessed recommendation of ${assessment.recommended_amount}`,
      );
    }
    if (toCents(approved) > toCents(claim.claim_amount)) {
      throw new ConflictError('The approved amount cannot exceed the claimed amount');
    }
    if (input.decision === 'partial_approve' && toCents(approved) >= toCents(claim.claim_amount)) {
      throw new ValidationError('A partial approval must be less than the claimed amount; use approve');
    }
  }

  const newStatus: ClaimStatus =
    input.decision === 'approve'
      ? 'approved'
      : input.decision === 'partial_approve'
        ? 'partially_approved'
        : input.decision === 'reject'
          ? 'rejected'
          : 'info_requested';

  await withTransaction(async (client) => {
    const locked = await client.query<ClaimRow>(
      'SELECT * FROM claims WHERE id = $1 FOR UPDATE',
      [claimId],
    );    const current = locked.rows[0];
    if (!current) throw new NotFoundError('Claim');
    if (current.status !== 'under_review') {
      throw new ConflictError(`This claim has already moved to ${current.status}`);
    }

    const previousStatus = current.status;
    const decidedAt = input.decision === 'request_info' ? null : new Date();
    const approvedAmount = isApproval ? (input.approvedAmount ?? '0.00') : '0.00';
    const deductible =
      isApproval && assessment
        ? String((assessment.eligibility as { deductibleAmount?: string }).deductibleAmount ?? '0.00')
        : '0.00';
    const round = current.decision_round + 1;

    const updated = await client.query<ClaimRow>(
      `UPDATE claims
          SET status = $2, approved_amount = $3, deductible_applied = $4,
              decision_summary = $5, decided_by = $6, decided_at = $7,
              decision_round = $8, version = version + 1,
              assigned_to = COALESCE(assigned_to, $6)
        WHERE id = $1
        RETURNING *`,
      [claimId, newStatus, approvedAmount, deductible, input.reason, decidedAt ? auth.userId : null, decidedAt, round],
    );
    if (!updated.rows[0]) throw new ConflictError('The claim changed while being decided');

    if (isApproval) {
      await distributeApprovedAmounts(client, claimId, approvedAmount);
    } else {
      await client.query('UPDATE claim_coverages SET approved_amount = 0 WHERE claim_id = $1', [claimId]);
    }

    await client.query(
      `INSERT INTO claim_decisions
         (claim_id, round, decision, approved_amount, reason, assessment_id, decided_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        claimId,
        round,
        input.decision,
        approvedAmount,
        input.reason,
        assessment?.id ?? null,
        auth.userId,
      ],
    );

    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('claim', $1, $2, $3, $4, $5, $6)`,
      [
        claimId,
        previousStatus,
        newStatus,
        auth.userId,
        input.reason,
        JSON.stringify({ decision: input.decision, approvedAmount, round, idempotencyKey }),
      ],
    );

    await recordAudit(client, context, {
      action: `claim.${input.decision}`,
      entityType: 'claim',
      entityId: claimId,
      before: { status: previousStatus, approvedAmount: current.approved_amount },
      after: { status: newStatus, approvedAmount, round, reason: input.reason },
    });
    await enqueueOutbox(client, {
      eventType: `claim.${input.decision}`,
      aggregateType: 'claim',
      aggregateId: claimId,
      dedupeKey: `claim.decision:${claimId}:${round}`,
      payload: {
        claimId,
        claimNumber: current.claim_number,
        decision: input.decision,
        approvedAmount,
        customerId: current.customer_id,
      },
    });
    return undefined;
  });

  claimDecisions.inc({ decision: input.decision });
  return getClaimDetail(auth, claimId);
}

async function distributeApprovedAmounts(client: PoolClient, claimId: string, total: string): Promise<void> {
  const coverages = await client.query<{ id: string; claimed_amount: string }>(
    'SELECT id, claimed_amount FROM claim_coverages WHERE claim_id = $1 ORDER BY claimed_amount DESC',
    [claimId],
  );
  const totalCents = toCents(total);
  const sumClaimed = coverages.rows.reduce((sum, coverage) => sum + toCents(coverage.claimed_amount), 0);
  let remaining = totalCents;
  for (let index = 0; index < coverages.rows.length; index += 1) {
    const coverage = coverages.rows[index]!;
    const isLast = index === coverages.rows.length - 1;
    const cents = isLast
      ? remaining
      : Math.min(
          toCents(coverage.claimed_amount),
          Math.round((totalCents * toCents(coverage.claimed_amount)) / (sumClaimed || 1)),
        );
    remaining -= cents;
    await client.query('UPDATE claim_coverages SET approved_amount = $2 WHERE id = $1', [
      coverage.id,
      fromCents(cents),
    ]);
  }
}

export async function withdrawClaim(
  auth: AuthContext,
  claimId: string,
  reason: string,
  context: AuditContext,
): Promise<ClaimDetail> {
  const claim = await loadClaimRow(claimId);
  if (!canAccessClaim(auth, claim)) throw new ForbiddenError('You do not have access to this claim');
  if (!['submitted', 'completeness_check', 'under_review', 'info_requested'].includes(claim.status)) {
    throw new ConflictError(`A claim in status ${claim.status} cannot be withdrawn`);
  }
  await withTransaction(async (client) => {
    await client.query(
      "UPDATE claims SET status = 'withdrawn', version = version + 1 WHERE id = $1 AND status = $2",
      [claimId, claim.status],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason)
       VALUES ('claim', $1, $2, 'withdrawn', $3, $4)`,
      [claimId, claim.status, auth.userId, reason],
    );
    await recordAudit(client, context, {
      action: 'claim.withdrawn',
      entityType: 'claim',
      entityId: claimId,
      before: { status: claim.status },
      after: { status: 'withdrawn', reason },
    });
  });
  return getClaimDetail(auth, claimId);
}

export async function submitAppeal(
  auth: AuthContext,
  claimId: string,
  reason: string,
  context: AuditContext,
): Promise<ClaimDetail> {
  const claim = await loadClaimRow(claimId);
  if (!canAccessClaim(auth, claim)) throw new ForbiddenError('You do not have access to this claim');
  if (!['approved', 'partially_approved', 'rejected'].includes(claim.status)) {
    throw new ConflictError('Only a decided claim can be appealed');
  }
  const open = await queryOne('SELECT 1 FROM appeals WHERE claim_id = $1 AND status IN (\'open\',\'under_review\')', [claimId]);
  if (open) throw new ConflictError('An appeal is already open for this claim');

  await withTransaction(async (client) => {
    const appealNumber = await nextBusinessNumber(client, 'appeal');
    await client.query(
      `INSERT INTO appeals (appeal_number, claim_id, reason, status, submitted_by)
       VALUES ($1,$2,$3,'open',$4)`,
      [appealNumber, claimId, reason, auth.userId],
    );
    await client.query(
      `UPDATE claims SET status = 'appealing', version = version + 1 WHERE id = $1`,
      [claimId],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason)
       VALUES ('claim', $1, $2, 'appealing', $3, $4)`,
      [claimId, claim.status, auth.userId, 'Appeal submitted'],
    );
    await recordAudit(client, context, {
      action: 'appeal.submitted',
      entityType: 'claim',
      entityId: claimId,
      after: { appealNumber, reason },
    });
    await enqueueOutbox(client, {
      eventType: 'claim.appealed',
      aggregateType: 'claim',
      aggregateId: claimId,
      dedupeKey: `claim.appealed:${appealNumber}`,
      payload: { claimId, appealNumber, reason },
    });
  });
  return getClaimDetail(auth, claimId);
}

export async function decideAppeal(
  auth: AuthContext,
  appealId: string,
  outcome: 'upheld' | 'overturned' | 'rejected',
  notes: string,
  context: AuditContext,
): Promise<ClaimDetail> {
  if (auth.role !== 'underwriter' && auth.role !== 'admin') {
    throw new ForbiddenError('Only an underwriter or administrator may decide an appeal');
  }
  const appeal = await queryOne<AppealRow>('SELECT * FROM appeals WHERE id = $1', [appealId]);
  if (!appeal) throw new NotFoundError('Appeal');
  if (!['open', 'under_review'].includes(appeal.status)) {
    throw new ConflictError('This appeal has already been decided');
  }
  const claim = await loadClaimRow(appeal.claim_id);

  await withTransaction(async (client) => {
    const lockedAppeal = await client.query<AppealRow>('SELECT * FROM appeals WHERE id = $1 FOR UPDATE', [appealId]);
    const lockedClaim = await client.query<ClaimRow>('SELECT * FROM claims WHERE id = $1 FOR UPDATE', [claim.id]);
    const currentClaim = lockedClaim.rows[0]!;
    const originalDecision = await client.query<{ decided_by: string }>(
      'SELECT decided_by FROM claim_decisions WHERE claim_id = $1 ORDER BY round DESC LIMIT 1',
      [claim.id],
    );
    if (
      auth.role !== 'admin' &&
      originalDecision.rows[0]?.decided_by === auth.userId
    ) {
      throw new ForbiddenError('Separation of duties: the original decision-maker cannot review the appeal');
    }
    if (currentClaim.status !== 'appealing') {
      throw new ConflictError('The claim is no longer in an appealable state');
    }

    let claimStatus: ClaimStatus;
    if (outcome === 'overturned') {
      claimStatus = 'under_review';
      await client.query(
        `UPDATE claims
            SET status = 'under_review', decision_summary = 'Appeal overturned - re-review required',
                decided_at = NULL, decided_by = NULL, approved_amount = 0, deductible_applied = 0,
                version = version + 1
          WHERE id = $1`,
        [claim.id],
      );
      await client.query('UPDATE claim_coverages SET approved_amount = 0 WHERE claim_id = $1', [claim.id]);
    } else {
      claimStatus =
        toCents(currentClaim.approved_amount) > 0
          ? toCents(currentClaim.approved_amount) < toCents(currentClaim.claim_amount)
            ? 'partially_approved'
            : 'approved'
          : 'rejected';
      await client.query('UPDATE claims SET status = $2, version = version + 1 WHERE id = $1', [
        claim.id,
        claimStatus,
      ]);
    }

    await client.query(
      `UPDATE appeals
          SET status = $2, reviewed_by = $3, decision_notes = $4, decided_at = now()
        WHERE id = $1`,
      [appealId, outcome, auth.userId, notes],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('claim', $1, 'appealing', $2, $3, $4, $5)`,
      [claim.id, claimStatus, auth.userId, `Appeal ${outcome}`, JSON.stringify({ appealId, notes })],
    );
    await recordAudit(client, context, {
      action: `appeal.${outcome}`,
      entityType: 'claim',
      entityId: claim.id,
      before: { claimStatus: currentClaim.status, appealStatus: lockedAppeal.rows[0]!.status },
      after: { claimStatus, appealStatus: outcome, notes },
    });
    await enqueueOutbox(client, {
      eventType: `appeal.${outcome}`,
      aggregateType: 'claim',
      aggregateId: claim.id,
      dedupeKey: `appeal.decision:${appealId}`,
      payload: { claimId: claim.id, appealId, outcome },
    });
    return undefined;
  });
  return getClaimDetail(auth, claim.id);
}

export async function getClaimTimeline(auth: AuthContext, claimId: string): Promise<ReturnType<typeof mapTimeline>[]> {
  const claim = await loadClaimRow(claimId);
  if (!canAccessClaim(auth, claim)) throw new ForbiddenError('You do not have access to this claim');
  const rows = await queryMany<TimelineRow>(
    `SELECT we.*, u.full_name AS actor_name
       FROM workflow_events we LEFT JOIN users u ON u.id = we.actor_id
      WHERE we.aggregate_type = 'claim' AND we.aggregate_id = $1
      ORDER BY we.created_at ASC`,
    [claimId],
  );
  return rows.map(mapTimeline);
}

/** Called by the document pipeline after a clean upload. */
export async function maybeAdvanceCompleteness(claimId: string, actorId: string | null): Promise<void> {
  const claim = await queryOne<ClaimScopeRow>(`${CLAIM_SELECT} WHERE c.id = $1`, [claimId]);
  if (!claim || claim.status !== 'completeness_check') return;
  const evidence = await getEvidenceState(claimId, claim.required_claim_documents);
  if (!evidence.complete) return;
  await withTransaction(async (client) => {
    const updated = await client.query(
      `UPDATE claims SET status = 'under_review', version = version + 1
        WHERE id = $1 AND status = 'completeness_check'`,
      [claimId],
    );
    if (!updated.rowCount) return;
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason)
       VALUES ('claim', $1, 'completeness_check', 'under_review', $2, 'All required evidence received')`,
      [claimId, actorId],
    );
  });
}

export function canTransition(from: ClaimStatus, to: ClaimStatus): boolean {
  return (CLAIM_TRANSITIONS[from] ?? []).includes(to);
}

export { getPagination };
