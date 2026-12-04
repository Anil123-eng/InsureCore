import pg from 'pg';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';

const { Pool } = pg;

// Return DATE columns as ISO `YYYY-MM-DD` strings instead of JS Date objects
// (which would shift across timezones), and int8 counts as numbers.
pg.types.setTypeParser(1082, (value: string) => value);
pg.types.setTypeParser(20, (value: string) => Number(value));

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: config.dbPoolMax,
  application_name: config.serviceName,
  statement_timeout: config.dbStatementTimeoutMs,
  query_timeout: config.dbStatementTimeoutMs + 2000,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30_000,
  ssl: config.dbSsl ? { rejectUnauthorized: false } : undefined,
});

let lastPoolErrorLog = 0;
pool.on('error', (error) => {
  const now = Date.now();
  if (now - lastPoolErrorLog > 5000) {
    lastPoolErrorLog = now;
    logger.error({ err: error }, 'Unexpected PostgreSQL pool error');
  }
});

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<QueryResult<T>> {
  const started = performance.now();
  try {
    return await pool.query<T>(text, params as unknown[]);
  } finally {
    const durationMs = performance.now() - started;
    if (durationMs > 1000) {
      logger.warn({ durationMs: Math.round(durationMs), sql: text.slice(0, 120) }, 'Slow query');
    }
  }
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const result = await query<T>(text, params);
  return result.rows[0] ?? null;
}

export async function queryMany<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  return (await query<T>(text, params)).rows;
}

const RETRYABLE_CODES = new Set(['40001', '40P01']); // serialization failure, deadlock detected

export interface TransactionOptions {
  isolation?: 'read committed' | 'repeatable read' | 'serializable';
  maxRetries?: number;
}

/**
 * Runs `fn` inside a transaction. Serialization failures and deadlocks are
 * retried a bounded number of times — all command handlers must be safe to
 * re-run (idempotency is enforced separately).
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const { isolation = 'read committed', maxRetries = 2 } = options;
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (isolation !== 'read committed') {
        await client.query(`SET TRANSACTION ISOLATION LEVEL ${isolation.toUpperCase()}`);
      }
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // connection may already be gone
      }
      const code = (error as { code?: string }).code;
      if (code && RETRYABLE_CODES.has(code) && attempt < maxRetries) {
        attempt += 1;
        logger.warn({ code, attempt }, 'Retrying transaction after concurrency conflict');
        continue;
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

export async function databaseHealth(): Promise<{ status: 'ok' | 'down'; latencyMs: number; detail?: string }> {
  const started = performance.now();
  try {
    await pool.query('SELECT 1');
    return { status: 'ok', latencyMs: Math.round(performance.now() - started) };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Math.round(performance.now() - started),
      detail: error instanceof Error ? error.message : 'unknown error',
    };
  }
}

export async function closePool(): Promise<void> {
  await pool.end();
}
