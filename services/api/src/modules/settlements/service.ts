import type { PoolClient } from 'pg';
import type { Payment, Settlement, SettlementCreateInput } from '@insurecore/shared';
import { queryMany, queryOne, withTransaction } from '../../db/pool.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PaymentError,
  ValidationError,
} from '../../lib/errors.js';
import { recordAudit, type AuditContext } from '../../lib/audit.js';
import { enqueueOutbox } from '../../lib/outbox.js';
import { nextBusinessNumber } from '../../lib/ids.js';
import { fromCents, toCents } from '../../lib/money.js';
import { getPagination, orderBy, searchPattern } from '../../lib/pagination.js';
import {
  mapPayment,
  mapSettlement,
  type PaymentRow,
  type SettlementRow,
} from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { charge } from '../../services/integrations/paymentProvider.js';
import { settlementsTotal } from '../../lib/metrics.js';

interface SettlementScopeRow extends SettlementRow {
  customer_user_id: string | null;
  customer_agent_id: string | null;
  approved_amount: string;
  claim_status: string;
  decided_by: string | null;
}

const SETTLEMENT_SELECT = `
  SELECT s.*, c.claim_number, c.approved_amount, c.status AS claim_status, c.decided_by,
         cu.user_id AS customer_user_id, cu.agent_id AS customer_agent_id
    FROM settlements s
    JOIN claims c ON c.id = s.claim_id
    JOIN customers cu ON cu.id = c.customer_id
`;

function assertFinance(auth: AuthContext): void {
  if (auth.role !== 'finance_officer' && auth.role !== 'admin') {
    throw new ForbiddenError('Only a finance officer or administrator may manage settlements');
  }
}

export async function listSettlements(
  auth: AuthContext,
  filters: {
    page: number;
    pageSize: number;
    offset: number;
    q?: string;
    sort?: string;
    status?: string;
  },
): Promise<{ items: Settlement[]; total: number }> {
  if (auth.role !== 'finance_officer' && auth.role !== 'admin' && auth.role !== 'claims_officer') {
    throw new ForbiddenError('You do not have access to settlements');
  }
  const conditions: string[] = [];
  const params: unknown[] = [];
  let index = 1;
  if (filters.status) {
    conditions.push(`s.status = $${index++}`);
    params.push(filters.status);
  }
  if (filters.q) {
    conditions.push(`(s.settlement_number ILIKE $${index} OR c.claim_number ILIKE $${index})`);
    params.push(searchPattern(filters.q));
    index += 1;
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM settlements s JOIN claims c ON c.id = s.claim_id ${where}`,
    params,
  );
  const rows = await queryMany<SettlementRow>(
    `SELECT s.*, c.claim_number FROM settlements s JOIN claims c ON c.id = s.claim_id
       ${where}
       ORDER BY ${orderBy(filters.sort, 's.created_at DESC')}
       LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );
  return { items: rows.map(mapSettlement), total: total?.total ?? 0 };
}

export async function getSettlement(
  auth: AuthContext,
  settlementId: string,
): Promise<Settlement & { payments: Payment[] }> {
  if (!['finance_officer', 'admin', 'claims_officer'].includes(auth.role)) {
    throw new ForbiddenError('You do not have access to settlements');
  }
  const row = await queryOne<SettlementRow>(
    `SELECT s.*, c.claim_number FROM settlements s JOIN claims c ON c.id = s.claim_id WHERE s.id = $1`,
    [settlementId],
  );
  if (!row) throw new NotFoundError('Settlement');
  const payments = await queryMany<PaymentRow>(
    'SELECT * FROM payments WHERE settlement_id = $1 ORDER BY created_at DESC',
    [settlementId],
  );
  return { ...mapSettlement(row), payments: payments.map(mapPayment) };
}

/**
 * Creates the single live settlement for a decided claim. The partial unique
 * index `settlements_one_active_per_claim` is the concurrency backstop, so two
 * finance officers clicking "settle" at the same time cannot both succeed.
 */
export async function createSettlement(
  auth: AuthContext,
  claimId: string,
  input: SettlementCreateInput,
  idempotencyKey: string | null,
  context: AuditContext,
): Promise<Settlement> {
  assertFinance(auth);
  if (!idempotencyKey) {
    throw new ValidationError('An Idempotency-Key is required to create a settlement');
  }

  return withTransaction(async (client) => {
    const claimResult = await client.query<{
      id: string;
      claim_number: string;
      status: string;
      approved_amount: string;
      decided_by: string | null;
      customer_id: string;
    }>('SELECT * FROM claims WHERE id = $1 FOR UPDATE', [claimId]);
    const claim = claimResult.rows[0];
    if (!claim) throw new NotFoundError('Claim');
    if (!['approved', 'partially_approved'].includes(claim.status)) {
      throw new ConflictError(`A claim in status ${claim.status} cannot be settled`);
    }
    if (toCents(claim.approved_amount) <= 0) {
      throw new ConflictError('The claim has no approved amount to settle');
    }
    if (claim.decided_by && claim.decided_by === auth.userId && auth.role !== 'admin') {
      throw new ForbiddenError('Separation of duties: the decision-maker cannot settle this claim');
    }

    const amountCents = toCents(input.amount);
    const approvedCents = toCents(claim.approved_amount);
    if (amountCents > approvedCents) {
      throw new ValidationError(
        `The settlement cannot exceed the approved amount of ${claim.approved_amount}`,
      );
    }
    if (amountCents < approvedCents) {
      if (!input.overrideReason) {
        throw new ValidationError('A partial settlement requires an overrideReason');
      }
      if (auth.role !== 'admin') {
        throw new ForbiddenError('Only an administrator may settle below the approved amount');
      }
    }

    const live = await client.query(
      "SELECT 1 FROM settlements WHERE claim_id = $1 AND status IN ('pending','processing','paid')",
      [claimId],
    );
    if (live.rowCount) {
      throw new ConflictError('This claim already has an active settlement');
    }

    const settlementNumber = await nextBusinessNumber(client, 'settlement');
    const inserted = await client.query<SettlementRow>(
      `INSERT INTO settlements
         (settlement_number, claim_id, amount, status, approved_by, idempotency_key, notes)
       VALUES ($1,$2,$3,'pending',$4,$5,$6)
       RETURNING *`,
      [settlementNumber, claimId, fromCents(amountCents), auth.userId, idempotencyKey, input.notes ?? null],
    );
    const settlement = inserted.rows[0]!;
    settlement.claim_number = claim.claim_number;

    await recordAudit(client, context, {
      action: 'settlement.created',
      entityType: 'settlement',
      entityId: settlement.id,
      after: {
        settlementNumber,
        claimId,
        amount: settlement.amount,
        approvedAmount: claim.approved_amount,
        overrideReason: input.overrideReason ?? null,
      },
    });
    await enqueueOutbox(client, {
      eventType: 'settlement.created',
      aggregateType: 'settlement',
      aggregateId: settlement.id,
      dedupeKey: `settlement.created:${settlement.id}`,
      payload: { settlementId: settlement.id, claimId, amount: settlement.amount },
    });
    return mapSettlement(settlement);
  });
}

/**
 * Executes a pending settlement. The external charge happens outside the
 * database transaction; the settlement is first marked `processing`, then the
 * provider result is applied under a row lock. Payment and settlement tables
 * both enforce uniqueness, so a replay cannot pay twice.
 */
export async function executeSettlement(
  auth: AuthContext,
  settlementId: string,
  options: { simulateFailure: boolean },
  idempotencyKey: string | null,
  context: AuditContext,
): Promise<Settlement & { payment?: Payment }> {
  assertFinance(auth);

  const prepared = await withTransaction(async (client) => {
    const result = await client.query<SettlementScopeRow>(
      `${SETTLEMENT_SELECT} WHERE s.id = $1 FOR UPDATE OF s`,
      [settlementId],
    );
    const settlement = result.rows[0];
    if (!settlement) throw new NotFoundError('Settlement');
    if (settlement.status === 'paid') {
      const payment = await client.query<PaymentRow>(
        "SELECT * FROM payments WHERE settlement_id = $1 AND status = 'success' ORDER BY created_at DESC LIMIT 1",
        [settlementId],
      );
      return { alreadyPaid: true as const, settlement, payment: payment.rows[0] ?? null };
    }
    if (settlement.status === 'reversed') {
      throw new ConflictError('A reversed settlement cannot be executed');
    }
    if (!['pending', 'failed'].includes(settlement.status)) {
      throw new ConflictError(`A settlement in status ${settlement.status} cannot be executed`);
    }
    if (!['approved', 'partially_approved'].includes(settlement.claim_status)) {
      throw new ConflictError(`The claim is ${settlement.claim_status} and cannot be paid`);
    }
    if (toCents(settlement.amount) > toCents(settlement.approved_amount)) {
      throw new ConflictError('The settlement exceeds the approved claim amount');
    }

    const updated = await client.query<SettlementRow>(
      `UPDATE settlements
          SET status = 'processing', executed_by = $2, failure_reason = NULL, version = version + 1
        WHERE id = $1 RETURNING *`,
      [settlementId, auth.userId],
    );
    return { alreadyPaid: false as const, settlement: { ...settlement, ...updated.rows[0]! } };
  });

  if (prepared.alreadyPaid) {
    return {
      ...mapSettlement(prepared.settlement),
      payment: prepared.payment ? mapPayment(prepared.payment) : undefined,
    };
  }

  const attemptKey = idempotencyKey ?? `settlement:${settlementId}:v${prepared.settlement.version ?? 1}`;
  const chargeResult = await charge({
    settlementId,
    amount: prepared.settlement.amount,
    currency: 'USD',
    reference: `stl_${settlementId}`,
    idempotencyKey: attemptKey,
    simulateFailure: options.simulateFailure,
  });

  const applied = await withTransaction(async (client) => {
    const locked = await client.query<SettlementRow>(
      'SELECT * FROM settlements WHERE id = $1 FOR UPDATE',
      [settlementId],
    );
    const settlement = locked.rows[0];
    if (!settlement) throw new NotFoundError('Settlement');
    if (settlement.status === 'paid') {
      const existing = await client.query<PaymentRow>(
        "SELECT * FROM payments WHERE settlement_id = $1 AND status = 'success' ORDER BY created_at DESC LIMIT 1",
        [settlementId],
      );
      return { settlement, payment: existing.rows[0] ?? null };
    }

    const payment = await client.query<PaymentRow>(
      `INSERT INTO payments
         (settlement_id, provider, provider_reference, amount, status, idempotency_key, request_hash, response)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (provider, provider_reference) DO UPDATE SET status = EXCLUDED.status
       RETURNING *`,
      [
        settlementId,
        chargeResult.provider,
        chargeResult.providerReference,
        chargeResult.amount,
        chargeResult.status === 'success' ? 'success' : 'failed',
        attemptKey,
        attemptKey,
        JSON.stringify(chargeResult.raw),
      ],
    );

    if (chargeResult.status !== 'success') {
      const failed = await client.query<SettlementRow>(
        `UPDATE settlements SET status = 'failed', failure_reason = $2, version = version + 1
          WHERE id = $1 RETURNING *`,
        [settlementId, chargeResult.failureReason ?? 'Provider declined the payment'],
      );
      await recordAudit(client, context, {
        action: 'settlement.payment_failed',
        entityType: 'settlement',
        entityId: settlementId,
        after: { reason: chargeResult.failureReason, providerReference: chargeResult.providerReference },
      });
      settlementsTotal.inc({ status: 'failed' });
      // Commit the failed attempt and audit trail, then signal the provider
      // failure to the caller. Throwing here would roll the whole attempt back
      // and lose the evidence that the payment was declined.
      return {
        failed: true as const,
        reason: chargeResult.failureReason ?? 'The payment provider declined the payment',
        providerReference: chargeResult.providerReference,
      };
    }

    const paid = await client.query<SettlementRow>(
      `UPDATE settlements
          SET status = 'paid', payment_reference = $2, failure_reason = NULL, version = version + 1
        WHERE id = $1 RETURNING *`,
      [settlementId, chargeResult.providerReference],
    );
    await client.query(
      `UPDATE claims
          SET status = 'settled', settled_at = now(), version = version + 1
        WHERE id = $1 AND status IN ('approved','partially_approved')`,
      [settlement.claim_id],
    );
    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('claim', $1, 'approved', 'settled', $2, 'Settlement paid', $3)`,
      [settlement.claim_id, auth.userId, JSON.stringify({ settlementId, paymentReference: chargeResult.providerReference })],
    );
    await recordAudit(client, context, {
      action: 'settlement.paid',
      entityType: 'settlement',
      entityId: settlementId,
      before: { status: settlement.status },
      after: {
        status: 'paid',
        amount: settlement.amount,
        providerReference: chargeResult.providerReference,
      },
    });
    await enqueueOutbox(client, {
      eventType: 'settlement.paid',
      aggregateType: 'settlement',
      aggregateId: settlementId,
      dedupeKey: `settlement.paid:${settlementId}`,
      payload: {
        settlementId,
        claimId: settlement.claim_id,
        amount: settlement.amount,
        paymentReference: chargeResult.providerReference,
      },
    });
    settlementsTotal.inc({ status: 'paid' });
    return { settlement: paid.rows[0]!, payment: payment.rows[0] ?? null };
  });

  if ('failed' in applied && applied.failed) {
    throw new PaymentError(applied.reason, {
      settlementId,
      providerReference: applied.providerReference,
    });
  }

  return {
    ...mapSettlement(applied.settlement),
    payment: applied.payment ? mapPayment(applied.payment) : undefined,
  };
}

/**
 * Applies an authenticated provider webhook. `payment_events` row uniqueness
 * makes replays harmless; settlement state transitions are checked under a lock.
 */
export async function applyPaymentWebhook(
  event: {
    eventId: string;
    type: 'payment.succeeded' | 'payment.failed' | 'payment.reversed';
    providerReference: string;
    amount: string;
    occurredAt: string;
  },
  context: AuditContext,
): Promise<{ applied: boolean; duplicate: boolean }> {
  return withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO payment_events (provider, provider_event_id, event_type, payload)
       VALUES ('sandbox', $1, $2, $3)
       ON CONFLICT (provider, provider_event_id) DO NOTHING
       RETURNING id`,
      [event.eventId, event.type, JSON.stringify(event)],
    );
    if (inserted.rowCount === 0) {
      return { applied: false, duplicate: true };
    }

    const paymentResult = await client.query<PaymentRow & { settlement_id: string }>(
      'SELECT * FROM payments WHERE provider_reference = $1 FOR UPDATE',
      [event.providerReference],
    );
    const payment = paymentResult.rows[0];
    if (!payment) {
      throw new NotFoundError('Payment');
    }
    if (toCents(event.amount) !== toCents(payment.amount)) {
      throw new ConflictError('The webhook amount does not match the recorded payment');
    }

    const settlementResult = await client.query<SettlementRow>(
      'SELECT * FROM settlements WHERE id = $1 FOR UPDATE',
      [payment.settlement_id],
    );
    const settlement = settlementResult.rows[0];
    if (!settlement) throw new NotFoundError('Settlement');

    const paymentStatus =
      event.type === 'payment.succeeded'
        ? 'success'
        : event.type === 'payment.failed'
          ? 'failed'
          : 'reversed';
    await client.query('UPDATE payments SET status = $2 WHERE id = $1', [payment.id, paymentStatus]);

    if (event.type === 'payment.succeeded' && settlement.status !== 'paid') {
      await client.query(
        "UPDATE settlements SET status = 'paid', payment_reference = $2 WHERE id = $1",
        [settlement.id, event.providerReference],
      );
      await client.query(
        `UPDATE claims SET status = 'settled', settled_at = COALESCE(settled_at, now())
          WHERE id = $1 AND status IN ('approved','partially_approved')`,
        [settlement.claim_id],
      );
    } else if (event.type === 'payment.failed' && settlement.status === 'processing') {
      await client.query("UPDATE settlements SET status = 'failed' WHERE id = $1", [settlement.id]);
    } else if (event.type === 'payment.reversed' && settlement.status === 'paid') {
      await client.query("UPDATE settlements SET status = 'reversed' WHERE id = $1", [settlement.id]);
    }

    await client.query('UPDATE payment_events SET processed_at = now() WHERE provider_event_id = $1', [
      event.eventId,
    ]);
    await recordAudit(client, context, {
      action: `payment.webhook.${event.type}`,
      entityType: 'settlement',
      entityId: settlement.id,
      after: { eventId: event.eventId, amount: event.amount, providerReference: event.providerReference },
    });
    return { applied: true, duplicate: false };
  });
}

export { getPagination, type SettlementScopeRow, type PoolClient };
