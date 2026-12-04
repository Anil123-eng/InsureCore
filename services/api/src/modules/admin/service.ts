import type { User } from '@insurecore/shared';
import { queryMany, queryOne, withTransaction } from '../../db/pool.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../lib/errors.js';
import { recordAudit, verifyAuditChain, type AuditContext, type AuditRow } from '../../lib/audit.js';
import { invalidateUserCache } from '../../middleware/auth.js';
import { mapAudit, mapUser, type AuditRowApi, type UserRow } from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { orderBy, searchPattern } from '../../lib/pagination.js';
import {
  analyticsBreakdownSchema,
  analyticsExpiringSchema,
  analyticsFraudSchema,
  analyticsGet,
  analyticsSummarySchema,
} from '../../services/analyticsClient.js';

export async function listUsers(filters: {
  page: number;
  pageSize: number;
  offset: number;
  q?: string;
  sort?: string;
  role?: string;
  status?: string;
}): Promise<{ items: User[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let index = 1;
  if (filters.role) {
    conditions.push(`role = $${index++}`);
    params.push(filters.role);
  }
  if (filters.status) {
    conditions.push(`status = $${index++}`);
    params.push(filters.status);
  }
  if (filters.q) {
    conditions.push(`(email ILIKE $${index} OR full_name ILIKE $${index})`);
    params.push(searchPattern(filters.q));
    index += 1;
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(`SELECT count(*)::int AS total FROM users ${where}`, params);
  const rows = await queryMany<UserRow>(
    `SELECT id, email, full_name, role, status, last_login_at, created_at
       FROM users ${where}
      ORDER BY ${orderBy(filters.sort, 'created_at DESC')}
      LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );
  return { items: rows.map(mapUser), total: total?.total ?? 0 };
}

/** Status/role changes bump token_version so live access tokens are revoked. */
export async function updateUserAccess(
  auth: AuthContext,
  userId: string,
  input: { status?: 'active' | 'suspended' | 'disabled'; role?: User['role'] },
  context: AuditContext,
): Promise<User> {
  if (auth.userId === userId) {
    throw new ForbiddenError('You cannot change your own access');
  }
  return withTransaction(async (client) => {
    const current = await client.query<UserRow & { token_version: number }>(
      'SELECT * FROM users WHERE id = $1 FOR UPDATE',
      [userId],
    );
    const user = current.rows[0];
    if (!user) throw new NotFoundError('User');

    if (user.role === 'admin' && input.role && input.role !== 'admin') {
      const admins = await client.query<{ value: number }>(
        "SELECT count(*)::int AS value FROM users WHERE role = 'admin' AND status = 'active' AND id <> $1",
        [userId],
      );
      if ((admins.rows[0]?.value ?? 0) === 0) {
        throw new ConflictError('At least one active administrator must remain');
      }
    }

    const updated = await client.query<UserRow>(
      `UPDATE users
          SET status = COALESCE($2, status),
              role = COALESCE($3, role),
              token_version = token_version + 1
        WHERE id = $1
        RETURNING id, email, full_name, role, status, last_login_at, created_at`,
      [userId, input.status ?? null, input.role ?? null],
    );
    await recordAudit(client, context, {
      action: 'user.access_updated',
      entityType: 'user',
      entityId: userId,
      before: { status: user.status, role: user.role },
      after: { status: input.status ?? user.status, role: input.role ?? user.role },
    });
    await invalidateUserCache(userId);
    return mapUser(updated.rows[0]!);
  });
}

export async function listAuditEntries(filters: {
  page: number;
  pageSize: number;
  offset: number;
  action?: string;
  entityType?: string;
  entityId?: string;
}): Promise<{ items: ReturnType<typeof mapAudit>[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let index = 1;
  if (filters.action) {
    conditions.push(`action = $${index++}`);
    params.push(filters.action);
  }
  if (filters.entityType) {
    conditions.push(`entity_type = $${index++}`);
    params.push(filters.entityType);
  }
  if (filters.entityId) {
    conditions.push(`entity_id = $${index++}`);
    params.push(filters.entityId);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(`SELECT count(*)::int AS total FROM audit_log ${where}`, params);
  const rows = await queryMany<AuditRowApi>(
    `SELECT * FROM audit_log ${where} ORDER BY id DESC LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );
  return { items: rows.map(mapAudit), total: total?.total ?? 0 };
}

export async function verifyAudit(): Promise<{ valid: boolean; checked: number; brokenAtId?: number; reason?: string }> {
  const rows = await queryMany<AuditRow>('SELECT * FROM audit_log ORDER BY id ASC');
  return verifyAuditChain(rows);
}

export const analytics = {
  summary: (query: { dateFrom?: string; dateTo?: string }, requestId: string) =>
    analyticsGet('/v1/analytics/summary', query, analyticsSummarySchema, requestId),
  breakdown: (
    query: { dimension?: string; dateFrom?: string; dateTo?: string },
    requestId: string,
  ) => analyticsGet('/v1/analytics/breakdown', query, analyticsBreakdownSchema, requestId),
  expiringPolicies: (query: { days?: number }, requestId: string) =>
    analyticsGet('/v1/analytics/expiring-policies', query, analyticsExpiringSchema, requestId),
  fraudSignals: (
    query: { minimumClaims?: number; dateFrom?: string; dateTo?: string },
    requestId: string,
  ) => analyticsGet('/v1/analytics/fraud-signals', query, analyticsFraudSchema, requestId),
};
