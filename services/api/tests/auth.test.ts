import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, bearer, login, seeded } from './helpers.js';

function cookieFrom(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const refresh = list.find((value) => value.includes('refresh') || value.includes('insurecore'));
  return (refresh ?? list[0] ?? '').split(';')[0]!;
}

const newAccount = (overrides: Record<string, unknown> = {}) => ({
  email: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`,
  password: 'StrongPass123!',
  fullName: 'Naledi Dlamini',
  phone: '+15550100321',
  dateOfBirth: '1991-06-12',
  nationalId: '9106125800083',
  address: '12 Church Street, Cape Town',
  region: 'regional',
  ...overrides,
});

describe('authentication and sessions', () => {
  it('registers a policyholder and refuses a duplicate email', async () => {
    const payload = newAccount();
    const created = await request(app).post('/api/v1/auth/register').send(payload).expect(201);
    // Registration should NOT return accessToken or set cookies - user must sign in manually
    expect(created.body.data.accessToken).toBeUndefined();
    expect(created.body.data.user).toBeTruthy();
    expect(created.body.data.user.role).toBe('policyholder');
    expect(created.body.data.user.email).toBe(payload.email);
    // No refresh cookie should be set
    const setCookie = created.headers['set-cookie'];
    const cookieText = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie ?? '');
    expect(cookieText).not.toContain('refresh');

    const duplicate = await request(app).post('/api/v1/auth/register').send(payload);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');
  });

  it('rejects weak passwords and malformed registrations with 422', async () => {
    const weak = await request(app)
      .post('/api/v1/auth/register')
      .send(newAccount({ password: 'short' }));
    expect(weak.status).toBe(422);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');

    const badEmail = await request(app)
      .post('/api/v1/auth/register')
      .send(newAccount({ email: 'not-an-email' }));
    expect(badEmail.status).toBe(422);
  });

  it('logs in with valid credentials and rejects a wrong password without leaking which field failed', async () => {
    const seed = await seeded();
    const valid = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'customer@insurecore.test', password: seed.password })
      .expect(200);
    expect(valid.body.data.user.role).toBe('policyholder');
    const setCookie = valid.headers['set-cookie'];
    const cookieText = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie ?? '');
    expect(cookieText).toContain('HttpOnly');

    const invalid = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'customer@insurecore.test', password: 'WrongPassword123!' });
    expect(invalid.status).toBe(401);
    // The generic message intentionally does not indicate which credential failed.
    expect(invalid.body.error.message.toLowerCase()).toBe('invalid email or password');
  });

  it('rotates refresh tokens and detects reuse of a consumed token', async () => {
    const seed = await seeded();
    const agent = request.agent(app);
    const loginResponse = await agent
      .post('/api/v1/auth/login')
      .send({ email: 'agent@insurecore.test', password: seed.password })
      .expect(200);
    const firstCookie = cookieFrom(loginResponse);

    await agent.post('/api/v1/auth/refresh').expect(200);

    // Replaying the old cookie is treated as token theft and revokes the family.
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie);
    expect(replay.status).toBe(401);

    await agent.post('/api/v1/auth/refresh').expect(401);
  });

  it('revokes live access tokens when an administrator changes a role', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const admin = await login('admin@insurecore.test', seed.password);

    await request(app)
      .get('/api/v1/policies')
      .set(bearer(customer.token))
      .expect(200);

    await request(app)
      .patch(`/api/v1/admin/users/${customer.user.id}/access`)
      .set(bearer(admin.token))
      .set('Idempotency-Key', 'access-change-1')
      .send({ role: 'agent' })
      .expect(200);

    const revoked = await request(app).get('/api/v1/policies').set(bearer(customer.token));
    expect(revoked.status).toBe(401);
  });

  it('enforces authentication and role checks on protected routes', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);

    await request(app).get('/api/v1/dashboard').expect(401);

    const forbidden = await request(app)
      .get('/api/v1/admin/users')
      .set(bearer(customer.token));
    expect(forbidden.status).toBe(403);
  });

  it('allows registered user to sign in and access dashboard', async () => {
    const payload = newAccount();
    // Register first
    await request(app).post('/api/v1/auth/register').send(payload).expect(201);
    // Then sign in
    const signIn = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: payload.email, password: payload.password })
      .expect(200);
    expect(signIn.body.data.accessToken).toBeTruthy();
    expect(signIn.body.data.user.role).toBe('policyholder');
    // Access protected route
    await request(app)
      .get('/api/v1/dashboard')
      .set('Authorization', `Bearer ${signIn.body.data.accessToken}`)
      .expect(200);
  });
});
