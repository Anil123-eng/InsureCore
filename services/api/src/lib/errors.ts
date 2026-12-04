import { z } from 'zod';

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INVALID_STATE: 'INVALID_STATE',
  IDEMPOTENCY_KEY_REQUIRED: 'IDEMPOTENCY_KEY_REQUIRED',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  IDEMPOTENCY_IN_PROGRESS: 'IDEMPOTENCY_IN_PROGRESS',
  RATE_LIMITED: 'RATE_LIMITED',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ErrorDetail {
  path?: string;
  message: string;
  code?: string;
}

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly expose: boolean;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'The request is invalid', details?: unknown, code: ErrorCode = ERROR_CODES.VALIDATION_ERROR) {
    super(400, code, message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication is required', details?: unknown) {
    super(401, ERROR_CODES.UNAUTHORIZED, message, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You are not allowed to perform this action', details?: unknown) {
    super(403, ERROR_CODES.FORBIDDEN, message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(resource = 'Resource', details?: unknown) {
    super(404, ERROR_CODES.NOT_FOUND, `${resource} was not found`, details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'The request conflicts with the current state', details?: unknown) {
    super(409, ERROR_CODES.CONFLICT, message, details);
  }
}

export class InvalidStateError extends AppError {
  constructor(message: string, details?: unknown) {
    super(409, ERROR_CODES.INVALID_STATE, message, details);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(422, ERROR_CODES.VALIDATION_ERROR, message, details);
  }
}

export class RateLimitError extends AppError {
  constructor(retryAfterSeconds: number) {
    super(429, ERROR_CODES.RATE_LIMITED, 'Too many requests. Please try again later.', {
      retryAfterSeconds,
    });
  }
}

export class DependencyError extends AppError {
  constructor(service: string, details?: unknown) {
    super(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, `The ${service} service is temporarily unavailable`, details);
  }
}

export class PaymentError extends AppError {
  constructor(message = 'The payment provider rejected this transaction', details?: unknown) {
    super(502, ERROR_CODES.PAYMENT_FAILED, message, details);
  }
}

export class InternalError extends AppError {
  constructor(message = 'An unexpected error occurred') {
    super(500, ERROR_CODES.INTERNAL_ERROR, message);
  }
}

export function zodDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || undefined,
    message: issue.message,
    code: issue.code,
  }));
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
