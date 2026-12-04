import { createServer } from 'node:http';
import { config } from './config.js';
import { logger } from './lib/logger.js';
import { initRedis, closeRedis } from './lib/redis.js';
import { closePool, databaseHealth } from './db/pool.js';
import { createApp } from './app.js';
import { warmProductCatalog } from './modules/products/service.js';
import { startOutboxLoop, stopOutboxLoop } from './services/outboxWorker.js';
import { closeDocumentQueue, createDocumentWorker } from './services/jobs/documentQueue.js';
import { scanDocument } from './modules/documents/service.js';

async function main(): Promise<void> {
  const database = await databaseHealth();
  if (database.status !== 'ok') {
    logger.error({ detail: database.detail }, 'PostgreSQL is not reachable; refusing to start');
    process.exit(1);
  }

  await initRedis();
  await warmProductCatalog().catch((error) => {
    logger.warn({ err: error instanceof Error ? error.message : error }, 'Product catalogue warm-up failed');
  });

  const app = createApp();
  const server = createServer(app);

  let worker: ReturnType<typeof createDocumentWorker> = null;
  if (config.jobs.enabled && (config.jobs.workerInline || config.isDev)) {
    startOutboxLoop();
    worker = createDocumentWorker(scanDocument);
    logger.info('Inline background workers started (development mode)');
  }

  server.listen(config.port, () => {
    logger.info(
      { port: config.port, api: config.apiBasePath, docs: '/docs', env: config.nodeEnv },
      'InsureCore API listening',
    );
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Graceful shutdown started');
    stopOutboxLoop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (worker) await worker.close();
    await closeDocumentQueue();
    await closeRedis();
    await closePool();
    logger.info('Graceful shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled promise rejection');
  });
  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'Uncaught exception; shutting down');
    void shutdown('uncaughtException');
  });
}

main().catch((error) => {
  logger.fatal({ err: error }, 'API failed to start');
  process.exit(1);
});
