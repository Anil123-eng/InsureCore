import type {
  AppealStatus,
  BillingFrequency,
  ClaimStatus,
  ClaimType,
  DocumentStatus,
  DocumentType,
  EndorsementStatus,
  EndorsementType,
  KycStatus,
  LineOfBusiness,
  NotificationChannel,
  PaymentStatus,
  PolicyStatus,
  ProductStatus,
  QuoteStatus,
  RatingRuleStatus,
  RenewalStatus,
  Role,
  SettlementStatus,
  UserStatus,
} from './constants';

export interface ApiMeta {
  requestId: string;
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
}

export interface ApiSuccess<T> {
  data: T;
  meta: ApiMeta;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: UserStatus;
  customerId?: string | null;
  lastLoginAt?: string | null;
  createdAt: string;
}

export interface AuthSession {
  accessToken: string;
  expiresIn: number;
  user: User;
}

export interface Customer {
  id: string;
  customerNumber: string;
  userId?: string | null;
  fullName: string;
  email: string;
  phone: string;
  nationalIdMasked: string;
  dateOfBirth: string;
  age?: number;
  address: string;
  region: 'metro' | 'regional' | 'remote';
  riskScore?: number;
  kycStatus: KycStatus;
  agentId?: string | null;
  createdAt: string;
}

export interface CoverageOption {
  id: string;
  productId: string;
  code: string;
  name: string;
  description: string;
  limitAmount: string;
  deductibleAmount: string;
  premiumFactor: number;
  mandatory: boolean;
  waitingPeriodDays: number;
  exclusions: string[];
  active: boolean;
}

export interface Product {
  id: string;
  code: string;
  name: string;
  lineOfBusiness: LineOfBusiness;
  description: string;
  status: ProductStatus;
  requiredClaimDocuments: DocumentType[];
  currentRatingVersionId?: string | null;
  currentRatingVersion?: string | null;
  coverages?: CoverageOption[];
  createdAt: string;
  updatedAt: string;
}

export interface RatingRule {
  id: string;
  version: string;
  name: string;
  status: RatingRuleStatus;
  effectiveFrom: string;
  effectiveTo?: string | null;
  config: Record<string, unknown>;
  approvedBy?: string | null;
  approvedAt?: string | null;
  createdAt: string;
}

export interface PremiumLine {
  code: string;
  label: string;
  amount: string;
}

export interface PremiumBreakdown {
  ratingVersion: string;
  currency: string;
  lines: PremiumLine[];
  subtotal: string;
  taxes: string;
  fees: string;
  total: string;
  monthlyTotal: string;
  discounts: string;
}

export interface Quote {
  id: string;
  quoteNumber: string;
  customerId: string;
  customerName?: string;
  productId: string;
  productName?: string;
  productCode?: string;
  status: QuoteStatus;
  region: string;
  billingFrequency: BillingFrequency;
  termMonths: number;
  riskDetails: Record<string, unknown>;
  coverages: Array<{
    coverageOptionId: string;
    code?: string;
    name?: string;
    limitAmount: string;
    deductibleAmount: string;
    premiumAmount?: string;
  }>;
  premium: PremiumBreakdown;
  ratingVersion: string;
  validUntil: string;
  acceptedAt?: string | null;
  policyId?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyCoverage {
  id: string;
  coverageOptionId: string;
  code: string;
  name: string;
  limitAmount: string;
  deductibleAmount: string;
  waitingPeriodDays: number;
  exclusions: string[];
  premiumAmount: string;
}

export interface InsuredParty {
  id: string;
  fullName: string;
  dateOfBirth: string;
  relationship: string;
  nationalIdMasked?: string;
}

export interface Policy {
  id: string;
  policyNumber: string;
  customerId: string;
  customerName?: string;
  productId: string;
  productName?: string;
  productCode?: string;
  status: PolicyStatus;
  effectiveDate: string;
  expiryDate: string;
  premiumAmount: string;
  billingFrequency: BillingFrequency;
  ratingVersion: string;
  quoteId?: string | null;
  coverages: PolicyCoverage[];
  insuredParties: InsuredParty[];
  createdAt: string;
  updatedAt: string;
}

export interface Endorsement {
  id: string;
  endorsementNumber: string;
  policyId: string;
  type: EndorsementType;
  status: EndorsementStatus;
  effectiveDate: string;
  changes: Record<string, unknown>;
  premiumDelta: string;
  reason: string;
  requestedBy: string;
  reviewedBy?: string | null;
  reviewNotes?: string | null;
  createdAt: string;
}

export interface Renewal {
  id: string;
  renewalNumber: string;
  policyId: string;
  currentExpiry: string;
  newEffective: string;
  newExpiry: string;
  premiumAmount: string;
  status: RenewalStatus;
  createdAt: string;
}

export interface ClaimCoverage {
  id: string;
  policyCoverageId: string;
  code?: string;
  name?: string;
  claimedAmount: string;
  approvedAmount?: string;
}

export interface InsuranceDocument {
  id: string;
  claimId?: string | null;
  policyId?: string | null;
  documentType: DocumentType;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  uploadedBy: string;
  createdAt: string;
}

export interface ClaimAssessment {
  id: string;
  claimId: string;
  assessorId: string;
  findings: string;
  coverageApplicable: boolean;
  exclusionsApplied: string[];
  recommendedAmount: string;
  eligibility: Record<string, unknown>;
  status: 'draft' | 'final';
  createdAt: string;
  finalizedAt?: string | null;
}

export interface ClaimDecisionRecord {
  id: string;
  claimId: string;
  round: number;
  decision: string;
  approvedAmount: string;
  reason: string;
  decidedBy: string;
  createdAt: string;
}

export interface Appeal {
  id: string;
  appealNumber: string;
  claimId: string;
  reason: string;
  status: AppealStatus;
  submittedBy: string;
  reviewedBy?: string | null;
  decisionNotes?: string | null;
  decidedAt?: string | null;
  createdAt: string;
}

export interface Settlement {
  id: string;
  settlementNumber: string;
  claimId: string;
  claimNumber?: string;
  amount: string;
  status: SettlementStatus;
  approvedBy: string;
  executedBy?: string | null;
  paymentReference?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  settlementId: string;
  provider: string;
  providerReference: string;
  amount: string;
  status: PaymentStatus;
  createdAt: string;
}

export interface Claim {
  id: string;
  claimNumber: string;
  policyId: string;
  policyNumber?: string;
  customerId: string;
  customerName?: string;
  status: ClaimStatus;
  claimType: ClaimType;
  incidentDate: string;
  reportedDate: string;
  description: string;
  claimAmount: string;
  reserveAmount: string;
  approvedAmount: string;
  deductibleApplied: string;
  decisionRound: number;
  assignedTo?: string | null;
  assignedToName?: string | null;
  decisionSummary?: string | null;
  decidedAt?: string | null;
  settledAt?: string | null;
  coverages: ClaimCoverage[];
  documents: InsuranceDocument[];
  assessments: ClaimAssessment[];
  decisions: ClaimDecisionRecord[];
  appeals: Appeal[];
  settlement?: Settlement | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string | null;
  requestId?: string | null;
  prevHash?: string | null;
  hash: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  channel: NotificationChannel;
  recipient: string;
  template: string;
  status: string;
  error?: string | null;
  createdAt: string;
  sentAt?: string | null;
}

export interface VerificationResult {
  customerId: string;
  status: 'verified' | 'failed';
  score: number;
  provider: string;
  providerReference: string;
  customer: Customer;
}
export interface DashboardSummary {
  role: Role;
  cards: Array<{ key: string; label: string; value: number; hint?: string }>;
  recentClaims: Claim[];
  recentPolicies: Policy[];
  recentQuotes: Quote[];
  tasks: Array<{ id: string; title: string; detail: string; href: string; tone?: string }>;
  premium: { written: string; collected: string; outstanding: string };
  availableProducts: Product[];
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'down';
  service: string;
  version: string;
  uptimeSeconds: number;
  checks: Record<string, { status: 'ok' | 'degraded' | 'down'; latencyMs?: number; detail?: string }>;
}

export interface Paginated<T> {
  data: T[];
  meta: ApiMeta & { page: number; pageSize: number; total: number; totalPages: number };
}
