import { createServer } from 'node:http';
import { config } from './config.js';
import { logger } from './lib/logger.js';
import { initRedis, closeRedis } from './lib/redis.js';
import { closePool, databaseHealth } from './db/pool.js';
import { createApp } from './app.js';
import { startOutboxLoop, stopOutboxLoop } from './services/outboxWorker.js';
import { closeDocumentQueue, createDocumentWorker } from './services/jobs/documentQueue.js';
import { scanDocument } from './modules/documents/service.js';

/**
 * Dedicated worker process. It exposes a small health server for orchestrators
 * and runs the transactional-outbox consumer plus BullMQ document scanning.
 * In development the API can run the same loops inline (WORKER_INLINE=true).
 */
async function main(): Promise<void> {
  const database = await databaseHealth();
  if (database.status !== 'ok') {
    logger.error({ detail: database.detail }, 'PostgreSQL is not reachable; refusing to start worker');
    process.exit(1);
  }
  await initRedis();

  if (!config.jobs.enabled) {
    logger.warn('JOBS_ENABLED=false; worker started but will not process queues');
  } else {
    startOutboxLoop();
    createDocumentWorker(scanDocument);
  }

  const health = createServer((req, res) => {
    if (req.url === '/healthz' || req.url === '/readyz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', service: `${config.serviceName}-worker`, version: config.version }));
      return;
    }
    res.writeHead(404).end();
  });
  health.listen(config.port + 1, () => logger.info({ port: config.port + 1 }, 'Worker health endpoint listening'));

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Worker shutdown started');
    stopOutboxLoop();
    await new Promise<void>((resolve) => health.close(() => resolve()));
    await closeDocumentQueue();
    await closeRedis();
    await closePool();
    logger.info('Worker shutdown complete');
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Worker failed to start');
  process.exit(1);
});
