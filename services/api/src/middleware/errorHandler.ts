import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import { AppError, ERROR_CODES, isAppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getRequestId } from '../lib/http.js';

interface PgError {
  code?: string;
  constraint?: string;
  detail?: string;
  table?: string;
}

const PG_MESSAGES: Record<string, { status: number; code: string; message: string }> = {
  '23505': { status: 409, code: 'CONFLICT', message: 'A record with these unique details already exists' },
  '23503': { status: 409, code: 'CONFLICT', message: 'This action references a record that does not exist' },
  '23514': { status: 422, code: 'VALIDATION_ERROR', message: 'A business rule constraint rejected this change' },
  '23502': { status: 422, code: 'VALIDATION_ERROR', message: 'A required field is missing' },
  '40001': { status: 503, code: 'CONFLICT', message: 'The request conflicted with another update. Please retry.' },
  '40P01': { status: 503, code: 'CONFLICT', message: 'The request conflicted with another update. Please retry.' },
  '57014': { status: 503, code: 'DEPENDENCY_UNAVAILABLE', message: 'The database query timed out' },
};

function normalize(error: unknown): AppError {
  if (error instanceof ZodError) {
    return new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Validation failed', {
      issues: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  if (isAppError(error)) return error;

  if (error instanceof MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return new AppError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The uploaded file is too large');
    }
    return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'The file upload was rejected', {
      reason: error.code,
    });
  }

  const pg = error as PgError;
  if (pg && typeof pg === 'object' && pg.code && PG_MESSAGES[pg.code]) {
    const mapped = PG_MESSAGES[pg.code]!;
    const constraint = pg.constraint ? ` (${pg.constraint})` : '';
    return new AppError(mapped.status, mapped.code as never, `${mapped.message}${constraint}`);
  }

  if (
    error instanceof SyntaxError &&
    'status' in error &&
    (error as unknown as { status: number }).status === 400 &&
    'body' in error
  ) {
    return new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'The request body is not valid JSON');
  }

  return new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'An unexpected error occurred');
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: ERROR_CODES.NOT_FOUND,
      message: `No route matches ${req.method} ${req.originalUrl}`,
      requestId: getRequestId(res),
    },
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction): void {
  const appError = normalize(error);
  const requestId = getRequestId(res);

  if (appError.status >= 500) {
    logger.error(
      { err: error, requestId, path: req.originalUrl, method: req.method },
      'Unhandled request error',
    );
  } else {
    logger.warn(
      { code: appError.code, requestId, path: req.originalUrl, method: req.method },
      appError.message,
    );
  }

  if (res.headersSent) return;

  if (appError.details && typeof appError.details === 'object' && 'retryAfterSeconds' in appError.details) {
    res.setHeader('retry-after', String((appError.details as { retryAfterSeconds: number }).retryAfterSeconds));
  }

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.expose ? appError.message : 'An unexpected error occurred',
      ...(appError.expose && appError.details !== undefined ? { details: appError.details } : {}),
      requestId,
    },
  });
}
