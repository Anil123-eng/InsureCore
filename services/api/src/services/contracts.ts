import { z } from 'zod';

export const internalHeadersSchema = z.object({
  'x-internal-token': z.string(),
});

export const premiumQuoteRequestSchema = z.object({
  productCode: z.string().min(1),
  ratingVersion: z.string().min(1),
  ratingConfig: z.record(z.string(), z.unknown()),
  age: z.number().int().min(0).max(120),
  region: z.enum(['metro', 'regional', 'remote']),
  channel: z.enum(['agent', 'online']),
  termMonths: z.union([z.literal(6), z.literal(12)]),
  priorClaims: z.number().int().min(0).max(50),
  coverages: z
    .array(
      z.object({
        code: z.string().min(1),
        limitAmount: z.string(),
        deductibleAmount: z.string(),
        premiumFactor: z.string(),
      }),
    )
    .min(1),
});

export const eligibilityCheckRequestSchema = z.object({
  rulesVersion: z.string().min(1),
  policy: z.object({
    effectiveDate: z.string(),
    expiryDate: z.string(),
    status: z.string(),
  }),
  incidentDate: z.string(),
  claimType: z.string().min(1),
  claimAmount: z.string(),
  duplicateClaim: z.boolean(),
  coverages: z
    .array(
      z.object({
        code: z.string().min(1),
        limitAmount: z.string(),
        deductibleAmount: z.string(),
        waitingPeriodDays: z.number().int().min(0),
        exclusions: z.array(z.string()),
        priorPaidAmount: z.string(),
      }),
    )
    .min(1),
});
