import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { query } from '../src/db/pool.js';
import { app, approvedClaimFixture, bearer, createSettlement, idempotencyKey } from './helpers.js';

async function paymentCount(settlementId: string): Promise<number> {
  const result = await query<{ total: number }>(
    "SELECT count(*)::int AS total FROM payments WHERE settlement_id = $1 AND status = 'success'",
    [settlementId],
  );
  return result.rows[0]?.total ?? 0;
}

describe('settlements and payments', () => {
  it('creates and pays a settlement exactly once', async () => {
    const fixture = await approvedClaimFixture();
    const created = await request(app)
      .post(`/api/v1/settlements/claims/${fixture.claimId}`)
      .set(bearer(fixture.financeToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ amount: fixture.approvedAmount })
      .expect(201);
    expect(created.body.data.status).toBe('pending');
    const settlementId = created.body.data.id as string;

    const paid = await request(app)
      .post(`/api/v1/settlements/${settlementId}/execute`)
      .set(bearer(fixture.financeToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ simulateFailure: false })
      .expect(200);
    expect(paid.body.data.status).toBe('paid');
    expect(paid.body.data.paymentReference).toBeTruthy();

    const retry = await request(app)
      .post(`/api/v1/settlements/${settlementId}/execute`)
      .set(bearer(fixture.financeToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ simulateFailure: false })
      .expect(200);
    expect(retry.body.data.paymentReference).toBe(paid.body.data.paymentReference);
    expect(await paymentCount(settlementId)).toBe(1);

    const claim = await request(app)
      .get(`/api/v1/claims/${fixture.claimId}`)
      .set(bearer(fixture.claimsToken))
      .expect(200);
    expect(claim.body.data.status).toBe('settled');
  });

  it('records a failed provider attempt without settling the claim', async () => {
    const fixture = await approvedClaimFixture();
    const settlementId = await createSettlement(fixture);

    const failed = await request(app)
      .post(`/api/v1/settlements/${settlementId}/execute`)
      .set(bearer(fixture.financeToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ simulateFailure: true });
    expect(failed.status).toBe(502);
    expect(failed.body.error.code).toBe('PAYMENT_FAILED');

    // The declined attempt is persisted for audit and retry; the claim must
    // remain approved rather than being marked settled.
    const settlement = await request(app)
      .get(`/api/v1/settlements/${settlementId}`)
      .set(bearer(fixture.financeToken))
      .expect(200);
    expect(settlement.body.data.status).toBe('failed');
    expect(settlement.body.data.payments.length).toBeGreaterThan(0);
    expect(settlement.body.data.payments[0].status).toBe('failed');

    const claim = await request(app)
      .get(`/api/v1/claims/${fixture.claimId}`)
      .set(bearer(fixture.claimsToken))
      .expect(200);
    expect(claim.body.data.status).toBe('approved');
  });

  it('refuses a second active settlement and over-approved amounts', async () => {
    const fixture = await approvedClaimFixture();
    const settlementId = await createSettlement(fixture);
    expect(settlementId).toBeTruthy();

    const duplicate = await request(app)
      .post(`/api/v1/settlements/claims/${fixture.claimId}`)
      .set(bearer(fixture.financeToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ amount: fixture.approvedAmount });
    expect(duplicate.status).toBe(409);

    const over = await request(app)
      .post(`/api/v1/settlements/claims/${fixture.claimId}`)
      .set(bearer(fixture.financeToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ amount: (Number(fixture.approvedAmount) + 100).toFixed(2) });
    expect(over.status).toBe(422);
  });

  it('applies separation of duties and role checks', async () => {
    const fixture = await approvedClaimFixture();

    const claimsOfficer = await request(app)
      .post(`/api/v1/settlements/claims/${fixture.claimId}`)
      .set(bearer(fixture.claimsToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ amount: fixture.approvedAmount });
    expect(claimsOfficer.status).toBe(403);

    const customer = await request(app)
      .get('/api/v1/settlements')
      .set(bearer(fixture.customerToken));
    expect(customer.status).toBe(403);

    const belowApproved = (Number(fixture.approvedAmount) - 100).toFixed(2);
    const partialByFinance = await request(app)
      .post(`/api/v1/settlements/claims/${fixture.claimId}`)
      .set(bearer(fixture.financeToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ amount: belowApproved, overrideReason: 'Customer agreed to a reduced settlement amount' });
    expect(partialByFinance.status).toBe(403);

    const partialNoReason = await request(app)
      .post(`/api/v1/settlements/claims/${fixture.claimId}`)
      .set(bearer(fixture.adminToken))
      .set('Idempotency-Key', idempotencyKey())
      .send({ amount: belowApproved });
    expect(partialNoReason.status).toBe(422);
  });

  it('allows only one of two concurrent payment attempts', async () => {
    const fixture = await approvedClaimFixture();
    const settlementId = await createSettlement(fixture);
    const [left, right] = await Promise.all([
      request(app)
        .post(`/api/v1/settlements/${settlementId}/execute`)
        .set(bearer(fixture.financeToken))
        .set('Idempotency-Key', idempotencyKey())
        .send({ simulateFailure: false }),
      request(app)
        .post(`/api/v1/settlements/${settlementId}/execute`)
        .set(bearer(fixture.financeToken))
        .set('Idempotency-Key', idempotencyKey())
        .send({ simulateFailure: false }),
    ]);
    // If the requests overlap, the loser sees `processing` and gets 409. If the
    // first has already committed by the time the second starts, the retry is a
    // safe idempotent replay and gets 200. Either way only one payment is made.
    const statuses = [left.status, right.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect([200, 409]).toContain(statuses[1]);
    expect(await paymentCount(settlementId)).toBe(1);
  });
});
