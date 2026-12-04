import { z } from 'zod';
import { config } from '../config.js';
import { DependencyError, ValidationError, zodDetails } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { premiumEngineFailures } from '../lib/metrics.js';

const premiumLineSchema = z.object({
  code: z.string(),
  label: z.string(),
  amount: z.string(),
});

const premiumBreakdownSchema = z.object({
  ratingVersion: z.string(),
  currency: z.string(),
  lines: z.array(premiumLineSchema),
  subtotal: z.string(),
  discounts: z.string(),
  taxes: z.string(),
  fees: z.string(),
  total: z.string(),
  monthlyTotal: z.string(),
});

const eligibilityReasonSchema = z.object({
  code: z.string(),
  message: z.string(),
});

const eligibilitySchema = z.object({
  decision: z.enum(['eligible', 'partially_eligible', 'not_eligible']),
  eligible: z.boolean(),
  reasons: z.array(eligibilityReasonSchema),
  payableAmount: z.string(),
  deductibleAmount: z.string(),
  coverageLimit: z.string(),
  remainingLimit: z.string(),
  flags: z.array(z.string()),
  rulesVersion: z.string(),
  waitingPeriodSatisfied: z.boolean(),
  withinPolicyPeriod: z.boolean(),
});

export type PremiumBreakdownResult = z.infer<typeof premiumBreakdownSchema>;
export type EligibilityResult = z.infer<typeof eligibilitySchema>;

interface CircuitState {
  failures: number;
  openedAt: number | null;
}

const breaker: CircuitState = { failures: 0, openedAt: null };
const FAILURE_THRESHOLD = 5;
const OPEN_MS = 15_000;

function assertCircuitClosed(service: string): void {
  if (breaker.openedAt && Date.now() - breaker.openedAt < OPEN_MS) {
    throw new DependencyError(service, { circuit: 'open', retryAfterSeconds: Math.ceil((OPEN_MS - (Date.now() - breaker.openedAt)) / 1000) });
  }
  if (breaker.openedAt) {
    breaker.openedAt = null;
    breaker.failures = 0;
  }
}

function recordFailure(): void {
  breaker.failures += 1;
  if (breaker.failures >= FAILURE_THRESHOLD) {
    breaker.openedAt = Date.now();
    logger.error({ failures: breaker.failures }, 'Premium engine circuit opened');
  }
}

function recordSuccess(): void {
  breaker.failures = 0;
  breaker.openedAt = null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface AnalyticsCallOptions<T> {
  path: string;
  body: unknown;
  schema: z.ZodType<T>;
  requestId?: string;
  method?: 'GET' | 'POST';
  emptyBody?: boolean;
}

/**
 * Calls the stateless Python calculation/analytics service with a hard
 * timeout, bounded exponential-backoff retries, response schema validation,
 * and a circuit breaker. It never mutates domain data.
 */
async function callAnalytics<T>(options: AnalyticsCallOptions<T>): Promise<T> {
  assertCircuitClosed('premium engine');
  const url = new URL(options.path.replace(/^\//, ''), `${config.premiumEngineUrl.replace(/\/$/, '')}/`);
  const attempts = config.analyticsRetries + 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.analyticsTimeoutMs);
    try {
      const response = await fetch(url, {
        method: options.method ?? 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-token': config.internalServiceToken,
          ...(options.requestId ? { 'x-request-id': options.requestId } : {}),
        },
        body: options.emptyBody ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });

      if (response.status === 422) {
        const payload = (await response.json().catch(() => null)) as { detail?: unknown } | null;
        throw new ValidationError('The calculation service rejected the input', payload?.detail as never);
      }
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`Analytics service responded ${response.status}: ${text.slice(0, 200)}`);
      }

      const json = await response.json();
      const parsed = options.schema.safeParse(json);
      if (!parsed.success) {
        throw new Error(`Analytics response failed validation: ${JSON.stringify(zodDetails(parsed.error))}`);
      }
      recordSuccess();
      return parsed.data;
    } catch (error) {
      lastError = error;
      if (error instanceof ValidationError) {
        recordSuccess();
        throw error;
      }
      if (attempt < attempts) {
        const backoff = 150 * 2 ** (attempt - 1) + Math.floor(Math.random() * 100);
        logger.warn(
          { attempt, attempts, path: options.path, err: error instanceof Error ? error.message : error },
          'Calculation service call failed; retrying',
        );
        await sleep(backoff);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  recordFailure();
  premiumEngineFailures.inc();
  logger.error(
    { path: options.path, err: lastError instanceof Error ? lastError.message : lastError },
    'Calculation service unavailable after retries',
  );
  throw new DependencyError('premium and eligibility engine');
}

export interface PremiumQuoteInput {
  productCode: string;
  ratingVersion: string;
  ratingConfig: Record<string, unknown>;
  age: number;
  region: string;
  channel: 'agent' | 'online';
  termMonths: number;
  priorClaims: number;
  coverages: Array<{
    code: string;
    limitAmount: string;
    deductibleAmount: string;
    premiumFactor: string;
  }>;
}

export async function calculatePremium(input: PremiumQuoteInput, requestId?: string): Promise<PremiumBreakdownResult> {
  return callAnalytics({
    path: '/v1/premium/quote',
    body: input,
    schema: premiumBreakdownSchema,
    requestId,
  });
}

export interface EndorsementDeltaInput {
  ratingConfig: Record<string, unknown>;
  coverageCode: string;
  oldLimit: string;
  newLimit: string;
  oldDeductible: string;
  newDeductible: string;
  daysRemaining: number;
  termDays: number;
}

const endorsementSchema = z.object({
  premiumDelta: z.string(),
  prorationFactor: z.string(),
});

export async function calculateEndorsementDelta(
  input: EndorsementDeltaInput,
  requestId?: string,
): Promise<z.infer<typeof endorsementSchema>> {
  return callAnalytics({
    path: '/v1/premium/endorsement',
    body: input,
    schema: endorsementSchema,
    requestId,
  });
}

export interface EligibilityInput {
  rulesVersion: string;
  policy: { effectiveDate: string; expiryDate: string; status: string };
  incidentDate: string;
  claimType: string;
  claimAmount: string;
  duplicateClaim: boolean;
  coverages: Array<{
    code: string;
    limitAmount: string;
    deductibleAmount: string;
    waitingPeriodDays: number;
    exclusions: string[];
    priorPaidAmount: string;
  }>;
}

export async function checkEligibility(input: EligibilityInput, requestId?: string): Promise<EligibilityResult> {
  return callAnalytics({
    path: '/v1/eligibility/check',
    body: input,
    schema: eligibilitySchema,
    requestId,
  });
}

export function getCircuitState(): { open: boolean; failures: number } {
  return { open: Boolean(breaker.openedAt), failures: breaker.failures };
}
