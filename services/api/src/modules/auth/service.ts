import type { PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import type { LoginInput, RegisterInput, Role, User } from '@insurecore/shared';
import { config } from '../../config.js';
import { queryOne, withTransaction } from '../../db/pool.js';
import {
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from '../../lib/errors.js';
import { encryptPii, sha256Hex } from '../../lib/crypto.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../lib/jwt.js';
import { nextBusinessNumber } from '../../lib/ids.js';
import { recordAudit, type AuditContext } from '../../lib/audit.js';
import { enqueueOutbox } from '../../lib/outbox.js';
import { logger } from '../../lib/logger.js';
import { mapUser, type UserRow } from '../../lib/serializers.js';

interface PasswordUserRow extends UserRow {
  password_hash: string;
  token_version: number;
  customer_id: string | null;
}

export interface SessionResult {
  accessToken: string;
  expiresIn: number;
  user: User;
  refreshToken: string;
  refreshExpiresAt: Date;
}

const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEe.7Q0Z5rZ5uCw8YqQ0iG4r3xJ5y3Jm6bG';

async function findAuthUser(email: string): Promise<PasswordUserRow | null> {
  return queryOne<PasswordUserRow>(
    `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.status, u.token_version,
            u.last_login_at, u.created_at, c.id AS customer_id
       FROM users u
       LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.email = $1`,
    [email],
  );
}

async function persistRefreshToken(
  client: PoolClient,
  userId: string,
  familyId: string,
  userAgent: string | null,
  ip: string | null,
): Promise<{ token: string; expiresAt: Date; id: string }> {
  const signed = signRefreshToken({ id: userId }, familyId);
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at, user_agent, ip)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING id`,
    [userId, sha256Hex(signed.token), familyId, signed.expiresAt, userAgent, ip],
  );
  return { token: signed.token, expiresAt: signed.expiresAt, id: inserted.rows[0]!.id };
}

async function createSession(
  client: PoolClient,
  user: PasswordUserRow,
  userAgent: string | null,
  ip: string | null,
): Promise<SessionResult> {
  const familyId = randomUUID();
  const refresh = await persistRefreshToken(client, user.id, familyId, userAgent, ip);
  const access = signAccessToken({
    id: user.id,
    role: user.role,
    tokenVersion: user.token_version,
    email: user.email,
  });
  return {
    accessToken: access.token,
    expiresIn: access.expiresIn,
    user: mapUser(user),
    refreshToken: refresh.token,
    refreshExpiresAt: refresh.expiresAt,
  };
}

export interface RegisterResult {
  user: User;
}

export async function register(
  input: RegisterInput,
  context: AuditContext,
  userAgent: string | null,
  ip: string | null,
): Promise<RegisterResult> {
  const passwordHash = await hashPassword(input.password);

  return withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM users WHERE email = $1', [input.email]);
    if (existing.rowCount) {
      throw new ConflictError('An account with this email already exists');
    }

    const insertedUser = await client.query<PasswordUserRow>(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1,$2,$3,'policyholder')
       RETURNING id, email, password_hash, full_name, role, status, token_version,
                 last_login_at, created_at, NULL::uuid AS customer_id`,
      [input.email, passwordHash, input.fullName],
    );
    const user = insertedUser.rows[0]!;

    const customerNumber = await nextBusinessNumber(client, 'customer');
    const customer = await client.query<{ id: string }>(
      `INSERT INTO customers
         (user_id, customer_number, full_name, email, phone_enc, national_id_enc,
          national_id_last4, date_of_birth, address_enc, region, agent_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL,$1)
       RETURNING id`,
      [
        user.id,
        customerNumber,
        input.fullName,
        input.email,
        encryptPii(input.phone),
        encryptPii(input.nationalId),
        input.nationalId.slice(-4).padStart(4, '0'),
        input.dateOfBirth,
        encryptPii(input.address),
        input.region,
      ],
    );

    await recordAudit(client, { ...context, actorId: user.id, actorRole: 'policyholder' }, {
      action: 'customer.registered',
      entityType: 'customer',
      entityId: customer.rows[0]!.id,
      after: { customerNumber, email: input.email, fullName: input.fullName },
    });

    await enqueueOutbox(client, {
      eventType: 'customer.welcome',
      aggregateType: 'customer',
      aggregateId: customer.rows[0]!.id,
      dedupeKey: `customer.welcome:${customer.rows[0]!.id}`,
      payload: { customerId: customer.rows[0]!.id, email: input.email, fullName: input.fullName },
    });

    user.customer_id = customer.rows[0]!.id;
    return { user: mapUser(user) };
  });
}

export async function login(
  input: LoginInput,
  context: AuditContext,
  userAgent: string | null,
  ip: string | null,
): Promise<SessionResult> {
  const user = await findAuthUser(input.email);
  if (!user) {
    // Constant-ish work factor to reduce account-enumeration timing signals.
    await verifyPassword(input.password, DUMMY_HASH);
    logger.warn({ emailHash: sha256Hex(input.email).slice(0, 16) }, 'Login failed: unknown account');
    throw new UnauthorizedError('Invalid email or password');
  }

  const valid = await verifyPassword(input.password, user.password_hash);
  if (!valid) {
    logger.warn({ userId: user.id }, 'Login failed: bad password');
    throw new UnauthorizedError('Invalid email or password');
  }
  if (user.status !== 'active') {
    throw new ForbiddenError('This account is suspended. Contact an administrator.');
  }

  return withTransaction(async (client) => {
    await client.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    await recordAudit(client, context, {
      actorId: user.id,
      actorRole: user.role,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      after: { at: new Date().toISOString() },
    });
    return createSession(client, user, userAgent, ip);
  });
}

export async function refreshSession(
  token: string,
  userAgent: string | null,
  ip: string | null,
): Promise<SessionResult> {
  const claims = verifyRefreshToken(token);
  const tokenHash = sha256Hex(token);

  // Reuse handling must COMMIT the family revocation before the 401 is raised.
  // Throwing inside withTransaction would roll the revocation back, leaving the
  // stolen token family alive. Return a sentinel and raise after commit instead.
  const outcome = await withTransaction(async (client) => {
    const existing = await client.query<{
      id: string;
      user_id: string;
      family_id: string;
      revoked_at: Date | null;
      expires_at: Date;
      replaced_by: string | null;
    }>(
      `SELECT id, user_id, family_id, revoked_at, expires_at, replaced_by
         FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
      [tokenHash],
    );
    const row = existing.rows[0];

    if (!row) {
      // Valid signature but unknown token: revoke the whole family defensively.
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = $2 WHERE family_id = $1 AND revoked_at IS NULL',
        [claims.family, 'token_reuse_detected'],
      );
      return { reuse: true as const };
    }

    if (row.revoked_at) {
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = $2 WHERE family_id = $1 AND revoked_at IS NULL',
        [row.family_id, 'refresh_token_reuse_detected'],
      );
      logger.warn({ userId: row.user_id, familyId: row.family_id }, 'Refresh token reuse detected');
      return { reuse: true as const };
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new UnauthorizedError('Your session has expired. Please sign in again.');
    }

    const user = await findAuthUserById(client, row.user_id);
    if (!user || user.status !== 'active') {
      throw new UnauthorizedError('This account is not active');
    }

    const rotated = await persistRefreshToken(client, user.id, row.family_id, userAgent, ip);
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'rotated', replaced_by = $2
        WHERE id = $1`,
      [row.id, rotated.id],
    );

    const access = signAccessToken({
      id: user.id,
      role: user.role,
      tokenVersion: user.token_version,
      email: user.email,
    });

    return {
      reuse: false as const,
      session: {
        accessToken: access.token,
        expiresIn: access.expiresIn,
        user: mapUser(user),
        refreshToken: rotated.token,
        refreshExpiresAt: rotated.expiresAt,
      },
    };
  });

  if (outcome.reuse) {
    throw new UnauthorizedError('This session is no longer valid. Please sign in again.');
  }
  return outcome.session;
}

async function findAuthUserById(client: PoolClient, userId: string): Promise<PasswordUserRow | null> {
  const result = await client.query<PasswordUserRow>(
    `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.status, u.token_version,
            u.last_login_at, u.created_at, c.id AS customer_id
       FROM users u
       LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.id = $1`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function logout(token: string | undefined, context: AuditContext): Promise<void> {
  if (!token) return;
  let familyId: string | null = null;
  let userId: string | null = null;
  try {
    const claims = verifyRefreshToken(token);
    familyId = claims.family;
    userId = claims.sub;
  } catch {
    return;
  }
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'logout'
        WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId],
    );
    await recordAudit(client, { ...context, actorId: userId }, {
      action: 'auth.logout',
      entityType: 'session',
      entityId: familyId!,
      after: { revoked: true },
    });
  });
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  context: AuditContext,
): Promise<void> {
  const user = await queryOne<{ id: string; password_hash: string; role: Role }>(
    'SELECT id, password_hash, role FROM users WHERE id = $1',
    [userId],
  );
  if (!user) throw new UnauthorizedError();
  const valid = await verifyPassword(currentPassword, user.password_hash);
  if (!valid) throw new UnauthorizedError('The current password is incorrect');
  if (currentPassword === newPassword) {
    throw new ConflictError('The new password must be different from the current password');
  }
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(async (client) => {
    await client.query(
      'UPDATE users SET password_hash = $2, token_version = token_version + 1 WHERE id = $1',
      [userId, passwordHash],
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'password_changed'
        WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    await recordAudit(client, context, {
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: userId,
      after: { sessionsRevoked: true },
    });
  });
}

export async function getProfile(userId: string): Promise<User> {
  const row = await queryOne<UserRow>(
    `SELECT u.id, u.email, u.full_name, u.role, u.status, u.last_login_at, u.created_at,
            c.id AS customer_id
       FROM users u
       LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.id = $1`,
    [userId],
  );
  if (!row) throw new UnauthorizedError();
  return mapUser(row);
}

export const authCookieName = config.cookie.name;
