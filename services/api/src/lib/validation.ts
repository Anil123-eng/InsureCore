import type { Request } from 'express';
import { z } from 'zod';
import { ValidationError, zodDetails } from './errors.js';

function parse<T extends z.ZodType>(schema: T, input: unknown, label: string): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError(`Invalid ${label}`, zodDetails(result.error));
  }
  return result.data;
}

export function parseBody<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  return parse(schema, req.body ?? {}, 'request body');
}

export function parseQuery<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  return parse(schema, req.query ?? {}, 'query parameters');
}

export function parseParams<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  return parse(schema, req.params ?? {}, 'route parameters');
}
