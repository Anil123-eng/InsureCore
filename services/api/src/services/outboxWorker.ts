import type { PoolClient } from 'pg';
import type { NotificationChannel } from '@insurecore/shared';
import { query, withTransaction } from '../db/pool.js';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { decryptPii } from '../lib/crypto.js';
import { outboxFailures } from '../lib/metrics.js';
import {
  dispatchNotification,
  queueNotification,
  type NotificationInput,
} from '../services/notifications.js';

interface OutboxRow {
  id: number;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  attempts: number;
}

interface Contact {
  customerId: string | null;
  email: string | null;
  phone: string | null;
  name: string;
}

async function contactFor(client: PoolClient, payload: Record<string, unknown>): Promise<Contact> {
  const payloadEmail = typeof payload.customerEmail === 'string' ? payload.customerEmail : null;
  const payloadName = typeof payload.customerName === 'string' ? payload.customerName : null;

  if (typeof payload.customerId === 'string') {
    const row = await client.query<{ email: string; full_name: string; phone_enc: string }>(
      'SELECT email, full_name, phone_enc FROM customers WHERE id = $1',
      [payload.customerId],
    );
    if (row.rows[0]) {
      const customer = row.rows[0];
      return {
        customerId: payload.customerId,
        email: customer.email,
        phone: decryptPii(customer.phone_enc),
        name: payloadName ?? customer.full_name,
      };
    }
  }
  if (typeof payload.email === 'string') {
    return { customerId: null, email: payload.email, phone: null, name: payloadName ?? 'there' };
  }
  if (typeof payload.claimId === 'string') {
    const row = await client.query<{ id: string; email: string; full_name: string; phone_enc: string }>(
      `SELECT cu.id, cu.email, cu.full_name, cu.phone_enc
         FROM claims c JOIN customers cu ON cu.id = c.customer_id WHERE c.id = $1`,
      [payload.claimId],
    );
    if (row.rows[0]) {
      const customer = row.rows[0];
      return {
        customerId: customer.id,
        email: customer.email,
        phone: decryptPii(customer.phone_enc),
        name: payloadName ?? customer.full_name,
      };
    }
  }
  if (typeof payload.settlementId === 'string') {
    const row = await client.query<{ id: string; email: string; full_name: string; phone_enc: string }>(
      `SELECT cu.id, cu.email, cu.full_name, cu.phone_enc
         FROM settlements s JOIN claims c ON c.id = s.claim_id
         JOIN customers cu ON cu.id = c.customer_id WHERE s.id = $1`,
      [payload.settlementId],
    );
    if (row.rows[0]) {
      const customer = row.rows[0];
      return {
        customerId: customer.id,
        email: customer.email,
        phone: decryptPii(customer.phone_enc),
        name: payloadName ?? customer.full_name,
      };
    }
  }
  if (typeof payload.policyId === 'string') {
    const row = await client.query<{ id: string; email: string; full_name: string; phone_enc: string }>(
      `SELECT cu.id, cu.email, cu.full_name, cu.phone_enc
         FROM policies p JOIN customers cu ON cu.id = p.customer_id WHERE p.id = $1`,
      [payload.policyId],
    );
    if (row.rows[0]) {
      const customer = row.rows[0];
      return {
        customerId: customer.id,
        email: customer.email,
        phone: decryptPii(customer.phone_enc),
        name: payloadName ?? customer.full_name,
      };
    }
  }
  return { customerId: null, email: payloadEmail, phone: null, name: payloadName ?? 'there' };
}

const TEMPLATES: Record<string, { template: string; channels: NotificationChannel[] }> = {
  'customer.welcome': { template: 'welcome', channels: ['email'] },
  'quote.created': { template: 'quote_ready', channels: ['email'] },
  'policy.issued': { template: 'policy_issued', channels: ['email'] },
  'policy.cancelled': { template: 'policy_cancelled', channels: ['email'] },
  'policy.renewed': { template: 'policy_renewed', channels: ['email'] },
  'policy.endorsed': { template: 'policy_endorsed', channels: ['email'] },
  'claim.submitted': { template: 'claim_received', channels: ['email'] },
  'claim.approve': { template: 'claim_decision', channels: ['email', 'sms'] },
  'claim.partial_approve': { template: 'claim_decision', channels: ['email', 'sms'] },
  'claim.reject': { template: 'claim_decision', channels: ['email', 'sms'] },
  'claim.request_info': { template: 'claim_decision', channels: ['email', 'sms'] },
  'claim.appealed': { template: 'appeal_received', channels: ['email'] },
  'appeal.upheld': { template: 'appeal_decided', channels: ['email'] },
  'appeal.overturned': { template: 'appeal_decided', channels: ['email'] },
  'appeal.rejected': { template: 'appeal_decided', channels: ['email'] },
  'settlement.created': { template: 'settlement_created', channels: ['email'] },
  'settlement.paid': { template: 'settlement_paid', channels: ['email', 'sms'] },
};

async function handleEvent(row: OutboxRow): Promise<void> {
  const mapping = TEMPLATES[row.event_type];
  if (!mapping) {
    logger.debug({ eventType: row.event_type, outboxId: row.id }, 'No notification mapping for outbox event');
    return;
  }

  await withTransaction(async (client) => {
    const contact = await contactFor(client, row.payload);
    if (!contact.email && !contact.phone) {
      logger.warn({ eventType: row.event_type, outboxId: row.id }, 'No customer contact for event');
      return;
    }
    const templatePayload = {
      ...row.payload,
      customerName: contact.name,
    };
    for (const channel of mapping.channels) {
      const recipient = channel === 'email' ? contact.email : contact.phone;
      if (!recipient) continue;
      const input: NotificationInput = {
        channel,
        recipient,
        template: mapping.template,
        payload: templatePayload,
        dedupeKey: `outbox:${row.id}:${channel}`,
      };
      await queueNotification(client, input);
    }
  });
}

async function dispatchQueued(limit = 25): Promise<number> {
  const rows = await query<{
    id: string;
    channel: NotificationChannel;
    recipient: string;
    template: string;
    payload: Record<string, unknown>;
  }>(
    `SELECT id, channel, recipient, template, payload
       FROM notifications WHERE status = 'queued' ORDER BY created_at ASC LIMIT $1`,
    [limit],
  );
  for (const row of rows.rows) {
    await dispatchNotification(row);
  }
  return rows.rowCount ?? 0;
}

/**
 * Claims a batch of outbox events with SKIP LOCKED, processes them outside the
 * claim transaction, and records retry/backoff state. Safe to run in every API
 * replica or in a dedicated worker process.
 */
export async function processOutboxOnce(limit = 20): Promise<{ processed: number; failed: number }> {
  const claimed = await withTransaction(async (client) => {
    const rows = await client.query<OutboxRow>(
      `SELECT * FROM outbox_events
        WHERE status IN ('pending','failed','processing')
          AND available_at <= now()
        ORDER BY id ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED`,
      [limit],
    );
    for (const row of rows.rows) {
      await client.query(
        `UPDATE outbox_events
            SET status = 'processing', attempts = attempts + 1,
                available_at = now() + interval '2 minutes'
          WHERE id = $1`,
        [row.id],
      );
    }
    return rows.rows;
  });

  let processed = 0;
  let failed = 0;

  for (const row of claimed) {
    try {
      await handleEvent(row);
      await query(
        "UPDATE outbox_events SET status = 'processed', processed_at = now(), last_error = NULL WHERE id = $1",
        [row.id],
      );
      processed += 1;
    } catch (error) {
      const attempts = row.attempts + 1;
      const exhausted = attempts >= config.jobs.maxAttempts;
      const delayMs = Math.min(5 * 60_000, 1000 * 2 ** Math.min(attempts, 8));
      await query(
        `UPDATE outbox_events
            SET status = $2, last_error = $3,
                available_at = now() + ($4::int * interval '1 millisecond')
          WHERE id = $1`,
        [
          row.id,
          exhausted ? 'failed' : 'pending',
          error instanceof Error ? error.message.slice(0, 1000) : 'unknown',
          delayMs,
        ],
      );
      if (exhausted) outboxFailures.inc();
      failed += 1;
      logger.error(
        { outboxId: row.id, eventType: row.event_type, attempts, exhausted, err: error },
        'Outbox event processing failed',
      );
    }
  }

  await dispatchQueued().catch((error) => {
    logger.warn({ err: error }, 'Notification dispatch pass failed');
  });

  return { processed, failed };
}

let timer: NodeJS.Timeout | null = null;
let running = false;

export function startOutboxLoop(): void {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    processOutboxOnce()
      .catch((error) => logger.error({ err: error }, 'Outbox loop iteration failed'))
      .finally(() => {
        running = false;
      });
  }, config.jobs.outboxPollMs);
  timer.unref?.();
  logger.info({ intervalMs: config.jobs.outboxPollMs }, 'Outbox worker started');
}

export function stopOutboxLoop(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
