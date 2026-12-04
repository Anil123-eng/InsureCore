import type { VerificationResult } from '@insurecore/shared';
import { queryOne, withTransaction } from '../../db/pool.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../lib/errors.js';
import { recordAudit, type AuditContext } from '../../lib/audit.js';
import { enqueueOutbox } from '../../lib/outbox.js';
import { mapCustomer, type CustomerRow } from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { getSelfCustomerId } from '../../lib/access.js';

/**
 * Sandbox identity provider. A document number starting with `FAIL` simulates
 * a failed check; everything else verifies with a confidence score. The same
 * contract is used by the real provider adapter.
 */
async function callIdentityProvider(documentNumber: string): Promise<{
  status: 'verified' | 'failed';
  score: number;
  providerRef: string;
  details: Record<string, unknown>;
}> {
  const failed = documentNumber.toUpperCase().startsWith('FAIL');
  return {
    status: failed ? 'failed' : 'verified',
    score: failed ? 12 : 92,
    providerRef: `idv_${Math.random().toString(36).slice(2, 12)}`,
    details: { sandbox: true, checks: ['document_authenticity', 'liveness', 'watchlist'] },
  };
}

export async function verifyIdentity(
  auth: AuthContext,
  customerId: string,
  documentNumber: string | undefined,
  context: AuditContext,
): Promise<VerificationResult> {
  const customer = await queryOne<CustomerRow>('SELECT * FROM customers WHERE id = $1', [customerId]);
  if (!customer) throw new NotFoundError('Customer');

  if (auth.role === 'policyholder') {
    const selfId = await getSelfCustomerId(auth);
    if (selfId !== customerId) throw new ForbiddenError('You can only verify your own identity');
  } else if (auth.role === 'agent') {
    if (customer.agent_id && customer.agent_id !== auth.userId) {
      throw new ForbiddenError('This customer belongs to another agent');
    }
  } else if (auth.role !== 'admin' && auth.role !== 'underwriter') {
    throw new ForbiddenError('Only an agent, underwriter or administrator can verify identity');
  }

  if (customer.kyc_status === 'verified') {
    throw new ConflictError('This customer is already identity-verified');
  }

  const result = await callIdentityProvider(documentNumber ?? customer.national_id_last4);

  const updated = await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO kyc_verifications
         (customer_id, provider, provider_ref, status, score, details, requested_by)
       VALUES ($1,'sandbox',$2,$3,$4,$5,$6)`,
      [
        customerId,
        result.providerRef,
        result.status,
        result.score,
        JSON.stringify(result.details),
        auth.userId,
      ],
    );
    const row = await client.query<CustomerRow>(
      `UPDATE customers SET kyc_status = $2 WHERE id = $1 RETURNING *`,
      [customerId, result.status],
    );
    await recordAudit(client, context, {
      action: `kyc.${result.status}`,
      entityType: 'customer',
      entityId: customerId,
      before: { kycStatus: customer.kyc_status },
      after: { kycStatus: result.status, score: result.score, providerRef: result.providerRef },
    });
    await enqueueOutbox(client, {
      eventType: result.status === 'verified' ? 'kyc.verified' : 'kyc.failed',
      aggregateType: 'customer',
      aggregateId: customerId,
      dedupeKey: `kyc:${result.providerRef}`,
      payload: { customerId, status: result.status, score: result.score },
    });
    return row.rows[0]!;
  });

  return {
    customerId,
    status: result.status,
    score: result.score,
    provider: 'sandbox',
    providerReference: result.providerRef,
    customer: mapCustomer(updated, { revealPii: true }),
  };
}
