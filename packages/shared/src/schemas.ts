import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Primitive validators                                                */
/* ------------------------------------------------------------------ */

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const dateSchema = z
  .string()
  .regex(DATE_RE, 'Use the ISO date format YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Invalid calendar date');

export const decimalStringSchema = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Use a decimal amount with at most 2 fractional digits');

/** Accepts number or numeric string, normalises to a 2dp string (no float math downstream). */
export const moneySchema = z
  .union([z.number().finite(), decimalStringSchema])
  .transform((value) => (typeof value === 'number' ? value.toFixed(2) : Number(value).toFixed(2)))
  .refine((value) => Number(value) >= 0, 'Amount cannot be negative')
  .refine((value) => Number(value) <= 1_000_000_000, 'Amount exceeds the allowed maximum');

export const positiveMoneySchema = moneySchema.refine(
  (value) => Number(value) > 0,
  'Amount must be greater than zero',
);

export const uuidSchema = z.uuid('Must be a valid identifier');

export const emailSchema = z.email('Enter a valid email address').max(254).toLowerCase().trim();

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[+()\d\s-]{7,24}$/, 'Enter a valid phone number');

const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(passwordRegex, 'Password must include uppercase, lowercase, number, and special character');

export const personNameSchema = z
  .string()
  .trim()
  .min(2, 'Name is too short')
  .max(120)
  .regex(/^[\p{L}\p{M} .'-]+$/u, 'Use letters, spaces, apostrophes and hyphens only');

export const sortSchema = z
  .string()
  .regex(/^-?[a-z_]{2,40}$/, 'Invalid sort field')
  .optional();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  sort: sortSchema,
});

export const dateRangeSchema = z.object({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

/* ------------------------------------------------------------------ */
/* Auth & users                                                        */
/* ------------------------------------------------------------------ */

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: personNameSchema,
  phone: phoneSchema,
  dateOfBirth: dateSchema,
  nationalId: z
    .string()
    .trim()
    .min(5, 'National ID is too short')
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/, 'Invalid national ID'),
  address: z.string().trim().min(5).max(400),
  region: z.enum(['metro', 'regional', 'remote']).default('regional'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const userCreateSchema = z.object({
  email: emailSchema,
  fullName: personNameSchema,
  role: z.enum(['policyholder', 'agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin']),
  password: passwordSchema,
});

export const userUpdateSchema = z
  .object({
    fullName: personNameSchema.optional(),
    role: z
      .enum(['policyholder', 'agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin'])
      .optional(),
    status: z.enum(['active', 'suspended', 'disabled']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change');

/* ------------------------------------------------------------------ */
/* Customers                                                           */
/* ------------------------------------------------------------------ */

export const customerCreateSchema = z.object({
  fullName: personNameSchema,
  email: emailSchema,
  phone: phoneSchema,
  dateOfBirth: dateSchema,
  nationalId: z
    .string()
    .trim()
    .min(5, 'National ID is too short')
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/, 'Invalid national ID'),
  address: z.string().trim().min(5).max(400),
  region: z.enum(['metro', 'regional', 'remote']).default('regional'),
  agentId: uuidSchema.optional(),
});

export const customerUpdateSchema = z
  .object({
    fullName: personNameSchema.optional(),
    phone: phoneSchema.optional(),
    address: z.string().trim().min(5).max(400).optional(),
    region: z.enum(['metro', 'regional', 'remote']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change');

/* ------------------------------------------------------------------ */
/* Products & rating rules                                             */
/* ------------------------------------------------------------------ */

export const coverageOptionSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_]+$/, 'Use lower snake_case'),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(600).default(''),
  limitAmount: positiveMoneySchema,
  deductibleAmount: moneySchema.default('0.00'),
  premiumFactor: z.coerce.number().positive().max(10).default(1),
  mandatory: z.boolean().default(false),
  waitingPeriodDays: z.coerce.number().int().min(0).max(365).default(0),
  exclusions: z.array(z.string().trim().min(2).max(80)).max(20).default([]),
  active: z.boolean().default(true),
});

export const productCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_]+$/, 'Use lower snake_case'),
  name: z.string().trim().min(2).max(120),
  lineOfBusiness: z.enum(['motor', 'home', 'health', 'travel', 'life', 'business']),
  description: z.string().trim().max(2000).default(''),
  status: z.enum(['draft', 'active', 'retired']).default('draft'),
  requiredClaimDocuments: z.array(z.enum([
    'proof_of_loss',
    'identity',
    'police_report',
    'medical_report',
    'invoice',
    'photo',
    'policy_document',
    'other',
  ])).default(['proof_of_loss', 'identity']),
  coverages: z.array(coverageOptionSchema).min(1, 'Add at least one coverage option'),
});

export const productUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    status: z.enum(['draft', 'active', 'retired']).optional(),
    requiredClaimDocuments: z
      .array(
        z.enum([
          'proof_of_loss',
          'identity',
          'police_report',
          'medical_report',
          'invoice',
          'photo',
          'policy_document',
          'other',
        ]),
      )
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change');

const ageBandSchema = z
  .object({
    min: z.coerce.number().int().min(0).max(120),
    max: z.coerce.number().int().min(0).max(120),
    factor: z.coerce.number().min(0).max(10),
  })
  .refine((band) => band.min <= band.max, 'Age band min must not exceed max');

const claimHistoryBandSchema = z.object({
  maxClaims: z.coerce.number().int().min(0).max(50),
  factor: z.coerce.number().min(0).max(10),
});

/**
 * The rating configuration is a versioned, immutable snapshot consumed by the
 * Python engine. Keys must stay in step with services/analytics/app/premium.py.
 */
export const ratingRuleSchema = z.object({
  version: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^\d{4}\.\d{1,3}(\.\d{1,3})?$/, 'Use a version such as 2026.1'),
  name: z.string().trim().min(3).max(120),
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.optional(),
  config: z.object({
    baseRate: positiveMoneySchema,
    limitUnit: positiveMoneySchema.default('100000.00'),
    ageBands: z.array(ageBandSchema).min(1, 'Define at least one age band'),
    regionFactors: z.object({
      metro: z.coerce.number().min(0).max(10),
      regional: z.coerce.number().min(0).max(10),
      remote: z.coerce.number().min(0).max(10),
    }),
    channelFactors: z.object({
      agent: z.coerce.number().min(0).max(10),
      online: z.coerce.number().min(0).max(10),
    }),
    termFactors: z
      .object({
        '6': z.coerce.number().min(0).max(10),
        '12': z.coerce.number().min(0).max(10),
      })
      .default({ '6': 0.55, '12': 1 }),
    claimHistoryFactors: z
      .array(claimHistoryBandSchema)
      .min(1)
      .default([
        { maxClaims: 0, factor: 1 },
        { maxClaims: 2, factor: 1.15 },
        { maxClaims: 50, factor: 1.4 },
      ]),
    taxRate: z.coerce.number().min(0).max(0.5),
    policyFee: moneySchema,
    discountRate: z.coerce.number().min(0).max(0.5).default(0),
    endorsementLimitRate: z.coerce.number().min(0).max(10).default(0.35),
    endorsementDeductibleRate: z.coerce.number().min(0).max(10).default(0.15),
  }),
});

export const ratingRuleApprovalSchema = z.object({
  approvalNote: z.string().trim().min(5).max(500),
});

/* ------------------------------------------------------------------ */
/* Quotes, policies, endorsements, renewals                            */
/* ------------------------------------------------------------------ */

export const quoteRequestSchema = z.object({
  productId: uuidSchema,
  customerId: uuidSchema.optional(),
  region: z.enum(['metro', 'regional', 'remote']).default('regional'),
  billingFrequency: z.enum(['monthly', 'quarterly', 'annual']).default('annual'),
  termMonths: z.union([z.literal(6), z.literal(12)]).default(12),
  riskDetails: z
    .object({
      priorClaims: z.coerce.number().int().min(0).max(50).default(0),
      occupation: z.string().trim().max(80).optional(),
      propertyValue: moneySchema.optional(),
      notes: z.string().trim().max(1000).optional(),
    })
    .default({ priorClaims: 0 }),
  coverages: z
    .array(
      z.object({
        coverageOptionId: uuidSchema,
        limitAmount: positiveMoneySchema.optional(),
        deductibleAmount: moneySchema.optional(),
      }),
    )
    .min(1, 'Select at least one coverage'),
  validForDays: z.coerce.number().int().min(1).max(90).default(30),
});

export const quoteDeclineSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const policyCancelSchema = z.object({
  reason: z.string().trim().min(10).max(500),
});

export const endorsementCreateSchema = z.object({
  type: z.enum([
    'add_coverage',
    'remove_coverage',
    'change_limit',
    'change_deductible',
    'change_address',
    'other',
  ]),
  effectiveDate: dateSchema,
  coverageOptionId: uuidSchema.optional(),
  limitAmount: moneySchema.optional(),
  deductibleAmount: moneySchema.optional(),
  address: z.string().trim().min(5).max(400).optional(),
  reason: z.string().trim().min(5).max(500),
});

export const endorsementDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  notes: z.string().trim().min(3).max(500),
});

export const renewalCreateSchema = z.object({
  newExpiryDate: dateSchema,
  notes: z.string().trim().max(500).optional(),
});

/* ------------------------------------------------------------------ */
/* Claims                                                              */
/* ------------------------------------------------------------------ */

export const claimCoverageSchema = z.object({
  policyCoverageId: uuidSchema,
  claimedAmount: positiveMoneySchema,
});

export const claimCreateSchema = z.object({
  policyId: uuidSchema,
  claimType: z.enum([
    'accident',
    'theft',
    'fire',
    'flood',
    'medical',
    'travel_delay',
    'baggage_loss',
    'water_damage',
    'other',
  ]),
  incidentDate: dateSchema,
  reportedDate: dateSchema.optional(),
  description: z.string().trim().min(20, 'Describe the incident in at least 20 characters').max(5000),
  claimAmount: positiveMoneySchema,
  coverages: z.array(claimCoverageSchema).min(1, 'Select the affected coverage'),
  documentIds: z.array(uuidSchema).max(30).default([]),
});

export const claimAssignSchema = z.object({
  officerId: uuidSchema,
  note: z.string().trim().max(500).optional(),
});

export const claimAssessmentSchema = z.object({
  findings: z.string().trim().min(10).max(5000),
  coverageApplicable: z.boolean(),
  exclusionsApplied: z.array(z.string().trim().min(2).max(120)).max(20).default([]),
  recommendedAmount: moneySchema.default('0.00'),
  notes: z.string().trim().max(2000).optional(),
});

export const claimDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'partial_approve', 'reject', 'request_info']),
    approvedAmount: moneySchema.optional(),
    reason: z.string().trim().min(10, 'Give a decision reason of at least 10 characters').max(2000),
    assessmentId: uuidSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (
      (value.decision === 'approve' || value.decision === 'partial_approve') &&
      (!value.approvedAmount || Number(value.approvedAmount) <= 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['approvedAmount'],
        message: 'Approved amount is required for an approval',
      });
    }
    if (value.decision === 'reject' && value.approvedAmount && Number(value.approvedAmount) > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['approvedAmount'],
        message: 'A rejected claim cannot have an approved amount',
      });
    }
  });

export const claimWithdrawSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const appealCreateSchema = z.object({
  reason: z.string().trim().min(20, 'Explain the appeal in at least 20 characters').max(2000),
});

export const appealDecisionSchema = z.object({
  outcome: z.enum(['upheld', 'overturned', 'rejected']),
  notes: z.string().trim().min(10).max(2000),
});

export const settlementCreateSchema = z.object({
  amount: positiveMoneySchema,
  notes: z.string().trim().max(1000).optional(),
  overrideReason: z.string().trim().min(10).max(500).optional(),
});

export const settlementExecuteSchema = z.object({
  simulateFailure: z.boolean().default(false),
});

/* ------------------------------------------------------------------ */
/* Integrations & documents                                            */
/* ------------------------------------------------------------------ */

export const identityVerifySchema = z.object({
  customerId: uuidSchema,
  documentNumber: z.string().trim().min(5).max(40).optional(),
});

export const documentUploadMetaSchema = z.object({
  documentType: z.enum([
    'proof_of_loss',
    'identity',
    'police_report',
    'medical_report',
    'invoice',
    'photo',
    'policy_document',
    'other',
  ]),
  claimId: uuidSchema.optional(),
  policyId: uuidSchema.optional(),
});

export const webhookEventSchema = z.object({
  eventId: z.string().trim().min(3).max(120),
  type: z.enum(['payment.succeeded', 'payment.failed', 'payment.reversed']),
  providerReference: z.string().trim().min(3).max(120),
  amount: moneySchema,
  occurredAt: z.string().datetime(),
});

/* ------------------------------------------------------------------ */
/* Inferred request types                                              */
/* ------------------------------------------------------------------ */

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type CustomerCreateInput = z.infer<typeof customerCreateSchema>;
export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type QuoteRequestInput = z.infer<typeof quoteRequestSchema>;
export type ClaimCreateInput = z.infer<typeof claimCreateSchema>;
export type ClaimDecisionInput = z.infer<typeof claimDecisionSchema>;
export type ClaimAssessmentInput = z.infer<typeof claimAssessmentSchema>;
export type SettlementCreateInput = z.infer<typeof settlementCreateSchema>;
export type AppealCreateInput = z.infer<typeof appealCreateSchema>;
export type AppealDecisionInput = z.infer<typeof appealDecisionSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;
