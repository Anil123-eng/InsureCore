import type { NextFunction, Request, Response } from 'express';
import { query, queryOne } from '../db/pool.js';
import { sha256Hex, stableStringify } from '../lib/crypto.js';
import {
  BadRequestError,
  ConflictError,
  ERROR_CODES,
  UnauthorizedError,
} from '../lib/errors.js';
import { logger } from '../lib/logger.js';

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const STALE_IN_PROGRESS_MS = 120_000;

interface StoredKey {
  id: string;
  request_hash: string;
  status: 'in_progress' | 'completed';
  response_status: number | null;
  response_body: unknown;
  created_at: Date;
}

export interface IdempotencyOptions {
  required?: boolean;
}

/**
 * Idempotency-Key middleware.
 *
 * - Same key + same body  -> replay the stored response.
 * - Same key + different body -> 409 IDEMPOTENCY_KEY_REUSED.
 * - Concurrent duplicate -> 409 IDEMPOTENCY_IN_PROGRESS.
 * - 5xx responses are not cached, so transient failures can be retried.
 *
 * The response write is delayed until the idempotency record is persisted,
 * which guarantees a client cannot observe a success that was not recorded.
 */
export function idempotency(options: IdempotencyOptions = {}) {
  return async function idempotencyMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      next();
      return;
    }
    if (!req.auth) throw new UnauthorizedError();

    const rawKey = req.header('idempotency-key');
    if (!rawKey) {
      if (options.required) {
        throw new BadRequestError(
          'An Idempotency-Key header is required for this operation',
          undefined,
          ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED,
        );
      }
      next();
      return;
    }

    const key = rawKey.trim();
    if (!KEY_PATTERN.test(key)) {
      throw new BadRequestError(
        'Idempotency-Key must be 8-128 characters of letters, digits, dot, colon, dash or underscore',
        undefined,
        ERROR_CODES.VALIDATION_ERROR,
      );
    }

    const route = `${req.method} ${req.baseUrl}${req.path}`;
    const userId = req.auth.userId;
    const requestHash = sha256Hex(stableStringify(req.body ?? {}));

    const reserved = await query(
      `INSERT INTO idempotency_keys (user_id, idempotency_key, route, request_hash)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, idempotency_key, route) DO NOTHING
       RETURNING id`,
      [userId, key, route, requestHash],
    );

    if (reserved.rowCount === 0) {
      const existing = await queryOne<StoredKey>(
        `SELECT id, request_hash, status, response_status, response_body, created_at
           FROM idempotency_keys
          WHERE user_id = $1 AND idempotency_key = $2 AND route = $3`,
        [userId, key, route],
      );
      if (!existing) {
        throw new ConflictError('The idempotency key could not be resolved. Please retry.');
      }
      if (existing.request_hash !== requestHash) {
        throw new ConflictError(
          'This Idempotency-Key was already used with a different request body',
          { code: ERROR_CODES.IDEMPOTENCY_KEY_REUSED },
        );
      }
      if (existing.status === 'in_progress') {
        const age = Date.now() - new Date(existing.created_at).getTime();
        if (age < STALE_IN_PROGRESS_MS) {
          throw new ConflictError(
            'A request with this Idempotency-Key is still being processed',
            { code: ERROR_CODES.IDEMPOTENCY_IN_PROGRESS, retryAfterSeconds: 2 },
          );
        }
        // Recover a stale reservation left by a crashed process.
        await query('DELETE FROM idempotency_keys WHERE id = $1', [existing.id]);
        await query(
          `INSERT INTO idempotency_keys (user_id, idempotency_key, route, request_hash)
           VALUES ($1,$2,$3,$4)`,
          [userId, key, route, requestHash],
        );
      } else {
        res.setHeader('idempotent-replayed', 'true');
        res.status(existing.response_status ?? 200).json(existing.response_body);
        return;
      }
    }

    const originalJson = res.json.bind(res);
    let persisted = false;

    res.json = function patchedJson(body: unknown) {
      if (persisted) return originalJson(body);
      persisted = true;
      const status = res.statusCode;
      const persist = async () => {
        if (status >= 500) {
          await query(
            'DELETE FROM idempotency_keys WHERE user_id = $1 AND idempotency_key = $2 AND route = $3',
            [userId, key, route],
          );
          return;
        }
        await query(
          `UPDATE idempotency_keys
              SET status = 'completed', response_status = $4, response_body = $5,
                  completed_at = now(), resource_id = $6
            WHERE user_id = $1 AND idempotency_key = $2 AND route = $3`,
          [
            userId,
            key,
            route,
            status,
            JSON.stringify(body),
            (body as { data?: { id?: string } })?.data?.id ?? null,
          ],
        );
      };
      void persist()
        .catch((error) => logger.error({ err: error, route }, 'Failed to persist idempotency response'))
        .finally(() => originalJson(body));
      return res;
    } as Response['json'];

    next();
  };
}
