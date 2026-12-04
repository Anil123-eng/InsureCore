import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { logger } from '../lib/logger.js';

let cached: Record<string, unknown> | null = null;

const CANDIDATES = [
  process.env.OPENAPI_PATH,
  resolve(process.cwd(), 'openapi.yaml'),
  resolve(process.cwd(), 'services/api/openapi.yaml'),
  resolve(process.cwd(), '../../services/api/openapi.yaml'),
].filter((value): value is string => Boolean(value));

/** Loads the hand-written OpenAPI 3.1 contract that is served at /docs. */
export function loadOpenApiSpec(): Record<string, unknown> {
  if (cached) return cached;
  for (const candidate of CANDIDATES) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed = parse(readFileSync(candidate, 'utf8')) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.openapi) {
        cached = parsed;
        return parsed;
      }
    } catch (error) {
      logger.warn({ candidate, err: error instanceof Error ? error.message : error }, 'OpenAPI file could not be parsed');
    }
  }
  cached = {
    openapi: '3.1.0',
    info: { title: 'InsureCore API', version: '1.0.0', description: 'OpenAPI document not found in this deployment.' },
    paths: {},
  };
  return cached;
}
