import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';

/**
 * Lints the hand-written OpenAPI 3.1 contract without adding a heavyweight
 * parser dependency. It enforces the properties that matter for this project:
 * valid structure, unique operation ids, documented responses, resolvable
 * local $refs and coverage of every security-sensitive route group.
 */

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;

const operationSchema = z.object({
  operationId: z.string().min(3),
  summary: z.string().min(3),
  responses: z.record(z.string(), z.unknown()),
});

const pathItemSchema = z.record(z.string(), z.unknown());

const documentSchema = z.object({
  openapi: z.literal('3.1.0'),
  info: z.object({
    title: z.string().min(3),
    version: z.string().min(1),
    description: z.string().optional(),
  }),
  servers: z.array(z.object({ url: z.string().url() })).min(1),
  paths: z.record(z.string(), pathItemSchema),
  components: z.object({
    securitySchemes: z.record(z.string(), z.unknown()),
    parameters: z.record(z.string(), z.unknown()),
    responses: z.record(z.string(), z.unknown()),
    schemas: z.record(z.string(), z.unknown()),
  }),
});

const REQUIRED_PATHS = [
  '/health/ready',
  '/auth/login',
  '/auth/refresh',
  '/products',
  '/customers/{customerId}/reveal',
  '/quotes',
  '/quotes/{quoteId}/accept',
  '/policies/{policyId}',
  '/claims',
  '/claims/{claimId}/decision',
  '/documents/{documentId}/content',
  '/settlements/claims/{claimId}',
  '/settlements/{settlementId}/execute',
  '/admin/audit/verify',
  '/dashboard',
];

const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../openapi.yaml');

function fail(message: string, errors: string[]): void {
  errors.push(message);
}

function resolvePointer(root: unknown, pointer: string): unknown {
  const parts = pointer.replace(/^#\//, '').split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current: unknown = root;
  for (const part of parts) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function collectRefs(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, found);
    return found;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (key === '$ref' && typeof item === 'string') found.push(item);
      else collectRefs(item, found);
    }
  }
  return found;
}

function main(): void {
  const errors: string[] = [];
  const raw = parse(readFileSync(file, 'utf8')) as unknown;
  const parsed = documentSchema.safeParse(raw);

  if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error('OpenAPI document failed structural validation:');
    for (const issue of parsed.error.issues) {
      // eslint-disable-next-line no-console
      console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exitCode = 1;
    return;
  }

  const document = parsed.data;
  const operationIds = new Set<string>();
  let operationCount = 0;

  for (const [pathName, item] of Object.entries(document.paths)) {
    if (!pathName.startsWith('/')) fail(`Path ${pathName} must start with "/"`, errors);
    for (const [method, operation] of Object.entries(item)) {
      if (!HTTP_METHODS.includes(method as (typeof HTTP_METHODS)[number])) {
        fail(`Unsupported key "${method}" under path ${pathName}`, errors);
        continue;
      }
      operationCount += 1;
      const result = operationSchema.safeParse(operation);
      if (!result.success) {
        fail(`Operation ${method.toUpperCase()} ${pathName} is incomplete`, errors);
        continue;
      }
      if (operationIds.has(result.data.operationId)) {
        fail(`Duplicate operationId "${result.data.operationId}"`, errors);
      }
      operationIds.add(result.data.operationId);
      const responses = Object.keys(result.data.responses);
      if (responses.length === 0) fail(`Operation ${result.data.operationId} has no responses`, errors);
      for (const status of responses) {
        if (!/^([1-5]\d\d|default)$/.test(status)) {
          fail(`Operation ${result.data.operationId} has invalid response code ${status}`, errors);
        }
      }
    }
  }

  if (operationCount < 40) fail(`Only ${operationCount} operations documented; expected at least 40`, errors);

  for (const pathName of REQUIRED_PATHS) {
    if (!Object.prototype.hasOwnProperty.call(document.paths, pathName)) {
      fail(`Required path ${pathName} is not documented`, errors);
    }
  }

  for (const scheme of ['bearerAuth', 'refreshCookie']) {
    if (!Object.prototype.hasOwnProperty.call(document.components.securitySchemes, scheme)) {
      fail(`Security scheme ${scheme} is missing`, errors);
    }
  }

  if (Object.keys(document.components.schemas).length < 15) {
    fail('Fewer than 15 reusable schemas are documented', errors);
  }

  const refs = collectRefs(document);
  for (const ref of refs) {
    if (!ref.startsWith('#/')) continue;
    if (resolvePointer(document, ref) === undefined) {
      fail(`Unresolvable $ref ${ref}`, errors);
    }
  }

  if (errors.length) {
    // eslint-disable-next-line no-console
    console.error(`OpenAPI validation failed with ${errors.length} error(s):`);
    for (const error of errors) {
      // eslint-disable-next-line no-console
      console.error(`  - ${error}`);
    }
    process.exitCode = 1;
    return;
  }

  // eslint-disable-next-line no-console
  console.log(
    `OpenAPI ${document.openapi} OK — ${Object.keys(document.paths).length} paths, ` +
      `${operationCount} operations, ${operationIds.size} unique operationIds, ` +
      `${Object.keys(document.components.schemas).length} schemas, ${refs.length} refs resolved.`,
  );
}

main();
