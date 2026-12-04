import type { PoolClient } from 'pg';
import type { NotificationChannel } from '@insurecore/shared';
import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';

export interface NotificationInput {
  channel: NotificationChannel;
  recipient: string;
  template: string;
  payload: Record<string, unknown>;
  dedupeKey: string;
}

let transporter: Transporter | null = null;

function mailer(): Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.notifications.smtpHost,
      port: config.notifications.smtpPort,
      secure: false,
      ignoreTLS: true,
      connectionTimeout: 3000,
      greetingTimeout: 3000,
      socketTimeout: 5000,
    });
  }
  return transporter;
}

export function renderTemplate(template: string, payload: Record<string, unknown>): { subject: string; body: string } {
  const name = String(payload.customerName ?? payload.fullName ?? 'there');
  const reference = String(
    payload.policyNumber ?? payload.claimNumber ?? payload.quoteNumber ?? payload.settlementNumber ?? '',
  );
  const amount = payload.amount ? ` Amount: ${String(payload.amount)}.` : '';
  const table: Record<string, { subject: string; body: string }> = {
    welcome: {
      subject: 'Welcome to InsureCore',
      body: `Hello ${name}, your InsureCore account is ready. You can now request quotes and manage your cover.`,
    },
    quote_ready: {
      subject: `Your quote ${reference} is ready`,
      body: `Hello ${name}, your quote is ready to review. Quote ${reference}.${amount}`,
    },
    policy_issued: {
      subject: `Policy ${reference} is active`,
      body: `Hello ${name}, your policy ${reference} is now active.${amount}`,
    },
    policy_cancelled: {
      subject: `Policy ${reference} cancelled`,
      body: `Hello ${name}, policy ${reference} has been cancelled.`,
    },
    policy_renewed: {
      subject: `Policy ${reference} renewed`,
      body: `Hello ${name}, policy ${reference} has been renewed.${amount}`,
    },
    policy_endorsed: {
      subject: `Policy ${reference} updated`,
      body: `Hello ${name}, an endorsement has been applied to policy ${reference}.`,
    },
    claim_received: {
      subject: `Claim ${reference} received`,
      body: `Hello ${name}, we have received claim ${reference} and will keep you updated.`,
    },
    claim_decision: {
      subject: `Decision on claim ${reference}`,
      body: `Hello ${name}, a decision has been recorded on claim ${reference}.${amount}`,
    },
    appeal_received: {
      subject: `Appeal received for claim ${reference}`,
      body: `Hello ${name}, your appeal for claim ${reference} is being reviewed independently.`,
    },
    appeal_decided: {
      subject: `Appeal decision for claim ${reference}`,
      body: `Hello ${name}, the appeal for claim ${reference} has been decided.`,
    },
    settlement_created: {
      subject: `Settlement prepared for claim ${reference}`,
      body: `Hello ${name}, a settlement has been prepared for claim ${reference}.${amount}`,
    },
    settlement_paid: {
      subject: `Payment sent for claim ${reference}`,
      body: `Hello ${name}, your claim ${reference} has been settled and the payment has been sent.${amount}`,
    },
  };
  const chosen = table[template] ?? {
    subject: 'InsureCore update',
    body: `Hello ${name}, there is an update on your InsureCore account.`,
  };
  return chosen;
}

/**
 * Records a notification in the same transaction as the business event, with
 * a dedupe key so outbox retries cannot notify a customer twice.
 */
export async function queueNotification(client: PoolClient, input: NotificationInput): Promise<boolean> {
  const inserted = await client.query(
    `INSERT INTO notifications (channel, recipient, template, payload, status, dedupe_key)
     VALUES ($1,$2,$3,$4,'queued',$5)
     ON CONFLICT (dedupe_key) DO NOTHING
     RETURNING id`,
    [input.channel, input.recipient, input.template, JSON.stringify(input.payload), input.dedupeKey],
  );
  return (inserted.rowCount ?? 0) > 0;
}

export interface QueuedNotificationRow {
  id: string;
  channel: NotificationChannel;
  recipient: string;
  template: string;
  payload: Record<string, unknown>;
}

/**
 * Sends or sandboxes a queued notification. With notifications disabled (the
 * default), the sandbox marks delivery as successful with a sandbox provider
 * reference so the full workflow is observable without SMTP.
 */
export async function dispatchNotification(row: QueuedNotificationRow): Promise<void> {
  const { subject, body } = renderTemplate(row.template, row.payload);
  try {
    if (config.notifications.enabled && row.channel === 'email') {
      const info = await mailer().sendMail({
        from: config.notifications.from,
        to: row.recipient,
        subject,
        text: body,
      });
      const providerRef = String(info.messageId ?? `smtp:${row.id}`);
      await updateStatus(row.id, 'sent', providerRef, null);
      return;
    }
    // SMS provider is mocked; email without SMTP is a captured sandbox send.
    const providerRef = `${row.channel}-sandbox:${row.id}`;
    logger.info({ notificationId: row.id, channel: row.channel, template: row.template }, 'Sandbox notification delivered');
    await updateStatus(row.id, 'sent', providerRef, null);
  } catch (error) {
    logger.warn(
      { notificationId: row.id, err: error instanceof Error ? error.message : error },
      'Notification delivery failed',
    );
    await updateStatus(row.id, 'failed', null, error instanceof Error ? error.message.slice(0, 500) : 'unknown');
  }
}

async function updateStatus(
  id: string,
  status: 'sent' | 'failed',
  providerRef: string | null,
  error: string | null,
): Promise<void> {
  const { query } = await import('../db/pool.js');
  await query(
    `UPDATE notifications
        SET status = $2, provider_ref = $3, error = $4,
            sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
      WHERE id = $1`,
    [id, status, providerRef, error],
  );
}
