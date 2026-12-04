import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PoolClient } from 'pg';
import { closePool, pool } from './pool.js';
import { logger } from '../lib/logger.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const migrationsDir = process.env.MIGRATIONS_DIR
  ? resolve(process.env.MIGRATIONS_DIR)
  : resolve(here, '../../migrations');

async function ensureMigrationsTable(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name         text PRIMARY KEY,
      checksum     text NOT NULL,
      applied_at   timestamptz NOT NULL DEFAULT now(),
      duration_ms  integer NOT NULL
    )
  `);
}

async function appliedMigrations(): Promise<Map<string, string>> {
  const result = await pool.query<{ name: string; checksum: string }>(
    'SELECT name, checksum FROM schema_migrations ORDER BY name',
  );
  return new Map(result.rows.map((row) => [row.name, row.checksum]));
}

export async function migrate(): Promise<{ applied: string[]; skipped: number }> {
  await ensureMigrationsTable();
  const files = (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort();
  const applied = await appliedMigrations();
  const appliedNow: string[] = [];

  // Serialise migration runs across API replicas.
  const lockClient = await pool.connect();
  try {
    await lockClient.query("SELECT pg_advisory_lock(hashtext('insurecore.migrations'))");
    for (const file of files) {
      const sql = await readFile(resolve(migrationsDir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = applied.get(file);
      if (existing) {
        if (existing !== checksum) {
          throw new Error(
            `Migration ${file} was modified after being applied (checksum mismatch). ` +
              'Create a new migration instead of editing history.',
          );
        }
        continue;
      }
      const started = Date.now();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (name, checksum, duration_ms) VALUES ($1,$2,$3)',
          [file, checksum, Date.now() - started],
        );
        await client.query('COMMIT');
        appliedNow.push(file);
        logger.info({ file, durationMs: Date.now() - started }, 'Migration applied');
        // eslint-disable-next-line no-console
        console.log(`  applied ${file} (${Date.now() - started}ms)`);
      } catch (error) {
        await rollbackQuietly(client);
        throw new Error(`Migration ${file} failed: ${error instanceof Error ? error.message : error}`);
      } finally {
        client.release();
      }
    }
  } finally {
    await lockClient.query("SELECT pg_advisory_unlock(hashtext('insurecore.migrations'))");
    lockClient.release();
  }
  return { applied: appliedNow, skipped: files.length - appliedNow.length };
}

async function rollbackQuietly(client: PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // ignore
  }
}

if (process.argv[1]?.includes('migrate')) {
  migrate()
    .then((result) => {
      // eslint-disable-next-line no-console
      console.log(
        result.applied.length
          ? `Migrations complete: ${result.applied.length} applied, ${result.skipped} already up to date.`
          : `Database is up to date (${result.skipped} migrations).`,
      );
      return closePool();
    })
    .catch((error) => {
      // eslint-disable-next-line no-console
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
      return closePool();
    });
}
