import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app.js';
import { seedDatabase, type SeedResult } from '../src/db/seedData.js';

export { app };
export const http = () => request(app);
export const idempotencyKey = () => randomUUID();

export interface Session {
  token: string;
  user: { id: string; email: string; role: string; fullName: string };
}

export async function login(email: string, password: string): Promise<Session> {
  const response = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (response.status !== 200) {
    throw new Error(`Login failed for ${email}: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return {
    token: response.body.data.accessToken as string,
    user: response.body.data.user as Session['user'],
  };
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export async function seeded(): Promise<SeedResult> {
  return seedDatabase();
}

function pdfBody(marker: string): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${marker}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
}

export async function uploadPolicyDocument(
  token: string,
  policyId: string,
  documentType: string,
  options: { marker?: string; mime?: string; filename?: string; body?: Buffer } = {},
) {
  const body = options.body ?? pdfBody(options.marker ?? documentType);
  return request(app)
    .post(`/api/v1/policies/${policyId}/documents`)
    .set(bearer(token))
    .field('documentType', documentType)
    .attach('file', body, {
      filename: options.filename ?? 'evidence.pdf',
      contentType: options.mime ?? 'application/pdf',
    });
}

export interface ClaimFixture {
  claimId: string;
  claimNumber: string;
  approvedAmount: string;
  assessmentId: string;
  customerToken: string;
  claimsToken: string;
  financeToken: string;
  adminToken: string;
  seed: SeedResult;
}

/** Uploads the four required motor documents and submits a claim (no decision). */
export async function submittedClaimFixture(
  options: { assess?: boolean; claimAmount?: string } = {},
): Promise<ClaimFixture> {
  const seed = await seeded();
  const customer = await login('customer@insurecore.test', seed.password);
  const claims = await login('claims@insurecore.test', seed.password);
  const finance = await login('finance@insurecore.test', seed.password);
  const admin = await login('admin@insurecore.test', seed.password);

  const policy = await request(app)
    .get(`/api/v1/policies/${seed.policyId}`)
    .set(bearer(customer.token))
    .expect(200);
  const coverages = policy.body.data.coverages as Array<{ id: string; code: string }>;
  const accident = coverages.find((coverage) => coverage.code === 'accident') ?? coverages[0]!;

  const documentIds: string[] = [];
  for (const type of ['proof_of_loss', 'identity', 'police_report', 'photo']) {
    const response = await uploadPolicyDocument(customer.token, seed.policyId, type, { marker: type });
    if (response.status !== 201) {
      throw new Error(`Evidence upload failed: ${response.status} ${JSON.stringify(response.body)}`);
    }
    documentIds.push(response.body.data.id as string);
  }

  const claimAmount = options.claimAmount ?? '1000.00';
  const incidentDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const created = await request(app)
    .post('/api/v1/claims')
    .set(bearer(customer.token))
    .set('Idempotency-Key', idempotencyKey())
    .send({
      policyId: seed.policyId,
      claimType: 'accident',
      incidentDate,
      description: 'Collision with another vehicle at a junction during wet weather.',
      claimAmount,
      coverages: [{ policyCoverageId: accident.id, claimedAmount: claimAmount }],
      documentIds,
    })
    .expect(201);
  const claimId = created.body.data.id as string;

  let assessmentId = '';
  let approvedAmount = '0.00';
  if (options.assess !== false) {
    const assessment = await request(app)
      .post(`/api/v1/claims/${claimId}/assess`)
      .set(bearer(claims.token))
      .send({
        findings: 'Damage confirmed by photographs and police report; loss is within the policy period.',
        coverageApplicable: true,
        exclusionsApplied: [],
        recommendedAmount: '0.00',
      });
    if (assessment.status !== 201) {
      throw new Error(`Assessment failed: ${assessment.status} ${JSON.stringify(assessment.body)}`);
    }
    assessmentId = assessment.body.data.id as string;
    approvedAmount = assessment.body.data.recommendedAmount as string;
  }

  return {
    claimId,
    claimNumber: created.body.data.claimNumber as string,
    approvedAmount,
    assessmentId,
    customerToken: customer.token,
    claimsToken: claims.token,
    financeToken: finance.token,
    adminToken: admin.token,
    seed,
  };
}

/** Submits, assesses and approves a claim as the claims officer. */
export async function approvedClaimFixture(): Promise<ClaimFixture> {
  const fixture = await submittedClaimFixture();
  const decision = await request(app)
    .post(`/api/v1/claims/${fixture.claimId}/decision`)
    .set(bearer(fixture.claimsToken))
    .set('Idempotency-Key', idempotencyKey())
    .send({
      decision: 'approve',
      approvedAmount: fixture.approvedAmount,
      reason: 'Coverage confirmed and evidence complete; approving the assessed payable amount.',
      assessmentId: fixture.assessmentId,
    });
  if (decision.status !== 200) {
    throw new Error(`Decision failed: ${decision.status} ${JSON.stringify(decision.body)}`);
  }
  return fixture;
}

export async function createSettlement(fixture: ClaimFixture): Promise<string> {
  const response = await request(app)
    .post(`/api/v1/settlements/claims/${fixture.claimId}`)
    .set(bearer(fixture.financeToken))
    .set('Idempotency-Key', idempotencyKey())
    .send({ amount: fixture.approvedAmount });
  if (response.status !== 201) {
    throw new Error(`Settlement failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return response.body.data.id as string;
}
