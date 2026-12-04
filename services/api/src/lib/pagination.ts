import type { Request } from 'express';
import { paginationSchema } from '@insurecore/shared';
import { parseQuery } from './validation.js';

export interface Pagination {
  page: number;
  pageSize: number;
  offset: number;
  sort?: string;
  q?: string;
}

export function getPagination(req: Request): Pagination {
  const parsed = parseQuery(req, paginationSchema);
  return {
    page: parsed.page,
    pageSize: parsed.pageSize,
    offset: (parsed.page - 1) * parsed.pageSize,
    sort: parsed.sort,
    q: parsed.q,
  };
}

const SORTABLE: Record<string, string> = {
  created_at: 'created_at',
  updated_at: 'updated_at',
  status: 'status',
  claim_amount: 'claim_amount',
  premium_amount: 'premium_amount',
  total_premium: 'total_premium',
  effective_date: 'effective_date',
  expiry_date: 'expiry_date',
  incident_date: 'incident_date',
};

/** Whitelisted ORDER BY builder — never interpolate raw user input. */
export function orderBy(sort: string | undefined, fallback = 'created_at DESC'): string {
  if (!sort) return fallback;
  const desc = sort.startsWith('-');
  const column = SORTABLE[sort.replace(/^-/, '')];
  if (!column) return fallback;
  return `${column} ${desc ? 'DESC' : 'ASC'}`;
}

export function searchPattern(q: string | undefined): string | null {
  if (!q) return null;
  return `%${q.replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
}
