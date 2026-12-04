import type { PoolClient } from 'pg';
import type { ProductCreateInput, RatingRuleStatus } from '@insurecore/shared';
import { query, queryMany, queryOne, withTransaction } from '../../db/pool.js';
import { cacheDeletePrefix, cacheGet, cacheSet } from '../../lib/redis.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import { recordAudit, type AuditContext } from '../../lib/audit.js';
import { getPagination, orderBy, searchPattern } from '../../lib/pagination.js';
import {
  mapCoverage,
  mapProduct,
  mapRatingRule,
  type CoverageRow,
  type ProductRow,
  type RatingRuleRow,
} from '../../lib/serializers.js';
import type { Request } from 'express';

const CACHE_KEY = 'catalog:products:v1';

interface ProductListFilters {
  includeAll: boolean;
  search?: string;
  status?: string;
  lineOfBusiness?: string;
  page: number;
  pageSize: number;
  offset: number;
  sort?: string;
}

export async function listProducts(filters: ProductListFilters): Promise<{ items: ReturnType<typeof mapProduct>[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let index = 1;

  if (!filters.includeAll) {
    conditions.push(`p.status = 'active'`);
  } else if (filters.status) {
    conditions.push(`p.status = $${index++}`);
    params.push(filters.status);
  }
  if (filters.lineOfBusiness) {
    conditions.push(`p.line_of_business = $${index++}`);
    params.push(filters.lineOfBusiness);
  }
  if (filters.search) {
    conditions.push(`(p.name ILIKE $${index} OR p.code ILIKE $${index})`);
    params.push(searchPattern(filters.search));
    index += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM products p ${where}`,
    params,
  );

  const rows = await queryMany<ProductRow>(
    `SELECT p.*, r.version AS current_rating_version
       FROM products p
       LEFT JOIN rating_rule_versions r ON r.id = p.current_rating_version_id
       ${where}
       ORDER BY ${orderBy(filters.sort, 'p.name ASC')}
       LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );

  const coverages = rows.length
    ? await queryMany<CoverageRow>(
        `SELECT * FROM coverage_options WHERE product_id = ANY($1::uuid[]) ORDER BY name`,
        [rows.map((row) => row.id)],
      )
    : [];
  const byProduct = new Map<string, CoverageRow[]>();
  for (const coverage of coverages) {
    const list = byProduct.get(coverage.product_id) ?? [];
    list.push(coverage);
    byProduct.set(coverage.product_id, list);
  }

  return {
    items: rows.map((row) => mapProduct(row, byProduct.get(row.id) ?? [])),
    total: totalRow?.total ?? 0,
  };
}

export async function getProduct(productId: string, includeInactive = false): Promise<ReturnType<typeof mapProduct>> {
  const row = await queryOne<ProductRow>(
    `SELECT p.*, r.version AS current_rating_version
       FROM products p
       LEFT JOIN rating_rule_versions r ON r.id = p.current_rating_version_id
      WHERE p.id = $1`,
    [productId],
  );
  if (!row) throw new NotFoundError('Product');
  if (!includeInactive && row.status !== 'active') throw new NotFoundError('Product');
  const coverages = await queryMany<CoverageRow>(
    'SELECT * FROM coverage_options WHERE product_id = $1 ORDER BY name',
    [productId],
  );
  return mapProduct(row, coverages);
}

export async function createProduct(
  input: ProductCreateInput,
  context: AuditContext,
): Promise<ReturnType<typeof mapProduct>> {
  return withTransaction(async (client) => {
    const duplicate = await client.query('SELECT 1 FROM products WHERE code = $1', [input.code]);
    if (duplicate.rowCount) throw new ConflictError('A product with this code already exists');

    const product = await client.query<ProductRow>(
      `INSERT INTO products (code, name, line_of_business, description, status, required_claim_documents)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *, NULL::text AS current_rating_version`,
      [
        input.code,
        input.name,
        input.lineOfBusiness,
        input.description,
        input.status,
        JSON.stringify(input.requiredClaimDocuments),
      ],
    );
    const created = product.rows[0]!;

    const coverages: CoverageRow[] = [];
    for (const option of input.coverages) {
      const inserted = await client.query<CoverageRow>(
        `INSERT INTO coverage_options
           (product_id, code, name, description, limit_amount, deductible_amount, premium_factor,
            mandatory, waiting_period_days, exclusions, active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          created.id,
          option.code,
          option.name,
          option.description,
          option.limitAmount,
          option.deductibleAmount,
          option.premiumFactor,
          option.mandatory,
          option.waitingPeriodDays,
          JSON.stringify(option.exclusions),
          option.active,
        ],
      );
      coverages.push(inserted.rows[0]!);
    }

    await recordAudit(client, context, {
      action: 'product.created',
      entityType: 'product',
      entityId: created.id,
      after: { code: created.code, name: created.name, coverages: coverages.map((c) => c.code) },
    });
    await cacheDeletePrefix(CACHE_KEY);
    return mapProduct(created, coverages);
  });
}

export async function updateProduct(
  productId: string,
  input: { name?: string; description?: string; status?: string; requiredClaimDocuments?: string[] },
  context: AuditContext,
): Promise<ReturnType<typeof mapProduct>> {
  return withTransaction(async (client) => {
    const current = await lockProduct(client, productId);
    if (input.status === 'active') {
      const rating = current.current_rating_version_id
        ? await client.query<{ status: string; effective_from: string }>(
            'SELECT status, effective_from::text FROM rating_rule_versions WHERE id = $1',
            [current.current_rating_version_id],
          )
        : null;
      const rule = rating?.rows[0];
      if (!rule || rule.status !== 'approved' || rule.effective_from > new Date().toISOString().slice(0, 10)) {
        throw new ConflictError(
          'A product can only be activated with an approved, effective rating-rule version',
        );
      }
    }

    const updated = await client.query<ProductRow>(
      `UPDATE products
          SET name = COALESCE($2, name),
              description = COALESCE($3, description),
              status = COALESCE($4, status),
              required_claim_documents = COALESCE($5, required_claim_documents)
        WHERE id = $1
        RETURNING *, NULL::text AS current_rating_version`,
      [
        productId,
        input.name ?? null,
        input.description ?? null,
        input.status ?? null,
        input.requiredClaimDocuments ? JSON.stringify(input.requiredClaimDocuments) : null,
      ],
    );
    await recordAudit(client, context, {
      action: 'product.updated',
      entityType: 'product',
      entityId: productId,
      before: { name: current.name, status: current.status },
      after: input,
    });
    await cacheDeletePrefix(CACHE_KEY);
    const coverages = await client.query<CoverageRow>('SELECT * FROM coverage_options WHERE product_id = $1 ORDER BY name', [productId]);
    return mapProduct(updated.rows[0]!, coverages.rows);
  });
}

async function lockProduct(client: PoolClient, productId: string): Promise<ProductRow> {
  const result = await client.query<ProductRow>(
    `SELECT p.*, NULL::text AS current_rating_version
       FROM products p WHERE p.id = $1 FOR UPDATE`,
    [productId],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError('Product');
  return row;
}

export interface RatingRuleInput {
  version: string;
  name: string;
  effectiveFrom: string;
  effectiveTo?: string;
  config: Record<string, unknown>;
}

export async function createRatingRule(
  productId: string,
  input: RatingRuleInput,
  context: AuditContext,
  createdBy: string,
): Promise<ReturnType<typeof mapRatingRule>> {
  return withTransaction(async (client) => {
    const product = await client.query('SELECT 1 FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (!product.rowCount) throw new NotFoundError('Product');

    const duplicate = await client.query(
      'SELECT 1 FROM rating_rule_versions WHERE product_id = $1 AND version = $2',
      [productId, input.version],
    );
    if (duplicate.rowCount) throw new ConflictError('This rating version already exists for the product');

    const inserted = await client.query<RatingRuleRow>(
      `INSERT INTO rating_rule_versions
         (product_id, version, name, status, config, effective_from, effective_to, created_by)
       VALUES ($1,$2,$3,'draft',$4,$5,$6,$7)
       RETURNING *`,
      [
        productId,
        input.version,
        input.name,
        JSON.stringify(input.config),
        input.effectiveFrom,
        input.effectiveTo ?? null,
        createdBy,
      ],
    );
    const rule = inserted.rows[0]!;
    await recordAudit(client, context, {
      action: 'rating_rule.created',
      entityType: 'rating_rule',
      entityId: rule.id,
      after: { productId, version: rule.version, effectiveFrom: rule.effective_from },
    });
    await cacheDeletePrefix(CACHE_KEY);
    return mapRatingRule(rule);
  });
}

export async function approveRatingRule(
  ruleId: string,
  approvalNote: string,
  approverId: string,
  approverRole: string,
  context: AuditContext,
): Promise<ReturnType<typeof mapRatingRule>> {
  if (approverRole !== 'underwriter' && approverRole !== 'admin') {
    throw new ForbiddenError('Only an underwriter or administrator may approve rating rules');
  }
  return withTransaction(async (client) => {
    const found = await client.query<RatingRuleRow & { created_by: string | null }>(
      'SELECT * FROM rating_rule_versions WHERE id = $1 FOR UPDATE',
      [ruleId],
    );
    const rule = found.rows[0];
    if (!rule) throw new NotFoundError('Rating rule');
    if (rule.status !== 'draft') throw new ConflictError('Only draft rating rules can be approved');
    if (approverRole !== 'admin' && rule.created_by === approverId) {
      throw new ForbiddenError('Four-eyes control: the author cannot approve their own rating rule');
    }
    if (!rule.product_id) throw new ConflictError('Rating rule is not attached to a product');

    const updated = await client.query<RatingRuleRow>(
      `UPDATE rating_rule_versions
          SET status = 'approved', approved_by = $2, approved_at = now(), approval_note = $3
        WHERE id = $1
        RETURNING *`,
      [ruleId, approverId, approvalNote],
    );
    await client.query(
      'UPDATE products SET current_rating_version_id = $2 WHERE id = $1',
      [rule.product_id, ruleId],
    );

    await recordAudit(client, context, {
      action: 'rating_rule.approved',
      entityType: 'rating_rule',
      entityId: ruleId,
      before: { status: rule.status },
      after: { status: 'approved', approvedBy: approverId, note: approvalNote },
    });
    await cacheDeletePrefix(CACHE_KEY);
    return mapRatingRule(updated.rows[0]!);
  });
}

export async function listRatingRules(filters: {
  productId?: string;
  status?: RatingRuleStatus;
  page: number;
  pageSize: number;
  offset: number;
}): Promise<{ items: ReturnType<typeof mapRatingRule>[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let index = 1;
  if (filters.productId) {
    conditions.push(`product_id = $${index++}`);
    params.push(filters.productId);
  }
  if (filters.status) {
    conditions.push(`status = $${index++}`);
    params.push(filters.status);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = await queryOne<{ total: number }>(`SELECT count(*)::int AS total FROM rating_rule_versions ${where}`, params);
  const rows = await queryMany<RatingRuleRow>(
    `SELECT * FROM rating_rule_versions ${where}
      ORDER BY created_at DESC LIMIT $${index++} OFFSET $${index++}`,
    [...params, filters.pageSize, filters.offset],
  );
  return { items: rows.map(mapRatingRule), total: total?.total ?? 0 };
}

export async function getRatingRuleForProduct(
  productId: string,
  referenceDate: string,
): Promise<RatingRuleRow> {
  const rule = await queryOne<RatingRuleRow>(
    `SELECT * FROM rating_rule_versions
      WHERE product_id = $1
        AND status = 'approved'
        AND effective_from <= $2::date
        AND (effective_to IS NULL OR effective_to >= $2::date)
      ORDER BY effective_from DESC
      LIMIT 1`,
    [productId, referenceDate],
  );
  if (!rule) {
    throw new ConflictError('No approved rating rule is effective for this product today');
  }
  return rule;
}

export function paginationFromRequest(req: Request) {
  return getPagination(req);
}

export async function getProductForQuote(productId: string): Promise<{ product: ProductRow; coverages: CoverageRow[] }> {
  const product = await queryOne<ProductRow>(
    `SELECT p.*, r.version AS current_rating_version
       FROM products p
       LEFT JOIN rating_rule_versions r ON r.id = p.current_rating_version_id
      WHERE p.id = $1`,
    [productId],
  );
  if (!product) throw new NotFoundError('Product');
  if (product.status !== 'active') throw new ConflictError('This product is not open for new quotes');
  const coverages = await queryMany<CoverageRow>(
    'SELECT * FROM coverage_options WHERE product_id = $1',
    [productId],
  );
  return { product, coverages };
}

export async function productCatalogForCache(): Promise<unknown> {
  return cacheGet(CACHE_KEY);
}

export async function warmProductCatalog(): Promise<void> {
  await cacheSet(CACHE_KEY, { warmedAt: new Date().toISOString() }, 60);
}

export function assertCoverageSelection(
  selected: Array<{ coverageOptionId: string; limitAmount?: string; deductibleAmount?: string }>,
  available: CoverageRow[],
): void {
  const byId = new Map(available.map((coverage) => [coverage.id, coverage]));
  const seen = new Set<string>();
  for (const selection of selected) {
    if (seen.has(selection.coverageOptionId)) {
      throw new ValidationError('Each coverage can only be selected once');
    }
    seen.add(selection.coverageOptionId);
    const coverage = byId.get(selection.coverageOptionId);
    if (!coverage || !coverage.active) {
      throw new ValidationError('The selected coverage is not available for this product');
    }
    if (selection.limitAmount && Number(selection.limitAmount) > Number(coverage.limit_amount)) {
      throw new ValidationError(`Limit for ${coverage.name} cannot exceed ${coverage.limit_amount}`);
    }
    if (
      selection.deductibleAmount !== undefined &&
      Number(selection.deductibleAmount) < Number(coverage.deductible_amount)
    ) {
      throw new ValidationError(`Deductible for ${coverage.name} cannot be below ${coverage.deductible_amount}`);
    }
  }
  for (const coverage of available) {
    if (coverage.mandatory && !seen.has(coverage.id)) {
      throw new ValidationError(`The mandatory coverage ${coverage.name} must be selected`);
    }
  }
}
