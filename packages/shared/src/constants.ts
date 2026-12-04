/**
 * Domain constants shared by the API, web app and tests.
 * These mirror the PostgreSQL CHECK constraints in
 * services/api/migrations/001_core.sql and 002_policies.sql / 003_claims.sql.
 */

export const ROLES = [
  'policyholder',
  'agent',
  'underwriter',
  'claims_officer',
  'finance_officer',
  'admin',
] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES: readonly Role[] = [
  'agent',
  'underwriter',
  'claims_officer',
  'finance_officer',
  'admin',
];

export const ROLE_LABELS: Record<Role, string> = {
  policyholder: 'Policyholder',
  agent: 'Insurance agent',
  underwriter: 'Underwriter',
  claims_officer: 'Claims officer',
  finance_officer: 'Finance officer',
  admin: 'Administrator',
};

export const USER_STATUSES = ['active', 'suspended', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LINES_OF_BUSINESS = [
  'motor',
  'home',
  'health',
  'travel',
  'life',
  'business',
] as const;
export type LineOfBusiness = (typeof LINES_OF_BUSINESS)[number];

export const PRODUCT_STATUSES = ['draft', 'active', 'retired'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const RATING_RULE_STATUSES = ['draft', 'approved', 'retired'] as const;
export type RatingRuleStatus = (typeof RATING_RULE_STATUSES)[number];

export const QUOTE_STATUSES = [
  'draft',
  'quoted',
  'accepted',
  'declined',
  'expired',
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const POLICY_STATUSES = [
  'pending',
  'active',
  'expired',
  'cancelled',
  'lapsed',
] as const;
export type PolicyStatus = (typeof POLICY_STATUSES)[number];

export const BILLING_FREQUENCIES = ['monthly', 'quarterly', 'annual'] as const;
export type BillingFrequency = (typeof BILLING_FREQUENCIES)[number];

export const ENDORSEMENT_TYPES = [
  'add_coverage',
  'remove_coverage',
  'change_limit',
  'change_deductible',
  'change_address',
  'other',
] as const;
export type EndorsementType = (typeof ENDORSEMENT_TYPES)[number];

export const ENDORSEMENT_STATUSES = [
  'draft',
  'submitted',
  'approved',
  'rejected',
] as const;
export type EndorsementStatus = (typeof ENDORSEMENT_STATUSES)[number];

export const RENEWAL_STATUSES = [
  'pending',
  'quoted',
  'accepted',
  'declined',
  'completed',
] as const;
export type RenewalStatus = (typeof RENEWAL_STATUSES)[number];

export const CLAIM_STATUSES = [
  'submitted',
  'completeness_check',
  'under_review',
  'info_requested',
  'approved',
  'partially_approved',
  'rejected',
  'appealing',
  'settled',
  'closed',
  'withdrawn',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/**
 * Canonical workflow. The API validates transitions against this map and the
 * database independently guards them with optimistic version checks.
 */
export const CLAIM_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
  submitted: ['completeness_check', 'under_review', 'withdrawn'],
  completeness_check: ['under_review', 'info_requested', 'withdrawn'],
  info_requested: ['under_review', 'withdrawn'],
  under_review: ['approved', 'partially_approved', 'rejected', 'info_requested'],
  approved: ['settled', 'closed', 'appealing'],
  partially_approved: ['settled', 'closed', 'appealing'],
  rejected: ['appealing', 'closed'],
  appealing: ['under_review', 'closed'],
  settled: ['closed'],
  closed: [],
  withdrawn: [],
};

export const TERMINAL_CLAIM_STATUSES: readonly ClaimStatus[] = [
  'settled',
  'closed',
  'withdrawn',
];

export const CLAIM_TYPES = [
  'accident',
  'theft',
  'fire',
  'flood',
  'medical',
  'travel_delay',
  'baggage_loss',
  'water_damage',
  'other',
] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const CLAIM_DECISIONS = [
  'approve',
  'partial_approve',
  'reject',
  'request_info',
] as const;
export type ClaimDecision = (typeof CLAIM_DECISIONS)[number];

export const APPEAL_STATUSES = [
  'open',
  'under_review',
  'upheld',
  'overturned',
  'rejected',
] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];

export const SETTLEMENT_STATUSES = [
  'pending',
  'processing',
  'paid',
  'failed',
  'reversed',
] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'initiated',
  'success',
  'failed',
  'reversed',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DOCUMENT_STATUSES = [
  'scanning',
  'clean',
  'quarantined',
  'rejected',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const DOCUMENT_TYPES = [
  'proof_of_loss',
  'identity',
  'police_report',
  'medical_report',
  'invoice',
  'photo',
  'policy_document',
  'other',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_LABELS: Record<DocumentType, string> = {
  proof_of_loss: 'Proof of loss',
  identity: 'Identity document',
  police_report: 'Police report',
  medical_report: 'Medical report',
  invoice: 'Invoice / receipt',
  photo: 'Photograph',
  policy_document: 'Policy document',
  other: 'Other',
};

export const REQUIRED_CLAIM_DOCUMENT_TYPES: readonly DocumentType[] = [
  'proof_of_loss',
  'identity',
];

export const KYC_STATUSES = [
  'unverified',
  'pending',
  'verified',
  'failed',
] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];

export const NOTIFICATION_CHANNELS = ['email', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const OUTBOX_STATUSES = [
  'pending',
  'processing',
  'processed',
  'failed',
] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const LINE_OF_BUSINESS_LABELS: Record<LineOfBusiness, string> = {
  motor: 'Motor',
  home: 'Home',
  health: 'Health',
  travel: 'Travel',
  life: 'Life',
  business: 'Business',
};

export const STATUS_TONE: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  draft: 'neutral',
  quoted: 'info',
  accepted: 'success',
  declined: 'danger',
  expired: 'warning',
  pending: 'warning',
  active: 'success',
  cancelled: 'danger',
  lapsed: 'danger',
  submitted: 'info',
  completeness_check: 'warning',
  under_review: 'info',
  info_requested: 'warning',
  approved: 'success',
  partially_approved: 'success',
  rejected: 'danger',
  appealing: 'warning',
  settled: 'success',
  closed: 'neutral',
  withdrawn: 'neutral',
  scanning: 'warning',
  clean: 'success',
  quarantined: 'danger',
  verified: 'success',
  failed: 'danger',
  processing: 'info',
  paid: 'success',
  reversed: 'danger',
  open: 'info',
  upheld: 'neutral',
  overturned: 'success',
  processed: 'success',
  success: 'success',
  initiated: 'info',
  unverified: 'neutral',
};

/** Statuses considered "open" for operational queues. */
export const OPEN_CLAIM_STATUSES: readonly ClaimStatus[] = [
  'submitted',
  'completeness_check',
  'under_review',
  'info_requested',
  'appealing',
  'approved',
  'partially_approved',
];
