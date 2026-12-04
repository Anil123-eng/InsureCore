import type { PoolClient } from 'pg';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { withTransaction } from '../db/pool.js';
import { clientIp, userAgent } from './http.js';
import { stableStringify } from './crypto.js';

export interface AuditContext {
  actorId: string | null;
  actorRole: string | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export interface AuditEntryInput {
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  actorId?: string | null;
  actorRole?: string | null;
  createdAt?: Date;
}

export interface AuditRow {
  id: number;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  before: unknown;
  after: unknown;
  ip: string | null;
  user_agent: string | null;
  request_id: string | null;
  prev_hash: string | null;
  hash: string;
  created_at: Date;
}

export function auditContextFrom(req: Request): AuditContext {
  return {
    actorId: req.auth?.userId ?? null,
    actorRole: req.auth?.role ?? null,
    ip: clientIp(req),
    userAgent: userAgent(req),
    requestId: String((req.res?.locals.requestId as string | undefined) ?? req.id ?? ''),
  };
}

export function auditContextForService(
  actor: { userId: string; role: string } | null,
  requestId: string | null = null,
): AuditContext {
  return {
    actorId: actor?.userId ?? null,
    actorRole: actor?.role ?? null,
    ip: null,
    userAgent: null,
    requestId,
  };
}

export function computeAuditHash(input: {
  prevHash: string | null;
  action: string;
  entityType: string;
  entityId: string;
  actorId: string | null;
  actorRole: string | null;
  before: unknown;
  after: unknown;
  createdAt: string;
}): string {
  const payload = [
    input.prevHash ?? 'GENESIS',
    input.action,
    input.entityType,
    input.entityId,
    input.actorId ?? '',
    input.actorRole ?? '',
    stableStringify(input.before ?? null),
    stableStringify(input.after ?? null),
    input.createdAt,
  ].join('|');
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Writes an append-only, hash-chained audit record inside the caller's
 * transaction. An advisory transaction lock serialises chain extension so
 * concurrent writers cannot fork the chain.
 */
export async function recordAudit(
  client: PoolClient,
  context: AuditContext,
  entry: AuditEntryInput,
): Promise<string> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('insurecore.audit_log'))");
  const previous = await client.query<{ hash: string }>(
    'SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1',
  );
  const prevHash = previous.rows[0]?.hash ?? null;
  const createdAt = entry.createdAt ?? new Date();
  const actorId = entry.actorId ?? context.actorId;
  const actorRole = entry.actorRole ?? context.actorRole;
  const hash = computeAuditHash({
    prevHash,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    actorId,
    actorRole,
    before: entry.before ?? null,
    after: entry.after ?? null,
    createdAt: createdAt.toISOString(),
  });

  await client.query(
    `INSERT INTO audit_log
       (actor_id, actor_role, action, entity_type, entity_id, before, after,
        ip, user_agent, request_id, prev_hash, hash, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      actorId,
      actorRole,
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      context.ip,
      context.userAgent,
      context.requestId,
      prevHash,
      hash,
      createdAt,
    ],
  );
  return hash;
}

/** Convenience for non-transactional callers (document scanning, background jobs). */
export async function recordAuditStandalone(
  context: AuditContext,
  entry: AuditEntryInput,
): Promise<string> {
  return withTransaction((client) => recordAudit(client, context, entry));
}

export interface ChainVerification {
  valid: boolean;
  checked: number;
  brokenAtId?: number;
  reason?: string;
}

/** Recomputes the full chain; used by tests and the `audit:verify` script. */
export function verifyAuditChain(rows: AuditRow[]): ChainVerification {
  let previousHash: string | null = null;
  for (const row of rows) {
    if (row.prev_hash !== previousHash) {
      return { valid: false, checked: rows.length, brokenAtId: row.id, reason: 'prev_hash mismatch' };
    }
    const expected = computeAuditHash({
      prevHash: row.prev_hash,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      actorId: row.actor_id,
      actorRole: row.actor_role,
      before: row.before ?? null,
      after: row.after ?? null,
      createdAt: new Date(row.created_at).toISOString(),
    });
    if (expected !== row.hash) {
      return { valid: false, checked: rows.length, brokenAtId: row.id, reason: 'hash mismatch' };
    }
    previousHash = row.hash;
  }
  return { valid: true, checked: rows.length };
}
