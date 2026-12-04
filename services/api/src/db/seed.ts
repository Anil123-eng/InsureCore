import { config } from '../config.js';
import { closePool } from './pool.js';
import { seedDatabase } from './seedData.js';
import { logger } from '../lib/logger.js';

async function main(): Promise<void> {
  if (config.isProd) {
    throw new Error('Refusing to seed a production database');
  }
  // eslint-disable-next-line no-console
  console.log('Seeding InsureCore development data…');
  const result = await seedDatabase();
  // eslint-disable-next-line no-console
  console.log(`Seed complete. Sign in with any demo account and password: ${result.password}`);
  logger.info(
    { adminId: result.adminId, agentId: result.agentId, customerId: result.customerId },
    'Development seed completed',
  );
}

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
