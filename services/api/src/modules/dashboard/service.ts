import type { DashboardSummary, Product, Role } from '@insurecore/shared';
import { queryOne } from '../../db/pool.js';
import type { AuthContext } from '../../lib/authContext.js';
import { listClaims } from '../claims/service.js';
import { listPolicies } from '../policies/service.js';
import { listQuotes } from '../quotes/service.js';

interface Card {
  key: string;
  label: string;
  value: number;
  hint?: string;
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const row = await queryOne<{ value: number }>(sql, params);
  return row?.value ?? 0;
}

function customerScope(auth: AuthContext, alias = 'c'): { clause: string; params: unknown[] } {
  if (auth.role === 'policyholder') return { clause: `${alias}.user_id = $1`, params: [auth.userId] };
  if (auth.role === 'agent') return { clause: `${alias}.agent_id = $1`, params: [auth.userId] };
  return { clause: '', params: [] };
}

async function cardsFor(auth: AuthContext): Promise<{ cards: Card[]; tasks: DashboardSummary['tasks'] }> {
  const scope = customerScope(auth, 'cu');
  const where = scope.clause ? `WHERE ${scope.clause}` : '';
  const params = scope.params;

  switch (auth.role) {
    case 'policyholder': {
      const [activePolicies, openClaims, openQuotes, pendingSettlements] = await Promise.all([
        count(
          `SELECT count(*)::int AS value FROM policies p JOIN customers cu ON cu.id = p.customer_id
            ${where ? `${where} AND` : 'WHERE'} p.status = 'active'`,
          params,
        ),
        count(
          `SELECT count(*)::int AS value FROM claims c JOIN customers cu ON cu.id = c.customer_id
            ${where ? `${where} AND` : 'WHERE'} c.status IN ('submitted','completeness_check','under_review','info_requested','appealing')`,
          params,
        ),
        count(
          `SELECT count(*)::int AS value FROM quotes q JOIN customers cu ON cu.id = q.customer_id
            ${where ? `${where} AND` : 'WHERE'} q.status IN ('draft','quoted')`,
          params,
        ),
        count(
          `SELECT count(*)::int AS value FROM settlements s
             JOIN claims c ON c.id = s.claim_id JOIN customers cu ON cu.id = c.customer_id
            ${where ? `${where} AND` : 'WHERE'} s.status IN ('pending','processing')`,
          params,
        ),
      ]);
      return {
        cards: [
          { key: 'activePolicies', label: 'Active policies', value: activePolicies },
          { key: 'openClaims', label: 'Open claims', value: openClaims },
          { key: 'openQuotes', label: 'Quotes awaiting action', value: openQuotes },
          { key: 'pendingSettlements', label: 'Settlements in progress', value: pendingSettlements },
        ],
        tasks: [
          ...(openQuotes ? [{ id: 'quotes', title: 'Review your open quotes', detail: `${openQuotes} quote(s) awaiting a decision`, href: '/quotes' }] : []),
          ...(openClaims ? [{ id: 'claims', title: 'Track your claims', detail: `${openClaims} claim(s) in progress`, href: '/claims' }] : []),
        ],
      };
    }
    case 'agent': {
      const [customers, quotes, policies, claims] = await Promise.all([
        count(`SELECT count(*)::int AS value FROM customers cu ${where}`, params),
        count(`SELECT count(*)::int AS value FROM quotes q JOIN customers cu ON cu.id = q.customer_id ${where}`, params),
        count(`SELECT count(*)::int AS value FROM policies p JOIN customers cu ON cu.id = p.customer_id ${where}`, params),
        count(
          `SELECT count(*)::int AS value FROM claims c JOIN customers cu ON cu.id = c.customer_id
            ${where ? `${where} AND` : 'WHERE'} c.status NOT IN ('settled','closed','withdrawn','rejected')`,
          params,
        ),
      ]);
      return {
        cards: [
          { key: 'customers', label: 'Customers', value: customers },
          { key: 'quotes', label: 'Quotes', value: quotes },
          { key: 'policies', label: 'Policies', value: policies },
          { key: 'openClaims', label: 'Open claims', value: claims },
        ],
        tasks: [
          { id: 'new-quote', title: 'Create a quote', detail: 'Start a new quote for a customer', href: '/quotes/new' },
          { id: 'customers', title: 'Manage your book', detail: 'Add or verify customer records', href: '/customers' },
        ],
      };
    }
    case 'underwriter': {
      const [pendingEndorsements, pendingRules, expiring, activeProducts] = await Promise.all([
        count("SELECT count(*)::int AS value FROM endorsements WHERE status IN ('submitted','draft')"),
        count("SELECT count(*)::int AS value FROM rating_rule_versions WHERE status = 'draft'"),
        count("SELECT count(*)::int AS value FROM policies WHERE status = 'active' AND expiry_date <= CURRENT_DATE + INTERVAL '30 days'"),
        count("SELECT count(*)::int AS value FROM products WHERE status = 'active'"),
      ]);
      return {
        cards: [
          { key: 'pendingEndorsements', label: 'Endorsements to review', value: pendingEndorsements },
          { key: 'pendingRules', label: 'Rating rules awaiting approval', value: pendingRules },
          { key: 'expiringPolicies', label: 'Policies expiring in 30 days', value: expiring },
          { key: 'activeProducts', label: 'Active products', value: activeProducts },
        ],
        tasks: [
          ...(pendingEndorsements ? [{ id: 'endorsements', title: 'Approve endorsements', detail: `${pendingEndorsements} awaiting review`, href: '/underwriting/endorsements' }] : []),
          ...(pendingRules ? [{ id: 'rules', title: 'Four-eyes rating approval', detail: `${pendingRules} rule version(s) pending`, href: '/admin/rating-rules' }] : []),
        ],
      };
    }
    case 'claims_officer': {
      const [assignedOpen, unassigned, appeals, approvedToSettle] = await Promise.all([
        count(
          "SELECT count(*)::int AS value FROM claims WHERE assigned_to = $1 AND status NOT IN ('settled','closed','withdrawn','rejected')",
          [auth.userId],
        ),
        count("SELECT count(*)::int AS value FROM claims WHERE assigned_to IS NULL AND status IN ('submitted','completeness_check')"),
        count("SELECT count(*)::int AS value FROM appeals WHERE status IN ('open','under_review')"),
        count("SELECT count(*)::int AS value FROM claims WHERE status IN ('approved','partially_approved')"),
      ]);
      return {
        cards: [
          { key: 'myOpenClaims', label: 'Your open claims', value: assignedOpen },
          { key: 'unassignedClaims', label: 'Unassigned claims', value: unassigned },
          { key: 'openAppeals', label: 'Open appeals', value: appeals },
          { key: 'readyToSettle', label: 'Approved, awaiting settlement', value: approvedToSettle },
        ],
        tasks: [
          { id: 'queue', title: 'Work the claims queue', detail: `${unassigned} unassigned claim(s)`, href: '/claims?unassigned=true' },
          { id: 'appeals', title: 'Review appeals', detail: `${appeals} appeal(s) open`, href: '/claims?status=appealing' },
        ],
      };
    }
    case 'finance_officer': {
      const [pendingSettlements, paidThisMonth, approvedClaims, failedPayments] = await Promise.all([
        count("SELECT count(*)::int AS value FROM settlements WHERE status IN ('pending','processing')"),
        count("SELECT count(*)::int AS value FROM settlements WHERE status = 'paid' AND updated_at >= date_trunc('month', now())"),
        count("SELECT count(*)::int AS value FROM claims WHERE status IN ('approved','partially_approved')"),
        count("SELECT count(*)::int AS value FROM payments WHERE status = 'failed'"),
      ]);
      return {
        cards: [
          { key: 'pendingSettlements', label: 'Settlements to pay', value: pendingSettlements },
          { key: 'paidThisMonth', label: 'Paid this month', value: paidThisMonth },
          { key: 'approvedClaims', label: 'Approved claims', value: approvedClaims },
          { key: 'failedPayments', label: 'Failed payments', value: failedPayments },
        ],
        tasks: [
          { id: 'settlements', title: 'Execute approved settlements', detail: `${pendingSettlements} waiting for payment`, href: '/finance/settlements' },
          { id: 'reconciliation', title: 'Reconcile payments', detail: 'Review failed and reversed payment attempts', href: '/finance/settlements?status=failed' },
        ],
      };
    }
    default: {
      const [users, policies, claims, settlements] = await Promise.all([
        count("SELECT count(*)::int AS value FROM users WHERE status = 'active'"),
        count("SELECT count(*)::int AS value FROM policies WHERE status = 'active'"),
        count("SELECT count(*)::int AS value FROM claims WHERE status NOT IN ('settled','closed','withdrawn')"),
        count("SELECT count(*)::int AS value FROM settlements WHERE status IN ('pending','processing')"),
      ]);
      return {
        cards: [
          { key: 'activeUsers', label: 'Active users', value: users },
          { key: 'activePolicies', label: 'Active policies', value: policies },
          { key: 'openClaims', label: 'Open claims', value: claims },
          { key: 'pendingSettlements', label: 'Pending settlements', value: settlements },
        ],
        tasks: [
          { id: 'users', title: 'Manage users and roles', detail: 'Review access and separation of duties', href: '/admin/users' },
          { id: 'audit', title: 'Verify the audit chain', detail: 'Confirm append-only integrity', href: '/admin/audit' },
        ],
      };
    }
  }
}

export async function getDashboard(auth: AuthContext): Promise<DashboardSummary> {
  const [{ cards, tasks }, claims, policies, quotes, premium, availableProducts] = await Promise.all([
    cardsFor(auth),
    listClaims(auth, { page: 1, pageSize: 5, offset: 0 }),
    listPolicies(auth, { page: 1, pageSize: 5, offset: 0 }),
    listQuotes(auth, { page: 1, pageSize: 5, offset: 0 }),
    queryOne<{ written: string; collected: string; outstanding: string }>(
      `SELECT
         COALESCE(SUM(premium_amount) FILTER (WHERE status IN ('active','expired')), 0)::text AS written,
         COALESCE(SUM(premium_amount) FILTER (WHERE status = 'active'), 0)::text AS collected,
         COALESCE(SUM(premium_amount) FILTER (WHERE status = 'pending'), 0)::text AS outstanding
       FROM policies`,
    ),
    // Fetch available insurance products for policyholders
    auth.role === 'policyholder'
      ? queryOne<{ products: Product[] }>(
          `SELECT COALESCE(json_agg(product_data), '[]'::json) AS products
           FROM (
             SELECT json_build_object(
               'id', p.id,
               'code', p.code,
               'name', p.name,
               'lineOfBusiness', p.line_of_business,
               'description', p.description,
               'status', p.status,
               'coverages', COALESCE((
                 SELECT json_agg(json_build_object(
                   'id', co.id,
                   'code', co.code,
                   'name', co.name,
                   'description', co.description,
                   'limitAmount', co.limit_amount,
                   'deductibleAmount', co.deductible_amount,
                   'premiumFactor', co.premium_factor,
                   'mandatory', co.mandatory,
                   'waitingPeriodDays', co.waiting_period_days
                 ))
                 FROM coverage_options co
                 WHERE co.product_id = p.id AND co.mandatory = true
               ), '[]'::json)
             ) AS product_data
             FROM products p
             WHERE p.status = 'active'
             ORDER BY p.line_of_business, p.name
           ) sub`)
          .then(r => ({ products: r?.products ?? [] }))
      : Promise.resolve({ products: [] as Product[] }),
  ]);

  return {
    role: auth.role as Role,
    cards,
    recentClaims: claims.items,
    recentPolicies: policies.items,
    recentQuotes: quotes.items,
    tasks,
    premium: {
      written: premium?.written ?? '0.00',
      collected: premium?.collected ?? '0.00',
      outstanding: premium?.outstanding ?? '0.00',
    },
    availableProducts: availableProducts.products,
  };
}
