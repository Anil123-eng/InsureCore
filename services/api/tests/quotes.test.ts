import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, bearer, idempotencyKey, login, seeded } from './helpers.js';

async function productWithCoverages(): Promise<{ id: string; coverages: Array<{ id: string; mandatory: boolean }> }> {
  const seed = await seeded();
  const session = await login('customer@insurecore.test', seed.password);
  const products = await request(app)
    .get('/api/v1/products?pageSize=50')
    .set(bearer(session.token))
    .expect(200);
  const product = (products.body.data as Array<{ id: string; code: string }>).find((item) => item.code === 'MOTOR-STD')!;
  const detail = await request(app)
    .get(`/api/v1/products/${product.id}`)
    .set(bearer(session.token))
    .expect(200);
  return { id: product.id, coverages: detail.body.data.coverages };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('quotes and policy issuance', () => {
  it('prices a quote with the Python engine and issues a policy exactly once', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const product = await productWithCoverages();
    const coverages = product.coverages.map((coverage) => ({ coverageOptionId: coverage.id }));

    const quoteResponse = await request(app)
      .post('/api/v1/quotes')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        productId: product.id,
        region: 'metro',
        billingFrequency: 'annual',
        termMonths: 12,
        riskDetails: { priorClaims: 0 },
        coverages,
        validForDays: 30,
      })
      .expect(201);
    const quote = quoteResponse.body.data;
    expect(quote.status).toBe('quoted');
    expect(quote.ratingVersion).toBe('2026.1');
    expect(Number(quote.premium.total)).toBeGreaterThan(0);
    expect(quote.premium.currency).toBe('USD');

    const key = idempotencyKey();
    const accepted = await request(app)
      .post(`/api/v1/quotes/${quote.id}/accept`)
      .set(bearer(customer.token))
      .set('Idempotency-Key', key)
      .send({})
      .expect(201);
    expect(accepted.body.data.status).toBe('active');

    await sleep(50);
    const replay = await request(app)
      .post(`/api/v1/quotes/${quote.id}/accept`)
      .set(bearer(customer.token))
      .set('Idempotency-Key', key)
      .send({})
      .expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(accepted.body.data.id);

    const repeat = await request(app)
      .post(`/api/v1/quotes/${quote.id}/accept`)
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({});
    expect(repeat.status).toBe(409);
  });

  it('rejects a coverage option that does not belong to the product', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const product = await productWithCoverages();

    const response = await request(app)
      .post('/api/v1/quotes')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        productId: product.id,
        region: 'metro',
        billingFrequency: 'annual',
        termMonths: 12,
        riskDetails: { priorClaims: 0 },
        coverages: [{ coverageOptionId: '00000000-0000-4000-8000-000000000000' }],
        validForDays: 30,
      });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('validates quote input before calling the pricing service', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const product = await productWithCoverages();

    const response = await request(app)
      .post('/api/v1/quotes')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        productId: product.id,
        region: 'moon',
        billingFrequency: 'annual',
        termMonths: 12,
        riskDetails: { priorClaims: 0 },
        coverages: [],
        validForDays: 0,
      });
    expect(response.status).toBe(422);
    const details = response.body.error.details as Array<{ path?: string }>;
    expect(JSON.stringify(details)).toContain('region');
  });

  it('prevents one policyholder from reading another policyholder\'s quote', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const product = await productWithCoverages();

    const quote = await request(app)
      .post('/api/v1/quotes')
      .set(bearer(customer.token))
      .set('Idempotency-Key', idempotencyKey())
      .send({
        productId: product.id,
        region: 'regional',
        billingFrequency: 'annual',
        termMonths: 12,
        riskDetails: { priorClaims: 1 },
        coverages: product.coverages.map((coverage) => ({ coverageOptionId: coverage.id })),
        validForDays: 30,
      })
      .expect(201);

    const otherEmail = `other-${Date.now()}@example.com`;
    const otherPassword = 'StrongPass123!';
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: otherEmail,
        password: otherPassword,
        fullName: 'Sipho Nkosi',
        phone: '+15550100444',
        dateOfBirth: '1988-02-02',
        nationalId: '8802025800083',
        address: '4 Beach Road, Durban',
        region: 'regional',
      })
      .expect(201);
    const other = await login(otherEmail, otherPassword);

    const forbidden = await request(app)
      .get(`/api/v1/quotes/${quote.body.data.id}`)
      .set(bearer(other.token));
    expect([403, 404]).toContain(forbidden.status);
  });
});
