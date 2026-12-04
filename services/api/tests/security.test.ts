import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, bearer, login, seeded } from './helpers.js';

describe('HTTP security baseline', () => {
  it('sets protective headers and hides the framework fingerprint', async () => {
    const response = await request(app).get('/healthz').expect(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers['content-security-policy']).toBeTruthy();
  });

  it('returns a structured error envelope with a request id for unknown routes', async () => {
    const response = await request(app).get('/api/v1/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.requestId).toBeTruthy();
    expect(response.headers['x-request-id']).toBe(response.body.error.requestId);
  });

  it('rejects malformed JSON without exposing a stack trace', async () => {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .set('content-type', 'application/json')
      .send('{"email":');
    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body)).not.toContain('at ');
    expect(response.body.error.requestId).toBeTruthy();
  });

  it('masks PII by default and only reveals it through the audited endpoint', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const admin = await login('admin@insurecore.test', seed.password);

    const masked = await request(app)
      .get(`/api/v1/customers/${seed.customerId}`)
      .set(bearer(customer.token))
      .expect(200);
    expect(masked.body.data.nationalIdMasked).toContain('4821');
    expect(masked.body.data.nationalIdMasked).not.toBe('900418482108');

    const revealed = await request(app)
      .post(`/api/v1/customers/${seed.customerId}/reveal`)
      .set(bearer(admin.token))
      .expect(200);
    expect(revealed.body.data.nationalId).toBe('900418482108');

    const audit = await request(app)
      .get('/api/v1/admin/audit?action=pii.revealed')
      .set(bearer(admin.token))
      .expect(200);
    expect(audit.body.data.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects unsigned or tampered payment webhooks', async () => {
    const missing = await request(app)
      .post('/webhooks/payments')
      .send({ eventId: 'evt-1', type: 'payment.succeeded', providerReference: 'pr-1', amount: '10.00', occurredAt: new Date().toISOString() });
    expect(missing.status).toBe(401);

    const tampered = await request(app)
      .post('/webhooks/payments')
      .set('x-insurecore-timestamp', String(Date.now()))
      .set('x-insurecore-signature', 'deadbeef')
      .send({ eventId: 'evt-1', type: 'payment.succeeded', providerReference: 'pr-1', amount: '10.00', occurredAt: new Date().toISOString() });
    expect(tampered.status).toBe(401);
  });
});
