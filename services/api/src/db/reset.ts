import { config } from '../config.js';
import { closePool, query } from './pool.js';
import { migrate } from './migrate.js';

/**
 * DESTRUCTIVE development/test helper. It drops the public schema and re-runs
 * every migration. Production always refuses; other environments must opt in
 * explicitly with ALLOW_DB_RESET=true.
 */
async function main(): Promise<void> {
  if (config.isProd) {
    throw new Error('Refusing to reset a production database');
  }
  if (process.env.ALLOW_DB_RESET !== 'true') {
    throw new Error('Set ALLOW_DB_RESET=true to confirm you want to erase all data');
  }
  // eslint-disable-next-line no-console
  console.log('Dropping schema public and re-running migrations…');
  await query('DROP SCHEMA IF EXISTS public CASCADE');
  await query('CREATE SCHEMA public');
  await query('GRANT ALL ON SCHEMA public TO CURRENT_USER');
  await query('GRANT USAGE ON SCHEMA public TO PUBLIC');
  const result = await migrate();
  // eslint-disable-next-line no-console
  console.log(`Reset complete: ${result.applied.length} migration(s) applied.`);
}

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
