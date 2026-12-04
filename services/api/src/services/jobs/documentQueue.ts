import { Queue, Worker, type Job } from 'bullmq';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';

const QUEUE_NAME = 'insurecore-documents';

let queue: Queue | null = null;

function connection() {
  return { url: config.redisUrl };
}

function getQueue(): Queue {
  if (!queue) {
    queue = new Queue(QUEUE_NAME, { connection: connection() });
  }
  return queue;
}

/** Returns false when Redis/BullMQ is unavailable so the caller scans inline. */
export async function enqueueDocumentScan(documentId: string): Promise<boolean> {
  if (!config.jobs.enabled || !config.redisEnabled) return false;
  try {
    await getQueue().add(
      'scan',
      { documentId },
      {
        jobId: `document:${documentId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    );
    return true;
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : error, documentId },
      'Could not enqueue document scan; falling back to inline scan',
    );
    return false;
  }
}

export function createDocumentWorker(
  processor: (documentId: string) => Promise<unknown>,
): Worker | null {
  if (!config.redisEnabled) return null;
  const worker = new Worker(
    QUEUE_NAME,
    async (job: Job<{ documentId: string }>) => processor(job.data.documentId),
    { connection: connection(), concurrency: 2 },
  );
  worker.on('failed', (job, error) => {
    logger.error({ jobId: job?.id, err: error.message }, 'Document scan job failed');
  });
  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'Document scan job completed');
  });
  return worker;
}

export async function closeDocumentQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}
