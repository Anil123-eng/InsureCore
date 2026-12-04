import { afterAll, beforeAll, beforeEach } from 'vitest';
import { Client } from 'pg';

async function ensureDatabase(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL!);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!/^[a-zA-Z0-9_]+$/.test(database)) throw new Error('Unsafe test database name');
  const adminUrl = new URL(url.toString());
  adminUrl.pathname = '/postgres';

  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (existing.rowCount === 0) {
      await client.query(`CREATE DATABASE "${database}"`);
    }
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== '42P04') throw error;
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  await ensureDatabase();
  // Import after the environment in tests/env.ts has taken effect.
  const { migrate } = await import('../src/db/migrate.js');
  await migrate();
});

beforeEach(async () => {
  const { query, closePool } = await import('../src/db/pool.js');
  const result = await query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
  );
  if (result.rows.length === 0) return;
  const tables = result.rows.map((row) => `"${row.tablename}"`).join(', ');
  await query(`TRUNCATE TABLE ${tables} CASCADE`);
  void closePool;
});

afterAll(async () => {
  const { closePool } = await import('../src/db/pool.js');
  await closePool();
});
