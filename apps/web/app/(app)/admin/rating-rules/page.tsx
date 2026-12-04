'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Product, RatingRule } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDate, humanise } from '@/lib/format';
import { Badge, Empty, ErrorAlert, Field, Loading, PageHeader, Success } from '@/components/ui';

const STARTER_CONFIG = {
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

export default function RatingRulesPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [productId, setProductId] = useState('');
  const [rules, setRules] = useState<RatingRule[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    version: `${new Date().getFullYear()}.1`,
    name: 'Annual rating refresh',
    effectiveFrom: new Date().toISOString().slice(0, 10),
    config: JSON.stringify(STARTER_CONFIG, null, 2),
  });

  useEffect(() => {
    api.get<Product[]>('/products?pageSize=50&includeAll=true').then((result) => {
      setProducts(result.data);
      if (result.data[0]) setProductId(result.data[0].id);
    }).catch(setError);
  }, []);

  const loadRules = useCallback(() => {
    if (!productId) return;
    setRules(null);
    api
      .get<RatingRule[]>(`/rating-rules${queryString({ productId, pageSize: 50 })}`)
      .then((result) => setRules(result.data))
      .catch(setError);
  }, [productId]);

  useEffect(loadRules, [loadRules]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let config: unknown;
      try {
        config = JSON.parse(form.config);
      } catch {
        throw new Error('The rating configuration is not valid JSON.');
      }
      await api.post(`/products/${productId}/rating-rules`, {
        version: form.version,
        name: form.name,
        effectiveFrom: form.effectiveFrom,
        config,
      });
      setNotice('Draft rating version created. A second underwriter or an administrator must approve it.');
      loadRules();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function approve(rule: RatingRule) {
    const note = (notes[rule.id] ?? '').trim();
    if (note.length < 5) {
      setError(new Error('Add an approval note of at least 5 characters.'));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.post(`/rating-rules/${rule.id}/approve`, { approvalNote: note });
      setNotice(`Version ${rule.version} approved and activated for the product.`);
      loadRules();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Rating rules"
        subtitle="Rating configuration is versioned, immutable once approved, and applied by the Python pricing engine."
      />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}

      <div className="card">
        <div className="row">
          <label className="small" htmlFor="productFilter" style={{ fontWeight: 600 }}>Product</label>
          <select id="productFilter" className="select" style={{ maxWidth: 320 }} value={productId} onChange={(e) => setProductId(e.target.value)}>
            {(products ?? []).map((product) => (
              <option key={product.id} value={product.id}>{product.name} ({product.code})</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid cols-2 mt-3">
        <div className="card">
          <h2>Versions</h2>
          {!rules ? (
            <Loading />
          ) : rules.length === 0 ? (
            <Empty title="No rating versions" detail="Create a draft version for this product." />
          ) : (
            <div className="grid">
              {rules.map((rule) => (
                <div key={rule.id} className="card" style={{ boxShadow: 'none' }}>
                  <div className="spread">
                    <div>
                      <strong>{rule.version}</strong>
                      <div className="small muted">{rule.name} · effective {formatDate(rule.effectiveFrom)}</div>
                    </div>
                    <Badge value={rule.status} />
                  </div>
                  {rule.status === 'draft' ? (
                    <div className="row mt-2">
                      <input
                        className="input"
                        style={{ maxWidth: 260 }}
                        placeholder="Four-eyes approval note"
                        value={notes[rule.id] ?? ''}
                        onChange={(e) => setNotes((current) => ({ ...current, [rule.id]: e.target.value }))}
                      />
                      <button className="btn small" disabled={busy} onClick={() => void approve(rule)}>Approve &amp; activate</button>
                    </div>
                  ) : (
                    <p className="small muted mt-1">Approved {rule.approvedAt ? formatDate(rule.approvedAt) : ''} by {rule.approvedBy?.slice(0, 8) ?? '—'}.</p>
                  )}
                  <details className="mt-1">
                    <summary className="small" style={{ cursor: 'pointer' }}>Show configuration</summary>
                    <pre className="small" style={{ background: '#f8fafc', padding: 10, borderRadius: 8, overflowX: 'auto' }}>
                      {JSON.stringify(rule.config, null, 2)}
                    </pre>
                  </details>
                </div>
              ))}
            </div>
          )}
        </div>

        <form className="card" onSubmit={create}>
          <h2>New draft version</h2>
          <div className="form-row">
            <Field label="Version" htmlFor="version" hint="Format: 2026.1">
              <input id="version" className="input" value={form.version} onChange={(e) => setForm((c) => ({ ...c, version: e.target.value }))} required />
            </Field>
            <Field label="Effective from" htmlFor="effectiveFrom">
              <input id="effectiveFrom" className="input" type="date" value={form.effectiveFrom} onChange={(e) => setForm((c) => ({ ...c, effectiveFrom: e.target.value }))} required />
            </Field>
          </div>
          <Field label="Name" htmlFor="ruleName">
            <input id="ruleName" className="input" value={form.name} onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))} required />
          </Field>
          <Field label="Configuration (JSON)" htmlFor="ruleConfig" hint="Validated against the shared rating schema and the Python engine's contract.">
            <textarea id="ruleConfig" className="textarea" style={{ minHeight: 260, fontFamily: 'ui-monospace, monospace', fontSize: '0.8rem' }} value={form.config} onChange={(e) => setForm((c) => ({ ...c, config: e.target.value }))} required />
          </Field>
          <button className="btn" type="submit" disabled={busy || !productId}>{busy ? 'Saving…' : 'Create draft'}</button>
          <p className="small muted mt-2">
            Four-eyes control: the author cannot approve their own draft unless they are an administrator.
          </p>
        </form>
      </div>
    </div>
  );
}
