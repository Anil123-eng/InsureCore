import type { Claim } from './types';

export interface ClaimDetail extends Claim {
  evidence: {
    required: string[];
    present: string[];
    missing: string[];
    complete: boolean;
  };
}
