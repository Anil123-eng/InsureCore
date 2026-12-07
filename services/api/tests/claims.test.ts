import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { query } from '../src/db/pool.js';
import {
  app,
  approvedClaimFixture,
  bearer,
  idempotencyKey,
  login,
  seeded,
  submittedClaimFixture,
  uploadPolicyDocument,
} from './helpers.js';

const decisionBody = (assessmentId: string) => ({
  decision: 'approve' as const,
  approvedAmount: '500.00',
  reason: 'Coverage confirmed and evidence complete; approving the assessed payable amount.',
  assessmentId,
});

async function decisionCount(claimId: string): Promise<number> {
  const result = await query<{ total: number }>(
    'SELECT count(*)::int AS total FROM claim_decisions WHERE claim_id = $1',
    [claimId],
  );
  return result.rows[0]?.total ?? 0;
}

describe('claims workflow', () => {
  it('submits a claim with complete evidence and records the workflow event', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const policy = await request(app)
      .get(`/api/v1/policies/${seed.policyId}`)
      .set(bearer(customer.token))
      .expect(200);
    const coverage = policy.body.data.coverages[0];

    const documentIds: string[] = [];
    for (const type of ['proof_of_loss', 'identity', 'police_report', 'photo']) {
      const uploaded = await uploadPolicyDocument(customer.token, seed.policyId, type, { marker: type });
      expect(uploaded.status).toBe(201);
      documentIds.push(uploaded.body.data.id);
    }

    const incidentDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const created = await request(app)
      .post('/api/v1/claims')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        policyId: seed.policyId,
        claimType: 'accident',
        incidentDate,
        description: 'Collision at a junction during heavy rain; third party details recorded.',
        claimAmount: '1000.00',
        coverages: [{ policyCoverageId: coverage.id, claimedAmount: '1000.00' }],
        documentIds,
      })
      .expect(201);

    expect(created.body.data.status).toBe('under_review');
    expect(created.body.data.evidence.complete).toBe(true);
    expect(created.body.data.documents).toHaveLength(4);

    const timeline = await request(app)
      .get(`/api/v1/claims/${created.body.data.id}/timeline`)
      .set(bearer(customer.token))
      .expect(200);
    expect(timeline.body.data[0].toStatus).toBe('under_review');
  });

  it('keeps an under-documented claim in completeness_check and lists what is missing', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const policy = await request(app)
      .get(`/api/v1/policies/${seed.policyId}`)
      .set(bearer(customer.token))
      .expect(200);
    const coverage = policy.body.data.coverages[0];

    const created = await request(app)
      .post('/api/v1/claims')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        policyId: seed.policyId,
        claimType: 'accident',
        incidentDate: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10),
        description: 'Minor collision with a parked vehicle; photographs to follow shortly.',
        claimAmount: '500.00',
        coverages: [{ policyCoverageId: coverage.id, claimedAmount: '500.00' }],
        documentIds: [],
      })
      .expect(201);

    expect(created.body.data.status).toBe('completeness_check');
    expect(created.body.data.evidence.complete).toBe(false);
    expect(created.body.data.evidence.missing.length).toBeGreaterThan(0);
  });

  it('rejects claims outside the policy period, with mismatched totals and forged coverages', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const policy = await request(app)
      .get(`/api/v1/policies/${seed.policyId}`)
      .set(bearer(customer.token))
      .expect(200);
    const coverage = policy.body.data.coverages[0];

    const outside = await request(app)
      .post('/api/v1/claims')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        policyId: seed.policyId,
        claimType: 'accident',
        incidentDate: '2000-01-01',
        description: 'This loss predates the policy by many years and must be rejected.',
        claimAmount: '100.00',
        coverages: [{ policyCoverageId: coverage.id, claimedAmount: '100.00' }],
        documentIds: [],
      });
    expect(outside.status).toBe(409);

    const mismatch = await request(app)
      .post('/api/v1/claims')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        policyId: seed.policyId,
        claimType: 'theft',
        incidentDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
        description: 'Theft of vehicle contents overnight from a locked garage.',
        claimAmount: '1000.00',
        coverages: [{ policyCoverageId: coverage.id, claimedAmount: '900.00' }],
        documentIds: [],
      });
    expect(mismatch.status).toBe(422);

    const forged = await request(app)
      .post('/api/v1/claims')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        policyId: seed.policyId,
        claimType: 'fire',
        incidentDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
        description: 'Fire damage reported at the insured address during the night.',
        claimAmount: '100.00',
        coverages: [{ policyCoverageId: '00000000-0000-4000-8000-000000000000', claimedAmount: '100.00' }],
        documentIds: [],
      });
    expect(forged.status).toBe(422);
  });

  it('refuses claim decisions from policyholders and cross-customer reads', async () => {
    const fixture = await approvedClaimFixture();
    const forbiddenDecision = await request(app)
      .post(`/api/v1/claims/${fixture.claimId}/decision`)
      .set(bearer(fixture.customerToken))
      .set('Idempotency-Key', idempotencyKey())
      .send(decisionBody(fixture.assessmentId));
    expect(forbiddenDecision.status).toBe(403);

    const strangerEmail = `stranger-${Date.now()}@example.com`;
    const strangerPassword = 'StrongPass123!';
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: strangerEmail,
        password: strangerPassword,
        fullName: 'Lerato Khumalo',
        phone: '+15550100555',
        dateOfBirth: '1990-03-03',
        nationalId: '9003035800083',
        address: '9 Market Street, Johannesburg',
        region: 'metro',
      })
      .expect(201);
    const stranger = await login(strangerEmail, strangerPassword);

    const read = await request(app)
      .get(`/api/v1/claims/${fixture.claimId}`)
      .set(bearer(stranger.token));
    expect(read.status).toBe(403);
  });

  it('does not allow a claim to be decided twice', async () => {
    const fixture = await approvedClaimFixture();
    const second = await request(app)
      .post(`/api/v1/claims/${fixture.claimId}/decision`)
      .set(bearer(fixture.claimsToken))
      .set('Idempotency-Key', idempotencyKey())
      .send(decisionBody(fixture.assessmentId));
    expect(second.status).toBe(409);
    expect(await decisionCount(fixture.claimId)).toBe(1);
  });

  it('replays an identical decision instead of creating a second record', async () => {
    const fixture = await submittedClaimFixture();
    const key = idempotencyKey();
    const first = await request(app)
      .post(`/api/v1/claims/${fixture.claimId}/decision`)
      .set(bearer(fixture.claimsToken))
      .set('Idempotency-Key', key)
      .send({ ...decisionBody(fixture.assessmentId), approvedAmount: fixture.approvedAmount })
      .expect(200);

    await new Promise((resolve) => setTimeout(resolve, 50));
    const replay = await request(app)
      .post(`/api/v1/claims/${fixture.claimId}/decision`)
      .set(bearer(fixture.claimsToken))
      .set('Idempotency-Key', key)
      .send({ ...decisionBody(fixture.assessmentId), approvedAmount: fixture.approvedAmount })
      .expect(200);
    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(await decisionCount(fixture.claimId)).toBe(1);
  });

  it('allows only one of two concurrent decisions to win', async () => {
    const fixture = await submittedClaimFixture();
    const body = { ...decisionBody(fixture.assessmentId), approvedAmount: fixture.approvedAmount };
    const [left, right] = await Promise.all([
      request(app)
        .post(`/api/v1/claims/${fixture.claimId}/decision`)
        .set(bearer(fixture.claimsToken))
        .set('Idempotency-Key', idempotencyKey())
        .send(body),
      request(app)
        .post(`/api/v1/claims/${fixture.claimId}/decision`)
        .set(bearer(fixture.claimsToken))
        .set('Idempotency-Key', idempotencyKey())
        .send(body),
    ]);
    const statuses = [left.status, right.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect(await decisionCount(fixture.claimId)).toBe(1);
  });
});
