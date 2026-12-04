import type { PoolClient } from 'pg';
import { sha256Hex, stableStringify } from './crypto.js';

export interface OutboxInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  dedupeKey?: string;
}

/**
 * Transactional outbox write. Call inside the business transaction so the
 * event is committed atomically with the state change. `dedupeKey` guarantees
 * at-most-once enqueue for the same logical event.
 */
export async function enqueueOutbox(client: PoolClient, input: OutboxInput): Promise<void> {
  const dedupeKey =
    input.dedupeKey ??
    sha256Hex(
      `${input.eventType}|${input.aggregateType}|${input.aggregateId}|${stableStringify(input.payload)}`,
    );
  await client.query(
    `INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload, dedupe_key)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [input.eventType, input.aggregateType, input.aggregateId, JSON.stringify(input.payload), dedupeKey],
  );
}
