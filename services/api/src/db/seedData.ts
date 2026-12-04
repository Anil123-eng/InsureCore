import { query, queryOne, withTransaction } from './pool.js';
import { hashPassword } from '../lib/password.js';
import { encryptPii } from '../lib/crypto.js';
import { nextBusinessNumber } from '../lib/ids.js';
import { addDays, toIsoDate } from '../lib/dates.js';

export const DEFAULT_SEED_PASSWORD = 'InsureCore!2026';

export const RATING_CONFIG = {
  baseRate: '180.00',
  limitUnit: '100000.00',
  ageBands: [
    { min: 18, max: 25, factor: 1.35 },
    { min: 26, max: 45, factor: 1 },
    { min: 46, max: 65, factor: 1.2 },
    { min: 66, max: 120, factor: 1.6 },
  ],
  regionFactors: { metro: 1.15, regional: 1, remote: 0.9 },
  channelFactors: { agent: 1.05, online: 0.95 },
  termFactors: { '6': 0.55, '12': 1 },
  claimHistoryFactors: [
    { maxClaims: 0, factor: 1 },
    { maxClaims: 2, factor: 1.15 },
    { maxClaims: 50, factor: 1.4 },
  ],
  taxRate: 0.12,
  policyFee: '25.00',
  discountRate: 0.05,
  endorsementLimitRate: 0.35,
  endorsementDeductibleRate: 0.15,
};

interface SeedProduct {
  code: string;
  name: string;
  line: string;
  description: string;
  requiredDocs: string[];
  coverages: Array<{
    code: string;
    name: string;
    description: string;
    limit: string;
    deductible: string;
    factor: string;
    mandatory: boolean;
    waitingDays?: number;
    exclusions?: string[];
  }>;
}

const PRODUCTS: SeedProduct[] = [
  {
    code: 'MOTOR-STD',
    name: 'Motor Comprehensive',
    line: 'motor',
    description: 'Comprehensive private motor cover with accident and theft protection.',
    requiredDocs: ['proof_of_loss', 'identity', 'police_report', 'photo'],
    coverages: [
      { code: 'accident', name: 'Accident damage', description: 'Collision and accidental damage.', limit: '50000.00', deductible: '500.00', factor: '1.00', mandatory: true },
      { code: 'theft', name: 'Theft and hijacking', description: 'Loss by theft or hijacking.', limit: '50000.00', deductible: '750.00', factor: '1.20', mandatory: true },
      { code: 'third_party', name: 'Third-party liability', description: 'Damage caused to third parties.', limit: '100000.00', deductible: '0.00', factor: '0.80', mandatory: false },
      { code: 'windscreen', name: 'Windscreen', description: 'Glass and windscreen repair.', limit: '2000.00', deductible: '100.00', factor: '0.25', mandatory: false },
    ],
  },
  {
    code: 'HOME-STD',
    name: 'Home Contents & Buildings',
    line: 'home',
    description: 'Buildings and contents protection against fire, flood and theft.',
    requiredDocs: ['proof_of_loss', 'identity', 'photo'],
    coverages: [
      { code: 'fire', name: 'Fire and lightning', description: 'Fire, smoke and lightning damage.', limit: '250000.00', deductible: '1000.00', factor: '1.00', mandatory: true },
      { code: 'water_damage', name: 'Water damage', description: 'Burst pipes and escape of water.', limit: '50000.00', deductible: '750.00', factor: '1.10', mandatory: false },
      { code: 'theft', name: 'Burglary and theft', description: 'Forcible entry and theft of contents.', limit: '40000.00', deductible: '500.00', factor: '1.15', mandatory: false },
      { code: 'flood', name: 'Flood', description: 'Storm and flood damage.', limit: '100000.00', deductible: '2000.00', factor: '1.30', mandatory: false },
    ],
  },
  {
    code: 'TRAVEL-STD',
    name: 'Travel Protection',
    line: 'travel',
    description: 'Single-trip travel cover including medical, delay and baggage.',
    requiredDocs: ['proof_of_loss', 'identity', 'invoice'],
    coverages: [
      { code: 'medical', name: 'Emergency medical', description: 'Overseas emergency medical treatment.', limit: '150000.00', deductible: '250.00', factor: '1.00', mandatory: true },
      { code: 'travel_delay', name: 'Travel delay', description: 'Delay, cancellation and missed connection.', limit: '3000.00', deductible: '50.00', factor: '0.40', mandatory: false },
      { code: 'baggage_loss', name: 'Baggage loss', description: 'Lost, damaged or delayed baggage.', limit: '5000.00', deductible: '100.00', factor: '0.45', mandatory: false },
    ],
  },
];

export interface SeedResult {
  adminId: string;
  agentId: string;
  underwriterId: string;
  claimsOfficerId: string;
  financeOfficerId: string;
  customerUserId: string;
  customerId: string;
  policyId: string;
  password: string;
}

async function upsertUser(email: string, fullName: string, role: string, password: string): Promise<string> {
  const passwordHash = await hashPassword(password);
  await query(
    `INSERT INTO users (email, password_hash, full_name, role, status)
     VALUES ($1,$2,$3,$4,'active')
     ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role`,
    [email, passwordHash, fullName, role],
  );
  const row = await queryOne<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  return row!.id;
}

async function seedCustomer(userId: string, agentId: string): Promise<string> {
  const existing = await queryOne<{ id: string }>('SELECT id FROM customers WHERE user_id = $1', [userId]);
  if (existing) return existing.id;
  return withTransaction(async (client) => {
    const customerNumber = await nextBusinessNumber(client, 'customer');
    const row = await client.query<{ id: string }>(
      `INSERT INTO customers
         (user_id, customer_number, full_name, email, phone_enc, national_id_enc, national_id_last4,
          date_of_birth, address_enc, region, risk_score, kyc_status, agent_id, created_by)
       VALUES ($1,$2,'Thandi Mokoena','thandi@example.com',$3,$4,'4821','1990-04-18',$5,'metro',32,'verified',$6,$6)
       RETURNING id`,
      [
        userId,
        customerNumber,
        encryptPii('+15550100200'),
        encryptPii('900418482108'),
        encryptPii('18 Long Street, Cape Town'),
        agentId,
      ],
    );
    return row.rows[0]!.id;
  });
}

async function seedProducts(adminId: string): Promise<void> {
  for (const product of PRODUCTS) {
    const existing = await queryOne<{ id: string }>('SELECT id FROM products WHERE code = $1', [product.code]);
    let productId = existing?.id;
    if (!productId) {
      const created = await query<{ id: string }>(
        `INSERT INTO products (code, name, line_of_business, description, status, required_claim_documents, created_by)
         VALUES ($1,$2,$3,$4,'active',$5,$6) RETURNING id`,
        [product.code, product.name, product.line, product.description, JSON.stringify(product.requiredDocs), adminId],
      );
      productId = created.rows[0]!.id;
    }
    for (const coverage of product.coverages) {
      await query(
        `INSERT INTO coverage_options
           (product_id, code, name, description, limit_amount, deductible_amount, premium_factor,
            mandatory, waiting_period_days, exclusions)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (product_id, code) DO UPDATE
           SET name = EXCLUDED.name, limit_amount = EXCLUDED.limit_amount,
               deductible_amount = EXCLUDED.deductible_amount, premium_factor = EXCLUDED.premium_factor`,
        [
          productId,
          coverage.code,
          coverage.name,
          coverage.description,
          coverage.limit,
          coverage.deductible,
          coverage.factor,
          coverage.mandatory,
          coverage.waitingDays ?? 0,
          JSON.stringify(coverage.exclusions ?? []),
        ],
      );
    }

    const rule = await queryOne<{ id: string }>(
      'SELECT id FROM rating_rule_versions WHERE product_id = $1 AND version = $2',
      [productId, '2026.1'],
    );
    let ruleId = rule?.id;
    if (!ruleId) {
      const inserted = await query<{ id: string }>(
        `INSERT INTO rating_rule_versions
           (product_id, version, name, status, config, effective_from, approval_note, approved_by, approved_at, created_by)
         VALUES ($1,'2026.1',$2,'approved',$3,'2026-01-01','Seeded baseline rating', $4, now(), $4)
         RETURNING id`,
        [productId, `${product.name} 2026 rating`, JSON.stringify(RATING_CONFIG), adminId],
      );
      ruleId = inserted.rows[0]!.id;
    }
    await query('UPDATE products SET current_rating_version_id = $1, status = $2 WHERE id = $3', [
      ruleId,
      'active',
      productId,
    ]);
  }
}

async function seedSamplePolicy(customerId: string, agentId: string): Promise<string | null> {
  const existing = await queryOne<{ id: string }>('SELECT id FROM policies WHERE customer_id = $1 LIMIT 1', [customerId]);
  if (existing) return existing.id;
  return withTransaction(async (client) => {
    const product = await client.query<{ id: string; rating_version_id: string | null; version: string }>(
      `SELECT p.id, p.current_rating_version_id, r.version
         FROM products p JOIN rating_rule_versions r ON r.id = p.current_rating_version_id
        WHERE p.code = 'MOTOR-STD'`,
    );
    const row = product.rows[0];
    if (!row) return null;
    const number = await nextBusinessNumber(client, 'policy');
    const coverages = await client.query<{ id: string; limit_amount: string; deductible_amount: string }>(
      'SELECT id, limit_amount, deductible_amount FROM coverage_options WHERE product_id = $1 AND code = ANY($2)',
      [row.id, ['accident', 'theft']],
    );
    const policy = await client.query<{ id: string }>(
      `INSERT INTO policies
         (policy_number, customer_id, product_id, status, effective_date, expiry_date, premium_amount,
          billing_frequency, rating_version_id, rating_version, issued_by)
       VALUES ($1,$2,$3,'active',$4,$5,'3240.00','annual',$6,$7,$8) RETURNING id`,
      [number, customerId, row.id, addDays(toIsoDate(new Date()), -30), addDays(toIsoDate(new Date()), 335), row.rating_version_id, row.version, agentId],
    );
    const policyId = policy.rows[0]!.id;
    for (const coverage of coverages.rows) {
      await client.query(
        `INSERT INTO policy_coverages (policy_id, coverage_option_id, limit_amount, deductible_amount, premium_amount)
         VALUES ($1,$2,$3,$4,$5)`,
        [policyId, coverage.id, coverage.limit_amount, coverage.deductible_amount, '1620.00'],
      );
    }
    await client.query(
      `INSERT INTO insured_parties (policy_id, full_name, date_of_birth, relationship, national_id_last4)
       VALUES ($1,'Thandi Mokoena','1990-04-18','self','4821')`,
      [policyId],
    );
    return policyId;
  });
}

/**
 * Idempotent development/test fixture. Callers are responsible for choosing a
 * throwaway database; this function never drops anything itself.
 */
export async function seedDatabase(password = process.env.SEED_PASSWORD ?? DEFAULT_SEED_PASSWORD): Promise<SeedResult> {
  const adminId = await upsertUser('admin@insurecore.test', 'Avery Admin', 'admin', password);
  const agentId = await upsertUser('agent@insurecore.test', 'Grace Agent', 'agent', password);
  const underwriterId = await upsertUser('underwriter@insurecore.test', 'Uma Underwriter', 'underwriter', password);
  const claimsOfficerId = await upsertUser('claims@insurecore.test', 'Chris Claims', 'claims_officer', password);
  const financeOfficerId = await upsertUser('finance@insurecore.test', 'Farah Finance', 'finance_officer', password);
  const customerUserId = await upsertUser('customer@insurecore.test', 'Thandi Mokoena', 'policyholder', password);

  const customerId = await seedCustomer(customerUserId, agentId);
  await seedProducts(adminId);
  const policyId = await seedSamplePolicy(customerId, agentId);
  if (!policyId) throw new Error('Seed policy could not be created');

  return {
    adminId,
    agentId,
    underwriterId,
    claimsOfficerId,
    financeOfficerId,
    customerUserId,
    customerId,
    policyId,
    password,
  };
}
