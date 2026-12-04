'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type { Product, Customer } from '@insurecore/shared';
import { api, errorMessage } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { ErrorAlert, Loading, PageHeader } from '@/components/ui';

function getLineOfBusinessLabel(line: string): string {
  const labels: Record<string, string> = {
    motor: 'Vehicle',
    home: 'Home',
    health: 'Health',
    life: 'Life',
    travel: 'Travel',
  };
  return labels[line] ?? line;
}

function getLineOfBusinessIcon(line: string): string {
  const icons: Record<string, string> = {
    motor: '🚗',
    home: '🏠',
    health: '🏥',
    life: '👨‍👩‍👧‍👦',
    travel: '✈️',
  };
  return icons[line] ?? '📋';
}

function getEligibility(line: string): string[] {
  const eligibility: Record<string, string[]> = {
    motor: ['Valid driving license', 'Vehicle registration certificate', 'Age 18-80 years'],
    home: ['Property ownership/tenancy proof', 'Address proof', 'Property valuation (for structure)'],
    health: ['Age 18-65 years (varies by plan)', 'Medical checkup may be required for 45+', 'Pre-existing conditions disclosed'],
    life: ['Age 18-65 years', 'Medical examination may be required', 'Income proof for higher sums'],
    travel: ['Valid passport for international trips', 'Trip itinerary and booking confirmation', 'Age limits may apply'],
  };
  return eligibility[line] ?? ['Contact us for eligibility details'];
}

function getBenefits(line: string): string[] {
  const benefits: Record<string, string[]> = {
    motor: ['Cashless garage network', '24×7 roadside assistance', 'No claim bonus up to 50%', 'Zero depreciation add-on available'],
    home: ['Fire & natural calamities cover', 'Burglary & theft protection', 'Alternative accommodation', 'Electronic equipment cover'],
    health: ['Pre/post hospitalization', 'Daycare procedures covered', 'Maternity benefits (after waiting period)', 'Wellness rewards & health checkups'],
    life: ['Guaranteed death benefit', 'Tax benefits under Section 80C', 'Loan against policy', 'Maturity benefits (endowment)'],
    travel: ['Emergency medical worldwide', 'Trip cancellation/interruption', 'Baggage loss/delay cover', '24×7 travel assistance'],
  };
  return benefits[line] ?? ['Comprehensive coverage options'];
}

export default function ProductDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { user, hasRole } = useAuth();
  const [product, setProduct] = useState<Product | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [showQuoteForm, setShowQuoteForm] = useState(false);
  const [form, setForm] = useState({
    customerId: '',
    region: 'regional' as 'metro' | 'regional' | 'remote',
    termMonths: 12 as 6 | 12,
    priorClaims: 0,
  });
  const [coverageIds, setCoverageIds] = useState<string[]>([]);

  useEffect(() => {
    const id = params.id as string;
    (async () => {
      try {
        const result = await api.get<Product>(`/products/${id}`);
        const productData: Product = result.data;
        setProduct(productData);
        // Pre-select mandatory coverages
        setCoverageIds(productData.coverages?.filter((c) => c.mandatory).map((c) => c.id) ?? []);
      } catch (err) {
        setError(err);
      }
    })();

    if (hasRole('agent', 'underwriter', 'admin')) {
      api.get<Customer[]>('/customers?pageSize=100').then((result) => setCustomers(result.data)).catch(() => undefined);
    }
  }, [params.id, hasRole]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!product) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        productId: product.id,
        ...(form.customerId ? { customerId: form.customerId } : {}),
        region: form.region,
        billingFrequency: 'annual',
        termMonths: form.termMonths,
        riskDetails: { priorClaims: Number(form.priorClaims) },
        coverages: coverageIds.map((coverageOptionId) => ({ coverageOptionId })),
        validForDays: 30,
      };
      const result = await api.post<{ id: string }>('/quotes', body);
      router.push(`/quotes/${result.data.id}`);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div className="page"><PageHeader title="Product" /><ErrorAlert error={error} /></div>;
  if (!product) return <div className="page"><PageHeader title="Product" /><Loading /></div>;

  const mandatoryCoverages = product.coverages?.filter((c) => c.mandatory) ?? [];
  const optionalCoverages = product.coverages?.filter((c) => !c.mandatory) ?? [];

  return (
    <div className="page">
      <PageHeader
        title={product.name}
        subtitle={`${getLineOfBusinessLabel(product.lineOfBusiness)} Insurance · ${product.code}`}
        actions={<Link href="/products" className="btn outline">← Back to Plans</Link>}
      />
      <ErrorAlert error={error} />

      <div className="grid cols-2">
        <div className="card">
          <div className="product-header-large" style={{ marginBottom: 24 }}>
            <span style={{ fontSize: '3rem' }}>{getLineOfBusinessIcon(product.lineOfBusiness)}</span>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.5rem' }}>{product.name}</h2>
              <p className="muted small" style={{ margin: 4 }}>{product.code}</p>
            </div>
          </div>

          <div className="product-section" style={{ marginBottom: 24 }}>
            <h3 style={{ fontSize: '1rem', marginBottom: 12 }}>Description</h3>
            <p className="muted" style={{ lineHeight: 1.7 }}>{product.description}</p>
          </div>

          <div className="product-section" style={{ marginBottom: 24 }}>
            <h3 style={{ fontSize: '1rem', marginBottom: 12 }}>Key Benefits</h3>
            <ul className="benefits-list" style={{ listStyle: 'none', padding: 0, display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              {getBenefits(product.lineOfBusiness).map((benefit) => (
                <li key={benefit} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: '0.85rem' }}>
                  <span style={{ color: '#0ea5a4', fontWeight: 'bold', flexShrink: 0 }}>✓</span>
                  {benefit}
                </li>
              ))}
            </ul>
          </div>

          <div className="product-section" style={{ marginBottom: 24 }}>
            <h3 style={{ fontSize: '1rem', marginBottom: 12 }}>Eligibility</h3>
            <ul className="eligibility-list" style={{ listStyle: 'none', padding: 0 }}>
              {getEligibility(product.lineOfBusiness).map((item) => (
                <li key={item} style={{ fontSize: '0.85rem', padding: '6px 0', borderBottom: '1px solid #eef2f7', display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <span style={{ color: '#0ea5a4', flexShrink: 0 }}>•</span>
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="product-section">
            <h3 style={{ fontSize: '1rem', marginBottom: 12 }}>Coverages</h3>
            {mandatoryCoverages.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <h4 style={{ fontSize: '0.85rem', fontWeight: 600, color: '#0ea5a4', marginBottom: 8 }}>Mandatory Coverages</h4>
                <div className="coverage-list">
                  {mandatoryCoverages.map((coverage) => (
                    <div key={coverage.id} className="coverage-item" style={{ border: '1px solid #e8e8f0', borderRadius: 8, padding: 12, marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{coverage.name}</div>
                          <div className="small muted">{coverage.description}</div>
                        </div>
                        <span style={{ background: '#f0fdfd', color: '#0ea5a4', padding: '2px 8px', borderRadius: '100px', fontSize: '0.7rem', fontWeight: 600 }}>Mandatory</span>
                      </div>
                      <div className="small" style={{ marginTop: 8, color: '#4a4a6a' }}>
                        Limit: {formatMoney(coverage.limitAmount)} · Deductible: {formatMoney(coverage.deductibleAmount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {optionalCoverages.length > 0 && (
              <div>
                <h4 style={{ fontSize: '0.85rem', fontWeight: 600, color: '#4a4a6a', marginBottom: 8 }}>Optional Coverages</h4>
                <div className="coverage-list">
                  {optionalCoverages.map((coverage) => (
                    <div key={coverage.id} className="coverage-item" style={{ border: '1px solid #e8e8f0', borderRadius: 8, padding: 12, marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{coverage.name}</div>
                          <div className="small muted">{coverage.description}</div>
                        </div>
                        <span style={{ background: '#f5f5f7', color: '#4a4a6a', padding: '2px 8px', borderRadius: '100px', fontSize: '0.7rem', fontWeight: 600 }}>Optional</span>
                      </div>
                      <div className="small" style={{ marginTop: 8, color: '#4a4a6a' }}>
                        Limit: {formatMoney(coverage.limitAmount)} · Deductible: {formatMoney(coverage.deductibleAmount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="spread" style={{ marginBottom: 16 }}>
            <h2>Get a Quote</h2>
            <span className="small muted">Illustrative demo estimate</span>
          </div>

          {showQuoteForm ? (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {customers.length > 0 && !hasRole('policyholder') && (
                <div>
                  <label className="small" style={{ fontWeight: 600, display: 'block', marginBottom: 6 }}>Customer</label>
                  <select className="input" value={form.customerId} onChange={(e) => setForm((c) => ({ ...c, customerId: e.target.value }))}>
                    <option value="">Select customer (or leave blank for self)</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.fullName} · {c.customerNumber}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label className="small" style={{ fontWeight: 600, display: 'block', marginBottom: 6 }}>Region</label>
                  <select className="input" value={form.region} onChange={(e) => setForm((c) => ({ ...c, region: e.target.value as 'metro' | 'regional' | 'remote' }))}>
                    <option value="metro">Metro</option>
                    <option value="regional">Regional</option>
                    <option value="remote">Remote</option>
                  </select>
                </div>
                <div>
                  <label className="small" style={{ fontWeight: 600, display: 'block', marginBottom: 6 }}>Term</label>
                  <select className="input" value={form.termMonths} onChange={(e) => setForm((c) => ({ ...c, termMonths: Number(e.target.value) as 6 | 12 }))}>
                    <option value={6}>6 months</option>
                    <option value={12}>12 months</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="small" style={{ fontWeight: 600, display: 'block', marginBottom: 6 }}>Prior Claims (3 years)</label>
                <input className="input" type="number" min={0} max={50} value={form.priorClaims} onChange={(e) => setForm((c) => ({ ...c, priorClaims: Number(e.target.value) }))} />
              </div>

              <div style={{ borderTop: '1px solid #e8e8f0', paddingTop: 16 }}>
                <h4 style={{ fontSize: '0.9rem', marginBottom: 12 }}>Select Coverages</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 200, overflow: 'auto' }}>
                  {product.coverages?.map((coverage) => (
                    <label key={coverage.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px', border: '1px solid #e8e8f0', borderRadius: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={coverageIds.includes(coverage.id)}
                        disabled={coverage.mandatory}
                        onChange={(e) =>
                          setCoverageIds((current) =>
                            e.target.checked ? [...current, coverage.id] : current.filter((id) => id !== coverage.id),
                          )
                        }
                      />
                      <div>
                        <div style={{ fontWeight: 500, fontSize: '0.85rem' }}>{coverage.name}</div>
                        <div className="small muted">Limit {formatMoney(coverage.limitAmount)} · Deductible {formatMoney(coverage.deductibleAmount)}</div>
                        {coverage.mandatory && <span className="small" style={{ color: '#0ea5a4', fontWeight: 600 }}>Mandatory</span>}
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <button className="btn primary" type="submit" disabled={busy || coverageIds.length === 0} style={{ width: '100%' }}>
                {busy ? 'Calculating premium…' : 'Get Quote'}
              </button>
              <button className="btn outline" type="button" onClick={() => setShowQuoteForm(false)} style={{ width: '100%' }}>
                Cancel
              </button>
            </form>
          ) : (
            <button className="btn primary btn-block" onClick={() => setShowQuoteForm(true)} style={{ width: '100%' }}>
              Get Quote for This Plan
            </button>
          )}

          <div style={{ marginTop: 24, paddingTop: 24, borderTop: '1px solid #e8e8f0' }}>
            <h3 style={{ fontSize: '0.9rem', marginBottom: 12 }}>Premium Estimate</h3>
            <p className="small muted" style={{ marginBottom: 16 }}>
              Premiums are calculated based on age, region, coverage selection, and claims history using our versioned rating engine.
              The final premium may vary after underwriting review.
            </p>
            <p className="small muted">* Illustrative demo estimates only — not a real insurance quote.</p>
          </div>
        </div>
      </div>
    </div>
  );
}