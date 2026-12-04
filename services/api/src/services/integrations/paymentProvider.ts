import { randomUUID } from 'node:crypto';
import type { PaymentStatus } from '@insurecore/shared';
import { config } from '../../config.js';
import { hmacSha256Hex } from '../../lib/crypto.js';
import { logger } from '../../lib/logger.js';

export interface ChargeRequest {
  settlementId: string;
  amount: string;
  currency: 'USD';
  reference: string;
  idempotencyKey: string;
  simulateFailure?: boolean;
}

export interface ChargeResult {
  status: Extract<PaymentStatus, 'success' | 'failed'>;
  provider: string;
  providerReference: string;
  amount: string;
  failureReason?: string;
  raw: Record<string, unknown>;
}

/**
 * Sandbox payment gateway with the same contract as a real PSP:
 * idempotent by reference, explicit success/failure, no card data handled.
 * The reference is derived from the settlement and attempt so retries never
 * create a second charge for the same attempt.
 */
export async function charge(request: ChargeRequest): Promise<ChargeResult> {
  const provider = config.payments.provider;
  const providerReference = `${request.reference}:v${request.idempotencyKey.slice(-8)}`;

  if (request.simulateFailure) {
    logger.warn({ settlementId: request.settlementId }, 'Sandbox payment failure requested');
    return {
      status: 'failed',
      provider,
      providerReference,
      amount: request.amount,
      failureReason: 'Sandbox: simulated provider decline',
      raw: { sandbox: true, declined: true },
    };
  }

  const amount = Number(request.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      status: 'failed',
      provider,
      providerReference,
      amount: request.amount,
      failureReason: 'Invalid charge amount',
      raw: { sandbox: true },
    };
  }
  if (amount > 1_000_000) {
    return {
      status: 'failed',
      provider,
      providerReference,
      amount: request.amount,
      failureReason: 'Amount exceeds the sandbox provider limit',
      raw: { sandbox: true },
    };
  }

  // Deterministic success with a provider-side transaction id.
  return {
    status: 'success',
    provider,
    providerReference,
    amount: request.amount,
    raw: {
      sandbox: true,
      transactionId: `txn_${randomUUID()}`,
      processedAt: new Date().toISOString(),
    },
  };
}

/** Verifies the HMAC signature produced by the sandbox gateway. */
export function paymentWebhookSignature(rawBody: Buffer, timestamp: string): string {
  return hmacSha256Hex(`${timestamp}.${rawBody.toString('utf8')}`, config.payments.webhookSecret);
}
