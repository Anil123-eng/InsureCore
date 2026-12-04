import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from '../lib/errors.js';
import { queryOne } from '../db/pool.js';
import type { AuthContext } from '../lib/authContext.js';

export interface CustomerAccessRow {
  id: string;
  user_id: string | null;
  agent_id: string | null;
  full_name: string;
}

export async function getCustomerRow(customerId: string): Promise<CustomerAccessRow | null> {
  return queryOne<CustomerAccessRow>(
    'SELECT id, user_id, agent_id, full_name FROM customers WHERE id = $1',
    [customerId],
  );
}

export function canReadCustomer(auth: AuthContext, customer: CustomerAccessRow): boolean {
  if (auth.role === 'admin' || auth.role === 'underwriter') return true;
  if (auth.role === 'claims_officer' || auth.role === 'finance_officer') return true;
  if (auth.role === 'policyholder') return customer.user_id === auth.userId;
  if (auth.role === 'agent') return customer.agent_id === auth.userId;
  return false;
}

export async function assertCustomerRead(auth: AuthContext, customerId: string): Promise<CustomerAccessRow> {
  const customer = await getCustomerRow(customerId);
  if (!customer) throw new ForbiddenError('You do not have access to this customer');
  if (!canReadCustomer(auth, customer)) {
    throw new ForbiddenError('You do not have access to this customer');
  }
  return customer;
}

export function canWriteCustomer(auth: AuthContext, customer: CustomerAccessRow): boolean {
  if (auth.role === 'admin') return true;
  if (auth.role === 'agent') return customer.agent_id === auth.userId || customer.agent_id === null;
  return false;
}

export async function getSelfCustomerId(auth: AuthContext): Promise<string | null> {
  const row = await queryOne<{ id: string }>('SELECT id FROM customers WHERE user_id = $1', [auth.userId]);
  return row?.id ?? null;
}
