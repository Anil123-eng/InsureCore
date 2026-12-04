import type { PoolClient } from 'pg';
import type { CustomerCreateInput } from '@insurecore/shared';
import { queryMany, queryOne, withTransaction } from '../../db/pool.js';
import { encryptPii, decryptPii } from '../../lib/crypto.js';
import { recordAudit, type AuditContext } from '../../lib/audit.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
} from '../../lib/errors.js';
import { nextBusinessNumber } from '../../lib/ids.js';
import { getPagination, orderBy, searchPattern } from '../../lib/pagination.js';
import {
  mapCustomer,
  revealPiiFor,
  type CustomerRow,
} from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { assertCustomerRead, canWriteCustomer, getSelfCustomerId } from '../../lib/access.js';

interface ListFilters {
  page: number;
  pageSize: number;
  offset: number;
  q?: string;
  sort?: string;
  kycStatus?: string;
}

export async function listCustomers(
  auth: AuthContext,
  filters: ListFilters,
): Promise<{ items: ReturnType<typeof mapCustomer>[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let index = 1;

  if (auth.role === 'agent') {
    conditions.push(`(c.agent_id = $${index} OR c.agent_id IS NULL)`);
    params.push(auth.userId);
    index += 1;
  } else if (auth.role === 'policyholder') {
    conditions.push(`c.user_id = $${index++}`);
    params.push(auth.userId);
  }

  if (filters.q) {
    conditions.push(
      `(c.full_name ILIKE $${index} OR c.email::text ILIKE $${index} OR c.customer_number ILIKE $${index})`,
    );
    params.push(searchPattern(filters.q));
    index += 1;
  }
  if (filters.kycStatus) {
    conditions.push(`c.kyc_status = $${index++}`);
    params.push(filters.kycStatus);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM customers c ${where}`,
    params,
  );
  const rows = await queryMany<CustomerRow>(
    `SELECT c.* FROM customers c ${where}
      ORDER BY ${orderBy(filters.sort, 'c.created_at DESC')}
      LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );

  return {
    items: rows.map((row) => mapCustomer(row, { revealPii: revealPiiFor(auth, row) })),
    total: total?.total ?? 0,
  };
}

export async function getCustomer(auth: AuthContext, customerId: string): Promise<ReturnType<typeof mapCustomer>> {
  const row = await queryOne<CustomerRow>('SELECT * FROM customers WHERE id = $1', [customerId]);
  if (!row) throw new NotFoundError('Customer');
  const access = await assertCustomerRead(auth, customerId);
  return mapCustomer(row, { revealPii: revealPiiFor(auth, access as CustomerRow) });
}

export async function getMyCustomer(auth: AuthContext): Promise<ReturnType<typeof mapCustomer>> {
  const customerId = await getSelfCustomerId(auth);
  if (!customerId) throw new NotFoundError('Customer profile');
  return getCustomer(auth, customerId);
}

export async function createCustomer(
  auth: AuthContext,
  input: CustomerCreateInput,
  context: AuditContext,
): Promise<ReturnType<typeof mapCustomer>> {
  return withTransaction(async (client) => {
    if (input.agentId && auth.role !== 'admin') {
      throw new ForbiddenError('Only an administrator may assign a customer to another agent');
    }
    const agentId = auth.role === 'agent' ? auth.userId : (input.agentId ?? null);
    if (agentId) {
      const agent = await client.query('SELECT 1 FROM users WHERE id = $1 AND role IN ($2, $3)', [
        agentId,
        'agent',
        'admin',
      ]);
      if (!agent.rowCount) throw new ConflictError('The assigned agent does not exist');
    }

    const customerNumber = await nextBusinessNumber(client, 'customer');
    const inserted = await client.query<CustomerRow>(
      `INSERT INTO customers
         (customer_number, full_name, email, phone_enc, national_id_enc, national_id_last4,
          date_of_birth, address_enc, region, agent_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        customerNumber,
        input.fullName,
        input.email,
        encryptPii(input.phone),
        encryptPii(input.nationalId),
        input.nationalId.slice(-4).padStart(4, '0'),
        input.dateOfBirth,
        encryptPii(input.address),
        input.region,
        agentId,
        auth.userId,
      ],
    );
    const row = inserted.rows[0]!;
    await recordAudit(client, context, {
      action: 'customer.created',
      entityType: 'customer',
      entityId: row.id,
      after: { customerNumber, fullName: row.full_name, agentId },
    });
    return mapCustomer(row, { revealPii: true });
  });
}

export async function updateCustomer(
  auth: AuthContext,
  customerId: string,
  input: { fullName?: string; phone?: string; address?: string; region?: 'metro' | 'regional' | 'remote' },
  context: AuditContext,
): Promise<ReturnType<typeof mapCustomer>> {
  return withTransaction(async (client) => {
    const current = await client.query<CustomerRow>('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [customerId]);
    const row = current.rows[0];
    if (!row) throw new NotFoundError('Customer');
    if (!canWriteCustomer(auth, { id: row.id, user_id: row.user_id, agent_id: row.agent_id, full_name: row.full_name })) {
      throw new ForbiddenError('You cannot modify this customer');
    }

    const updated = await client.query<CustomerRow>(
      `UPDATE customers
          SET full_name = COALESCE($2, full_name),
              phone_enc = COALESCE($3, phone_enc),
              address_enc = COALESCE($4, address_enc),
              region = COALESCE($5, region)
        WHERE id = $1
        RETURNING *`,
      [
        customerId,
        input.fullName ?? null,
        input.phone ? encryptPii(input.phone) : null,
        input.address ? encryptPii(input.address) : null,
        input.region ?? null,
      ],
    );
    await recordAudit(client, context, {
      action: 'customer.updated',
      entityType: 'customer',
      entityId: customerId,
      before: { fullName: row.full_name, region: row.region },
      after: { changed: Object.keys(input) },
    });
    return mapCustomer(updated.rows[0]!, { revealPii: true });
  });
}

/** Explicit, audited PII disclosure. Owner and administrators only. */
export async function revealCustomerPii(
  auth: AuthContext,
  customerId: string,
  context: AuditContext,
): Promise<{ customerId: string; nationalId: string; phone: string; address: string }> {
  return withTransaction(async (client) => {
    const result = await client.query<CustomerRow>('SELECT * FROM customers WHERE id = $1', [customerId]);
    const row = result.rows[0];
    if (!row) throw new NotFoundError('Customer');
    if (row.user_id !== auth.userId && auth.role !== 'admin') {
      throw new ForbiddenError('Only the policyholder or an administrator may reveal full identity data');
    }
    await recordAudit(client, context, {
      action: 'pii.revealed',
      entityType: 'customer',
      entityId: customerId,
      after: { fields: ['nationalId', 'phone', 'address'] },
    });
    return {
      customerId,
      nationalId: decryptPii(row.national_id_enc),
      phone: decryptPii(row.phone_enc),
      address: decryptPii(row.address_enc),
    };
  });
}

export async function customerLabel(client: PoolClient, customerId: string): Promise<string> {
  const result = await client.query<{ full_name: string }>('SELECT full_name FROM customers WHERE id = $1', [customerId]);
  return result.rows[0]?.full_name ?? 'Customer';
}

export { getPagination };
