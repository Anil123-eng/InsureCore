import type { PoolClient } from 'pg';
import type { QuoteRequestInput, Role } from '@insurecore/shared';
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
import { addDays, addMonths, ageOnDate, todayIso } from '../../lib/dates.js';
import { fromCents, toCents } from '../../lib/money.js';
import { getPagination, orderBy, searchPattern } from '../../lib/pagination.js';
import {
  mapCustomer,
  mapPolicy,
  mapQuote,
  type CoverageRow,
  type CustomerRow,
  type PolicyCoverageRow,
  type PolicyRow,
  type QuoteRow,
} from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { assertCustomerRead, getSelfCustomerId } from '../../lib/access.js';
import { getProductForQuote, getRatingRuleForProduct } from '../products/service.js';
import { calculatePremium } from '../../services/premiumClient.js';

interface ScopeRow extends QuoteRow {
  customer_user_id: string | null;
  customer_agent_id: string | null;
}

function scopeFor(auth: AuthContext): { clause: string; params: unknown[] } {
  if (auth.role === 'policyholder') {
    return { clause: 'c.user_id = $1', params: [auth.userId] };
  }
  if (auth.role === 'agent') {
    return { clause: '(c.agent_id = $1 OR q.created_by = $1)', params: [auth.userId] };
  }
  return { clause: '', params: [] };
}

function canAccess(auth: AuthContext, row: ScopeRow): boolean {
  if (auth.role === 'policyholder') return row.customer_user_id === auth.userId;
  if (auth.role === 'agent') {
    return row.customer_agent_id === auth.userId || row.created_by === auth.userId;
  }
  return true;
}

const QUOTE_SELECT = `
  SELECT q.*, c.full_name AS customer_name, c.user_id AS customer_user_id,
         c.agent_id AS customer_agent_id,
         p.name AS product_name, p.code AS product_code
    FROM quotes q
    JOIN customers c ON c.id = q.customer_id
    JOIN products p ON p.id = q.product_id
`;

export async function listQuotes(
  auth: AuthContext,
  filters: { page: number; pageSize: number; offset: number; q?: string; sort?: string; status?: string; productId?: string },
): Promise<{ items: ReturnType<typeof mapQuote>[]; total: number }> {
  const scope = scopeFor(auth);
  const conditions: string[] = [];
  const params: unknown[] = [...scope.params];
  let index = params.length + 1;

  if (scope.clause) conditions.push(scope.clause);
  if (filters.status) {
    conditions.push(`q.status = $${index++}`);
    params.push(filters.status);
  }
  if (filters.productId) {
    conditions.push(`q.product_id = $${index++}`);
    params.push(filters.productId);
  }
  if (filters.q) {
    conditions.push(`(q.quote_number ILIKE $${index} OR c.full_name ILIKE $${index} OR p.name ILIKE $${index})`);
    params.push(searchPattern(filters.q));
    index += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total
       FROM quotes q
       JOIN customers c ON c.id = q.customer_id
       JOIN products p ON p.id = q.product_id
       ${where}`,
    params,
  );
  const rows = await queryMany<ScopeRow>(
    `${QUOTE_SELECT} ${where}
      ORDER BY ${orderBy(filters.sort, 'q.created_at DESC')}
      LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );

  return { items: rows.map(mapQuote), total: total?.total ?? 0 };
}

export async function getQuote(auth: AuthContext, quoteId: string): Promise<ReturnType<typeof mapQuote>> {
  const row = await queryOne<ScopeRow>(`${QUOTE_SELECT} WHERE q.id = $1`, [quoteId]);
  if (!row) throw new NotFoundError('Quote');
  if (!canAccess(auth, row)) throw new ForbiddenError('You do not have access to this quote');
  return mapQuote(row);
}

async function resolveCustomerForQuote(
  auth: AuthContext,
  requestedCustomerId: string | undefined,
): Promise<CustomerRow> {
  if (auth.role === 'policyholder') {
    const selfId = await getSelfCustomerId(auth);
    if (!selfId) throw new ConflictError('Complete your customer profile before requesting a quote');
    if (requestedCustomerId && requestedCustomerId !== selfId) {
      throw new ForbiddenError('You can only request quotes for your own policy');
    }
    const row = await queryOne<CustomerRow>('SELECT * FROM customers WHERE id = $1', [selfId]);
    if (!row) throw new NotFoundError('Customer');
    return row;
  }

  if (!requestedCustomerId) {
    throw new ValidationError('customerId is required when a staff member creates a quote');
  }
  const access = await assertCustomerRead(auth, requestedCustomerId);
  const row = await queryOne<CustomerRow>('SELECT * FROM customers WHERE id = $1', [access.id]);
  if (!row) throw new NotFoundError('Customer');
  return row;
}

function allocateCoveragePremiums(
  requested: Array<{
    coverageOptionId: string;
    code: string;
    name: string;
    limitAmount: string;
    deductibleAmount: string;
    premiumFactor: number;
  }>,
  subtotal: string,
  lines: Array<{ code: string; amount: string }>,
): Array<{ coverageOptionId: string; code: string; name: string; limitAmount: string; deductibleAmount: string; premiumAmount: string }> {
  const lineByCode = new Map(lines.map((line) => [line.code, line.amount]));
  const missing = requested.filter((item) => !lineByCode.has(`coverage:${item.code}`));
  const weights = requested.map((item) => Number(item.limitAmount) * item.premiumFactor);
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  let remaining = toCents(subtotal);

  return requested.map((item, position) => {
    const direct = lineByCode.get(`coverage:${item.code}`);
    if (direct) {
      const cents = toCents(direct);
      remaining -= cents;
      return { ...item, premiumAmount: fromCents(cents) };
    }
    const isLast = position === requested.length - 1;
    const cents = isLast
      ? remaining
      : Math.round((toCents(subtotal) * (weights[position] ?? 0)) / (weightTotal || 1));
    return { ...item, premiumAmount: fromCents(Math.max(0, cents)) };
  });
}

export async function createQuote(
  auth: AuthContext,
  input: QuoteRequestInput,
  context: AuditContext,
  requestId: string,
): Promise<ReturnType<typeof mapQuote>> {
  const customer = await resolveCustomerForQuote(auth, input.customerId);
  const { product, coverages } = await getProductForQuote(input.productId);
  const rule = await getRatingRuleForProduct(product.id, todayIso());

  const selectedIds = input.coverages.map((selection) => selection.coverageOptionId);
  if (new Set(selectedIds).size !== selectedIds.length) {
    throw new ValidationError('Each coverage can only be selected once');
  }
  const byId = new Map(coverages.map((coverage) => [coverage.id, coverage]));
  const selected: Array<{
    coverageOptionId: string;
    code: string;
    name: string;
    limitAmount: string;
    deductibleAmount: string;
    premiumFactor: number;
    premiumAmount?: string;
  }> = [];

  for (const selection of input.coverages) {
    const coverage = byId.get(selection.coverageOptionId);
    if (!coverage || !coverage.active) {
      throw new ValidationError('A selected coverage is not available for this product');
    }
    const limitAmount = selection.limitAmount ?? coverage.limit_amount;
    const deductibleAmount = selection.deductibleAmount ?? coverage.deductible_amount;
    if (toCents(limitAmount) > toCents(coverage.limit_amount)) {
      throw new ValidationError(`Limit for ${coverage.name} cannot exceed ${coverage.limit_amount}`);
    }
    if (toCents(deductibleAmount) < toCents(coverage.deductible_amount)) {
      throw new ValidationError(`Deductible for ${coverage.name} cannot be below ${coverage.deductible_amount}`);
    }
    if (toCents(deductibleAmount) >= toCents(limitAmount)) {
      throw new ValidationError(`Deductible for ${coverage.name} must be below the coverage limit`);
    }
    selected.push({
      coverageOptionId: coverage.id,
      code: coverage.code,
      name: coverage.name,
      limitAmount,
      deductibleAmount,
      premiumFactor: Number(coverage.premium_factor),
    });
  }

  for (const coverage of coverages) {
    if (coverage.mandatory && !selected.some((item) => item.coverageOptionId === coverage.id)) {
      throw new ValidationError(`The mandatory coverage ${coverage.name} must be selected`);
    }
  }

  const age = ageOnDate(customer.date_of_birth, todayIso());
  const premium = await calculatePremium(
    {
      productCode: product.code,
      ratingVersion: rule.version,
      ratingConfig: rule.config,
      age,
      region: input.region,
      channel: auth.role === 'agent' ? 'agent' : 'online',
      termMonths: input.termMonths,
      priorClaims: input.riskDetails.priorClaims,
      coverages: selected.map((item) => ({
        code: item.code,
        limitAmount: item.limitAmount,
        deductibleAmount: item.deductibleAmount,
        premiumFactor: item.premiumFactor.toFixed(4),
      })),
    },
    requestId,
  );

  const withPremiums = allocateCoveragePremiums(selected, premium.subtotal, premium.lines);
  const validUntil = new Date(Date.now() + input.validForDays * 86_400_000);

  return withTransaction(async (client) => {
    await assertAgentCanQuote(auth, customer, client);
    const quoteNumber = await nextBusinessNumber(client, 'quote');
    const inserted = await client.query<QuoteRow>(
      `INSERT INTO quotes
         (quote_number, customer_id, product_id, status, region, billing_frequency, term_months,
          risk_details, requested_coverages, premium_breakdown, rating_version_id, rating_version,
          base_premium, taxes, fees, total_premium, valid_until, created_by)
       VALUES ($1,$2,$3,'quoted',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *, NULL::text AS customer_name, NULL::text AS product_name, NULL::text AS product_code`,
      [
        quoteNumber,
        customer.id,
        product.id,
        input.region,
        input.billingFrequency,
        input.termMonths,
        JSON.stringify(input.riskDetails),
        JSON.stringify(withPremiums),
        JSON.stringify(premium),
        rule.id,
        rule.version,
        premium.subtotal,
        premium.taxes,
        premium.fees,
        premium.total,
        validUntil,
        auth.userId,
      ],
    );
    const row = inserted.rows[0]!;
    row.customer_name = customer.full_name;
    row.product_name = product.name;
    row.product_code = product.code;

    await recordAudit(client, context, {
      action: 'quote.created',
      entityType: 'quote',
      entityId: row.id,
      after: {
        quoteNumber,
        customerId: customer.id,
        productId: product.id,
        ratingVersion: rule.version,
        totalPremium: premium.total,
      },
    });
    await enqueueOutbox(client, {
      eventType: 'quote.created',
      aggregateType: 'quote',
      aggregateId: row.id,
      dedupeKey: `quote.created:${row.id}`,
      payload: { quoteId: row.id, quoteNumber, customerId: customer.id, total: premium.total },
    });
    return mapQuote(row);
  });
}

async function assertAgentCanQuote(auth: AuthContext, customer: CustomerRow, _client: PoolClient): Promise<void> {
  if (auth.role === 'agent' && customer.agent_id && customer.agent_id !== auth.userId) {
    throw new ForbiddenError('This customer belongs to another agent');
  }
}

export async function declineQuote(
  auth: AuthContext,
  quoteId: string,
  reason: string,
  context: AuditContext,
): Promise<ReturnType<typeof mapQuote>> {
  return withTransaction(async (client) => {
    const result = await client.query<ScopeRow>(`${QUOTE_SELECT} WHERE q.id = $1 FOR UPDATE OF q`, [quoteId]);
    const row = result.rows[0];
    if (!row) throw new NotFoundError('Quote');
    if (!canAccess(auth, row)) throw new ForbiddenError('You do not have access to this quote');
    if (row.status !== 'quoted' && row.status !== 'draft') {
      throw new ConflictError(`A quote in status ${row.status} cannot be declined`);
    }
    const updated = await client.query<QuoteRow>(
      `UPDATE quotes SET status = 'declined', declined_reason = $2 WHERE id = $1 RETURNING *`,
      [quoteId, reason],
    );
    await recordAudit(client, context, {
      action: 'quote.declined',
      entityType: 'quote',
      entityId: quoteId,
      before: { status: row.status },
      after: { status: 'declined', reason },
    });
    const mapped = mapQuote({ ...updated.rows[0]!, customer_name: row.customer_name, product_name: row.product_name, product_code: row.product_code });
    return mapped;
  });
}

const COVERAGE_LOOKUP = `
  SELECT pc.*, co.code, co.name, co.waiting_period_days, co.exclusions
    FROM policy_coverages pc
    JOIN coverage_options co ON co.id = pc.coverage_option_id
   WHERE pc.policy_id = $1
   ORDER BY co.name
`;

export async function acceptQuote(
  auth: AuthContext,
  quoteId: string,
  context: AuditContext,
): Promise<ReturnType<typeof mapPolicy>> {
  return withTransaction(async (client) => {
    const result = await client.query<ScopeRow>(`${QUOTE_SELECT} WHERE q.id = $1 FOR UPDATE OF q`, [quoteId]);
    const quote = result.rows[0];
    if (!quote) throw new NotFoundError('Quote');
    if (!canAccess(auth, quote)) throw new ForbiddenError('You do not have access to this quote');

    // A quote may be accepted exactly once. Retrying the same HTTP request is
    // handled by the Idempotency-Key middleware; a new key against an already
    // accepted quote must conflict, never issue a second policy.
    if (quote.status !== 'quoted') {
      throw new ConflictError(`A quote in status ${quote.status} cannot be accepted`);
    }
    if (new Date(quote.valid_until).getTime() <= Date.now()) {
      await client.query("UPDATE quotes SET status = 'expired' WHERE id = $1", [quoteId]);
      throw new ConflictError('This quote has expired. Request a fresh quote to proceed.');
    }

    const customerResult = await client.query<CustomerRow>('SELECT * FROM customers WHERE id = $1', [quote.customer_id]);
    const customer = customerResult.rows[0];
    if (!customer) throw new NotFoundError('Customer');

    const effectiveDate = todayIso();
    const expiryDate = addDays(addMonths(effectiveDate, quote.term_months), -1);
    const policyNumber = await nextBusinessNumber(client, 'policy');

    const insertedPolicy = await client.query<PolicyRow>(
      `INSERT INTO policies
         (policy_number, customer_id, product_id, quote_id, status, effective_date, expiry_date,
          premium_amount, billing_frequency, rating_version_id, rating_version, issued_by)
       VALUES ($1,$2,$3,$4,'active',$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        policyNumber,
        quote.customer_id,
        quote.product_id,
        quote.id,
        effectiveDate,
        expiryDate,
        quote.premium_breakdown.total ?? '0.00',
        quote.billing_frequency,
        quote.rating_version_id ?? null,
        quote.rating_version,
        auth.userId,
      ],
    );
    const policy = insertedPolicy.rows[0]!;
    policy.customer_name = customer.full_name;
    policy.product_name = quote.product_name;
    policy.product_code = quote.product_code;

    for (const selection of quote.requested_coverages) {
      await client.query(
        `INSERT INTO policy_coverages
           (policy_id, coverage_option_id, limit_amount, deductible_amount, premium_amount)
         VALUES ($1,$2,$3,$4,$5)`,
        [
          policy.id,
          selection.coverageOptionId,
          selection.limitAmount,
          selection.deductibleAmount,
          selection.premiumAmount ?? '0.00',
        ],
      );
    }

    await client.query(
      `INSERT INTO insured_parties (policy_id, full_name, date_of_birth, relationship, national_id_last4)
       VALUES ($1,$2,$3,'self',$4)`,
      [policy.id, customer.full_name, customer.date_of_birth, customer.national_id_last4],
    );

    await client.query(
      `UPDATE quotes SET status = 'accepted', accepted_at = now(), policy_id = $2, version = version + 1
        WHERE id = $1`,
      [quote.id, policy.id],
    );

    await client.query(
      `INSERT INTO workflow_events (aggregate_type, aggregate_id, from_status, to_status, actor_id, reason, metadata)
       VALUES ('policy', $1, 'pending', 'active', $2, 'Quote accepted', $3)`,
      [policy.id, auth.userId, JSON.stringify({ quoteId: quote.id })],
    );

    await recordAudit(client, context, {
      action: 'policy.issued',
      entityType: 'policy',
      entityId: policy.id,
      before: { quoteStatus: quote.status },
      after: { policyNumber, quoteId: quote.id, effectiveDate, expiryDate, premium: policy.premium_amount },
    });
    await enqueueOutbox(client, {
      eventType: 'policy.issued',
      aggregateType: 'policy',
      aggregateId: policy.id,
      dedupeKey: `policy.issued:${policy.id}`,
      payload: {
        policyId: policy.id,
        policyNumber,
        customerId: customer.id,
        customerEmail: customer.email,
        premium: policy.premium_amount,
        effectiveDate,
        expiryDate,
      },
    });

    const coverages = await client.query<PolicyCoverageRow>(COVERAGE_LOOKUP, [policy.id]);
    return mapPolicy(policy, coverages.rows, [
      {
        id: 'self',
        full_name: customer.full_name,
        date_of_birth: customer.date_of_birth,
        relationship: 'self',
        national_id_last4: customer.national_id_last4,
      },
    ]);
  });
}

export async function deleteExpiredQuotes(): Promise<number> {
  const result = await queryMany<{ id: string }>(
    `UPDATE quotes SET status = 'expired'
      WHERE status = 'quoted' AND valid_until < now()
      RETURNING id`,
  );
  return result.length;
}

export { getPagination };
