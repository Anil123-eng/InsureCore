import type { Endorsement, InsuranceDocument, Policy, Renewal } from './types';

export interface PolicyDetail extends Policy {
  endorsements: Endorsement[];
  renewals: Renewal[];
  documents: InsuranceDocument[];
}
