import type { PoolClient } from 'pg';

const SEQUENCES = {
  customer: { sequence: 'customer_number_seq', prefix: 'CUS' },
  quote: { sequence: 'quote_number_seq', prefix: 'QTE' },
  policy: { sequence: 'policy_number_seq', prefix: 'POL' },
  endorsement: { sequence: 'endorsement_number_seq', prefix: 'END' },
  renewal: { sequence: 'renewal_number_seq', prefix: 'REN' },
  claim: { sequence: 'claim_number_seq', prefix: 'CLM' },
  appeal: { sequence: 'appeal_number_seq', prefix: 'APL' },
  settlement: { sequence: 'settlement_number_seq', prefix: 'STL' },
} as const;

export type BusinessSequence = keyof typeof SEQUENCES;

/**
 * Allocates a human-readable business number from a PostgreSQL sequence.
 * Sequences are non-transactional, so numbers can have gaps — that is
 * intentional and documented; uniqueness and race-safety matter more.
 */
export async function nextBusinessNumber(
  client: PoolClient,
  kind: BusinessSequence,
): Promise<string> {
  const meta = SEQUENCES[kind];
  const result = await client.query<{ value: string }>(`SELECT nextval('${meta.sequence}')::text AS value`);
  const value = result.rows[0]?.value ?? '0';
  const year = new Date().getUTCFullYear();
  return `${meta.prefix}-${year}-${value.padStart(6, '0')}`;
}
