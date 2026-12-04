import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { query } from '../src/db/pool.js';
import { app, approvedClaimFixture, bearer, createSettlement } from './helpers.js';

describe('append-only audit chain', () => {
  it('verifies a valid chain and detects tampering', async () => {
    const fixture = await approvedClaimFixture();
    await createSettlement(fixture);

    const verified = await request(app)
      .get('/api/v1/admin/audit/verify')
      .set(bearer(fixture.adminToken))
      .expect(200);
    expect(verified.body.data.valid).toBe(true);
    expect(verified.body.data.checked).toBeGreaterThan(5);

    const latest = await query<{ id: number }>('SELECT max(id) AS id FROM audit_log');
    const target = latest.rows[0]!.id;
    await query('ALTER TABLE audit_log DISABLE TRIGGER USER');
    try {
      await query("UPDATE audit_log SET hash = 'tampered' WHERE id = $1", [target]);
    } finally {
      await query('ALTER TABLE audit_log ENABLE TRIGGER USER');
    }

    const broken = await request(app)
      .get('/api/v1/admin/audit/verify')
      .set(bearer(fixture.adminToken))
      .expect(200);
    expect(broken.body.data.valid).toBe(false);
    expect(broken.body.data.brokenAtId).toBe(target);
  });

  it('rejects direct mutation of the audit log through the normal path', async () => {
    await approvedClaimFixture();
    await expect(query("UPDATE audit_log SET action = 'forged'")).rejects.toThrow(/append-only/i);
  });

  it('exposes audit only to administrators', async () => {
    const fixture = await approvedClaimFixture();
    const denied = await request(app)
      .get('/api/v1/admin/audit')
      .set(bearer(fixture.claimsToken));
    expect(denied.status).toBe(403);
  });
});
