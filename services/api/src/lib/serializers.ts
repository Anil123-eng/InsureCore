import type {
  Appeal,
  AuditEntry,
  Claim,
  ClaimAssessment,
  ClaimDecisionRecord,
  ClaimCoverage,
  CoverageOption,
  Customer,
  DashboardSummary,
  Endorsement,
  InsuranceDocument,
  InsuredParty,
  NotificationRecord,
  Payment,
  Policy,
  PolicyCoverage,
  PremiumBreakdown,
  Product,
  Quote,
  RatingRule,
  Renewal,
  Settlement,
  TimelineEvent,
  User,
} from '@insurecore/shared';
import type { Role } from '@insurecore/shared';
import { decryptPii, maskNationalId } from './crypto.js';
import { ageOnDate, todayIso } from './dates.js';
import type { AuthContext } from './authContext.js';

/* ------------------------------------------------------------------ */
/* Row shapes (snake_case, as returned by PostgreSQL)                  */
/* ------------------------------------------------------------------ */

export interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  status: 'active' | 'suspended' | 'disabled';
  last_login_at: Date | null;
  created_at: Date;
  customer_id?: string | null;
}

export interface CustomerRow {
  id: string;
  customer_number: string;
  user_id: string | null;
  full_name: string;
  email: string;
  phone_enc: string;
  national_id_enc: string;
  national_id_last4: string;
  date_of_birth: string;
  address_enc: string;
  region: 'metro' | 'regional' | 'remote';
  risk_score: string;
  kyc_status: Customer['kycStatus'];
  agent_id: string | null;
  created_at: Date;
}

export interface CoverageRow {
  id: string;
  product_id: string;
  code: string;
  name: string;
  description: string;
  limit_amount: string;
  deductible_amount: string;
  premium_factor: string;
  mandatory: boolean;
  waiting_period_days: number;
  exclusions: string[];
  active: boolean;
}

export interface ProductRow {
  id: string;
  code: string;
  name: string;
  line_of_business: Product['lineOfBusiness'];
  description: string;
  status: Product['status'];
  required_claim_documents: string[];
  current_rating_version_id: string | null;
  current_rating_version: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface RatingRuleRow {
  id: string;
  version: string;
  name: string;
  status: RatingRule['status'];
  effective_from: string;
  effective_to: string | null;
  config: Record<string, unknown>;
  product_id?: string | null;
  created_by?: string | null;
  approval_note?: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  created_at: Date;
}

export interface QuoteRow {
  id: string;
  quote_number: string;
  customer_id: string;
  customer_name?: string;
  product_id: string;
  product_name?: string;
  product_code?: string;
  status: Quote['status'];
  region: string;
  billing_frequency: Quote['billingFrequency'];
  term_months: number;
  risk_details: Record<string, unknown>;
  requested_coverages: Quote['coverages'];
  premium_breakdown: PremiumBreakdown;
  rating_version_id?: string | null;
  rating_version: string;
  valid_until: Date;
  accepted_at: Date | null;
  policy_id: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface PolicyRow {
  id: string;
  policy_number: string;
  customer_id: string;
  customer_name?: string;
  product_id: string;
  product_name?: string;
  product_code?: string;
  status: Policy['status'];
  effective_date: string;
  expiry_date: string;
  premium_amount: string;
  billing_frequency: Policy['billingFrequency'];
  rating_version: string;
  quote_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface PolicyCoverageRow {
  id: string;
  policy_id: string;
  coverage_option_id: string;
  code: string;
  name: string;
  limit_amount: string;
  deductible_amount: string;
  waiting_period_days: number;
  exclusions: string[];
  premium_amount: string;
}

export interface InsuredPartyRow {
  id: string;
  full_name: string;
  date_of_birth: string;
  relationship: string;
  national_id_last4: string | null;
}

export interface EndorsementRow {
  id: string;
  endorsement_number: string;
  policy_id: string;
  type: Endorsement['type'];
  status: Endorsement['status'];
  effective_date: string;
  changes: Record<string, unknown>;
  premium_delta: string;
  reason: string;
  requested_by: string | null;
  reviewed_by: string | null;
  review_notes: string | null;
  created_at: Date;
}

export interface RenewalRow {
  id: string;
  renewal_number: string;
  policy_id: string;
  current_expiry: string;
  new_effective: string;
  new_expiry: string;
  premium_amount: string;
  status: Renewal['status'];
  quote_snapshot?: Record<string, unknown>;
  notes?: string | null;
  accepted_at?: Date | null;
  created_at: Date;
}

export interface ClaimRow {
  id: string;
  claim_number: string;
  policy_id: string;
  policy_number?: string;
  customer_id: string;
  customer_name?: string;
  status: Claim['status'];
  claim_type: Claim['claimType'];
  incident_date: string;
  reported_date: string;
  description: string;
  claim_amount: string;
  reserve_amount: string;
  approved_amount: string;
  deductible_applied: string;
  decision_round: number;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  decision_summary: string | null;
  decided_at: Date | null;
  settled_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface ClaimCoverageRow {
  id: string;
  policy_coverage_id: string;
  code?: string;
  name?: string;
  claimed_amount: string;
  approved_amount: string;
}

export interface DocumentRow {
  id: string;
  claim_id: string | null;
  policy_id: string | null;
  document_type: InsuranceDocument['documentType'];
  file_name: string;
  mime_type: string;
  size_bytes: string | number;
  sha256: string;
  status: InsuranceDocument['status'];
  uploaded_by: string | null;
  created_at: Date;
}

export interface AssessmentRow {
  id: string;
  claim_id: string;
  assessor_id: string | null;
  findings: string;
  coverage_applicable: boolean;
  exclusions_applied: string[];
  recommended_amount: string;
  eligibility: Record<string, unknown>;
  status: 'draft' | 'final';
  created_at: Date;
  finalized_at: Date | null;
}

export interface DecisionRow {
  id: string;
  claim_id: string;
  round: number;
  decision: string;
  approved_amount: string;
  reason: string;
  decided_by: string;
  created_at: Date;
}

export interface AppealRow {
  id: string;
  appeal_number: string;
  claim_id: string;
  reason: string;
  status: Appeal['status'];
  submitted_by: string | null;
  reviewed_by: string | null;
  decision_notes: string | null;
  decided_at: Date | null;
  created_at: Date;
}

export interface SettlementRow {
  id: string;
  settlement_number: string;
  claim_id: string;
  claim_number?: string;
  amount: string;
  status: Settlement['status'];
  approved_by: string;
  executed_by: string | null;
  payment_reference: string | null;
  version?: number;
  created_at: Date;
  updated_at: Date;
}

export interface PaymentRow {
  id: string;
  settlement_id: string;
  provider: string;
  provider_reference: string;
  amount: string;
  status: Payment['status'];
  created_at: Date;
}

export interface AuditRowApi {
  id: string | number;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  request_id: string | null;
  prev_hash: string | null;
  hash: string;
  created_at: Date;
}

export interface TimelineRow {
  id: string | number;
  aggregate_type: string;
  aggregate_id: string;
  from_status: string | null;
  to_status: string | null;
  actor_id: string | null;
  actor_name?: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
}

export interface NotificationRow {
  id: string;
  channel: NotificationRecord['channel'];
  recipient: string;
  template: string;
  status: string;
  error: string | null;
  created_at: Date;
  sent_at: Date | null;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

export function isoRequired(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? `••• ••• ${digits.slice(-4)}` : '•••';
}

/* ------------------------------------------------------------------ */
/* Mappers                                                             */
/* ------------------------------------------------------------------ */

export function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    status: row.status,
    customerId: row.customer_id ?? null,
    lastLoginAt: iso(row.last_login_at),
    createdAt: isoRequired(row.created_at),
  };
}

export function mapCustomer(row: CustomerRow, options: { revealPii?: boolean } = {}): Customer {
  const phone = decryptPii(row.phone_enc);
  return {
    id: row.id,
    customerNumber: row.customer_number,
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    phone: options.revealPii ? phone : maskPhone(phone),
    nationalIdMasked: maskNationalId(row.national_id_last4),
    dateOfBirth: row.date_of_birth,
    age: ageOnDate(row.date_of_birth, todayIso()),
    address: decryptPii(row.address_enc),
    region: row.region,
    riskScore: Number(row.risk_score),
    kycStatus: row.kyc_status,
    agentId: row.agent_id,
    createdAt: isoRequired(row.created_at),
  };
}

export function mapProduct(row: ProductRow, coverages?: CoverageRow[]): Product {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    lineOfBusiness: row.line_of_business,
    description: row.description,
    status: row.status,
    requiredClaimDocuments: row.required_claim_documents as Product['requiredClaimDocuments'],
    currentRatingVersionId: row.current_rating_version_id,
    currentRatingVersion: row.current_rating_version,
    ...(coverages ? { coverages: coverages.map(mapCoverage) } : {}),
    createdAt: isoRequired(row.created_at),
    updatedAt: isoRequired(row.updated_at),
  };
}

export function mapCoverage(row: CoverageRow): CoverageOption {
  return {
    id: row.id,
    productId: row.product_id,
    code: row.code,
    name: row.name,
    description: row.description,
    limitAmount: row.limit_amount,
    deductibleAmount: row.deductible_amount,
    premiumFactor: Number(row.premium_factor),
    mandatory: row.mandatory,
    waitingPeriodDays: row.waiting_period_days,
    exclusions: row.exclusions,
    active: row.active,
  };
}

export function mapRatingRule(row: RatingRuleRow): RatingRule {
  return {
    id: row.id,
    version: row.version,
    name: row.name,
    status: row.status,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    config: row.config,
    approvedBy: row.approved_by,
    approvedAt: iso(row.approved_at),
    createdAt: isoRequired(row.created_at),
  };
}

export function mapQuote(row: QuoteRow): Quote {
  return {
    id: row.id,
    quoteNumber: row.quote_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    productId: row.product_id,
    productName: row.product_name,
    productCode: row.product_code,
    status: row.status,
    region: row.region,
    billingFrequency: row.billing_frequency,
    termMonths: row.term_months,
    riskDetails: row.risk_details,
    coverages: row.requested_coverages ?? [],
    premium: row.premium_breakdown,
    ratingVersion: row.rating_version,
    validUntil: isoRequired(row.valid_until),
    acceptedAt: iso(row.accepted_at),
    policyId: row.policy_id,
    createdBy: row.created_by ?? '',
    createdAt: isoRequired(row.created_at),
    updatedAt: isoRequired(row.updated_at),
  };
}

export function mapPolicyCoverage(row: PolicyCoverageRow): PolicyCoverage {
  return {
    id: row.id,
    coverageOptionId: row.coverage_option_id,
    code: row.code,
    name: row.name,
    limitAmount: row.limit_amount,
    deductibleAmount: row.deductible_amount,
    waitingPeriodDays: row.waiting_period_days,
    exclusions: row.exclusions,
    premiumAmount: row.premium_amount,
  };
}

export function mapInsuredParty(row: InsuredPartyRow): InsuredParty {
  return {
    id: row.id,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    relationship: row.relationship,
    nationalIdMasked: row.national_id_last4 ? maskNationalId(row.national_id_last4) : undefined,
  };
}

export function mapPolicy(
  row: PolicyRow,
  coverages: PolicyCoverageRow[],
  insuredParties: InsuredPartyRow[] = [],
): Policy {
  return {
    id: row.id,
    policyNumber: row.policy_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    productId: row.product_id,
    productName: row.product_name,
    productCode: row.product_code,
    status: row.status,
    effectiveDate: row.effective_date,
    expiryDate: row.expiry_date,
    premiumAmount: row.premium_amount,
    billingFrequency: row.billing_frequency,
    ratingVersion: row.rating_version,
    quoteId: row.quote_id,
    coverages: coverages.map(mapPolicyCoverage),
    insuredParties: insuredParties.map(mapInsuredParty),
    createdAt: isoRequired(row.created_at),
    updatedAt: isoRequired(row.updated_at),
  };
}

export function mapEndorsement(row: EndorsementRow): Endorsement {
  return {
    id: row.id,
    endorsementNumber: row.endorsement_number,
    policyId: row.policy_id,
    type: row.type,
    status: row.status,
    effectiveDate: row.effective_date,
    changes: row.changes,
    premiumDelta: row.premium_delta,
    reason: row.reason,
    requestedBy: row.requested_by ?? '',
    reviewedBy: row.reviewed_by,
    reviewNotes: row.review_notes,
    createdAt: isoRequired(row.created_at),
  };
}

export function mapRenewal(row: RenewalRow): Renewal {
  return {
    id: row.id,
    renewalNumber: row.renewal_number,
    policyId: row.policy_id,
    currentExpiry: row.current_expiry,
    newEffective: row.new_effective,
    newExpiry: row.new_expiry,
    premiumAmount: row.premium_amount,
    status: row.status,
    createdAt: isoRequired(row.created_at),
  };
}

export function mapClaimCoverage(row: ClaimCoverageRow): ClaimCoverage {
  return {
    id: row.id,
    policyCoverageId: row.policy_coverage_id,
    code: row.code,
    name: row.name,
    claimedAmount: row.claimed_amount,
    approvedAmount: row.approved_amount,
  };
}

export function mapDocument(row: DocumentRow): InsuranceDocument {
  return {
    id: row.id,
    claimId: row.claim_id,
    policyId: row.policy_id,
    documentType: row.document_type,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    status: row.status,
    uploadedBy: row.uploaded_by ?? '',
    createdAt: isoRequired(row.created_at),
  };
}

export function mapAssessment(row: AssessmentRow): ClaimAssessment {
  return {
    id: row.id,
    claimId: row.claim_id,
    assessorId: row.assessor_id ?? '',
    findings: row.findings,
    coverageApplicable: row.coverage_applicable,
    exclusionsApplied: row.exclusions_applied,
    recommendedAmount: row.recommended_amount,
    eligibility: row.eligibility,
    status: row.status,
    createdAt: isoRequired(row.created_at),
    finalizedAt: iso(row.finalized_at),
  };
}

export function mapDecision(row: DecisionRow): ClaimDecisionRecord {
  return {
    id: row.id,
    claimId: row.claim_id,
    round: row.round,
    decision: row.decision,
    approvedAmount: row.approved_amount,
    reason: row.reason,
    decidedBy: row.decided_by,
    createdAt: isoRequired(row.created_at),
  };
}

export function mapAppeal(row: AppealRow): Appeal {
  return {
    id: row.id,
    appealNumber: row.appeal_number,
    claimId: row.claim_id,
    reason: row.reason,
    status: row.status,
    submittedBy: row.submitted_by ?? '',
    reviewedBy: row.reviewed_by,
    decisionNotes: row.decision_notes,
    decidedAt: iso(row.decided_at),
    createdAt: isoRequired(row.created_at),
  };
}

export function mapSettlement(row: SettlementRow): Settlement {
  return {
    id: row.id,
    settlementNumber: row.settlement_number,
    claimId: row.claim_id,
    claimNumber: row.claim_number,
    amount: row.amount,
    status: row.status,
    approvedBy: row.approved_by,
    executedBy: row.executed_by,
    paymentReference: row.payment_reference,
    createdAt: isoRequired(row.created_at),
    updatedAt: isoRequired(row.updated_at),
  };
}

export function mapPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    settlementId: row.settlement_id,
    provider: row.provider,
    providerReference: row.provider_reference,
    amount: row.amount,
    status: row.status,
    createdAt: isoRequired(row.created_at),
  };
}

export function mapClaim(row: ClaimRow, relations: {
  coverages?: ClaimCoverageRow[];
  documents?: DocumentRow[];
  assessments?: AssessmentRow[];
  decisions?: DecisionRow[];
  appeals?: AppealRow[];
  settlement?: SettlementRow | null;
} = {}): Claim {
  return {
    id: row.id,
    claimNumber: row.claim_number,
    policyId: row.policy_id,
    policyNumber: row.policy_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    status: row.status,
    claimType: row.claim_type,
    incidentDate: row.incident_date,
    reportedDate: row.reported_date,
    description: row.description,
    claimAmount: row.claim_amount,
    reserveAmount: row.reserve_amount,
    approvedAmount: row.approved_amount,
    deductibleApplied: row.deductible_applied,
    decisionRound: row.decision_round,
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name,
    decisionSummary: row.decision_summary,
    decidedAt: iso(row.decided_at),
    settledAt: iso(row.settled_at),
    coverages: (relations.coverages ?? []).map(mapClaimCoverage),
    documents: (relations.documents ?? []).map(mapDocument),
    assessments: (relations.assessments ?? []).map(mapAssessment),
    decisions: (relations.decisions ?? []).map(mapDecision),
    appeals: (relations.appeals ?? []).map(mapAppeal),
    settlement: relations.settlement ? mapSettlement(relations.settlement) : null,
    createdAt: isoRequired(row.created_at),
    updatedAt: isoRequired(row.updated_at),
  };
}

export function mapAudit(row: AuditRowApi): AuditEntry {
  return {
    id: Number(row.id),
    actorId: row.actor_id,
    actorRole: row.actor_role,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    before: row.before,
    after: row.after,
    ip: row.ip,
    requestId: row.request_id,
    prevHash: row.prev_hash,
    hash: row.hash,
    createdAt: isoRequired(row.created_at),
  };
}

export function mapTimeline(row: TimelineRow): TimelineEvent {
  return {
    id: String(row.id),
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    actorId: row.actor_id,
    actorName: row.actor_name ?? null,
    reason: row.reason,
    metadata: row.metadata,
    createdAt: isoRequired(row.created_at),
  };
}

export function mapNotification(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    channel: row.channel,
    recipient: row.recipient,
    template: row.template,
    status: row.status,
    error: row.error,
    createdAt: isoRequired(row.created_at),
    sentAt: iso(row.sent_at),
  };
}

export function revealPiiFor(auth: AuthContext, customer: CustomerRow): boolean {
  if (auth.role === 'admin') return true;
  return customer.user_id === auth.userId;
}

export function emptyDashboard(role: Role): DashboardSummary {
  return {
    role,
    cards: [],
    recentClaims: [],
    recentPolicies: [],
    recentQuotes: [],
    tasks: [],
    premium: { written: '0.00', collected: '0.00', outstanding: '0.00' },
    availableProducts: [],
  };
}
