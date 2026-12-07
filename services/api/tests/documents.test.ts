import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, bearer, login, seeded, uploadPolicyDocument } from './helpers.js';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

describe('document handling', () => {
  it('stores a clean document, deduplicates identical uploads and streams it back only to the owner', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);

    const first = await request(app)
      .post(`/api/v1/policies/${seed.policyId}/documents`)
      .set(bearer(customer.token))
      .field('documentType', 'photo')
      .attach('file', PDF, { filename: 'photo.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(first.body.data.status).toBe('clean');
    expect(first.body.data.fileName).toBe('photo.pdf');

    const duplicate = await request(app)
      .post(`/api/v1/policies/${seed.policyId}/documents`)
      .set(bearer(customer.token))
      .field('documentType', 'photo')
      .attach('file', PDF, { filename: 'photo-copy.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(duplicate.body.data.id).toBe(first.body.data.id);

    const download = await request(app)
      .get(`/api/v1/documents/${first.body.data.id}/content`)
      .set(bearer(customer.token))
      .expect(200);
    expect(download.headers['content-type']).toContain('application/pdf');
    expect(download.headers['cache-control']).toContain('no-store');

    const strangerEmail = `docs-${Date.now()}@example.com`;
    const strangerPassword = 'StrongPass123!';
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: strangerEmail,
        password: strangerPassword,
        fullName: 'Bongani Zulu',
        phone: '+15550100666',
        dateOfBirth: '1985-05-05',
        nationalId: '8505055800083',
        address: '22 Loop Street, Cape Town',
        region: 'metro',
      })
      .expect(201);
    const stranger = await login(strangerEmail, strangerPassword);
    const denied = await request(app)
      .get(`/api/v1/documents/${first.body.data.id}/content`)
      .set(bearer(stranger.token));
    expect(denied.status).toBe(403);
  });

  it('quarantines an antivirus test file and never marks it clean', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const infected = Buffer.from(`%PDF-1.4\n${EICAR}\n%%EOF\n`);
    const response = await request(app)
      .post(`/api/v1/policies/${seed.policyId}/documents`)
      .set(bearer(customer.token))
      .field('documentType', 'proof_of_loss')
      .attach('file', infected, { filename: 'invoice.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(response.body.data.status).toBe('quarantined');
  });

  it('quarantines content whose magic bytes do not match the declared MIME type', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const response = await uploadPolicyDocument(customer.token, seed.policyId, 'identity', {
      mime: 'image/png',
      filename: 'id.png',
    });
    expect(response.status).toBe(201);
    expect(response.body.data.status).toBe('quarantined');
  });

  it('rejects unsupported media types with a 400 and no stack trace', async () => {
    const seed = await seeded();
    const customer = await login('customer@insurecore.test', seed.password);
    const response = await request(app)
      .post(`/api/v1/policies/${seed.policyId}/documents`)
      .set(bearer(customer.token))
      .field('documentType', 'other')
      .attach('file', Buffer.from('hello'), { filename: 'note.txt', contentType: 'text/plain' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(response.body)).not.toContain('stack');
  });
});
