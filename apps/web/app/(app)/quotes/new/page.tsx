'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { Customer, Product, Quote, QuoteRequestInput } from '@insurecore/shared';
import { api, errorMessage } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { ErrorAlert, Field, Loading, PageHeader } from '@/components/ui';

export default function NewQuotePage() {
  const router = useRouter();
  const { hasRole } = useAuth();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [form, setForm] = useState({
    productId: '',
    customerId: '',
    region: 'regional' as QuoteRequestInput['region'],
    termMonths: 12 as 6 | 12,
    priorClaims: 0,
  });
  const [coverageIds, setCoverageIds] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Product[]>('/products?pageSize=50').then((result) => setProducts(result.data)).catch(setError);
    if (hasRole('agent', 'underwriter', 'admin')) {
      api.get<Customer[]>('/customers?pageSize=100').then((result) => setCustomers(result.data)).catch(() => undefined);
    }
  }, [hasRole]);

  async function chooseProduct(productId: string) {
    setForm((current) => ({ ...current, productId }));
    setCoverageIds([]);
    if (!productId) {
      setSelectedProduct(null);
      return;
    }
    const detail = await api.get<Product>(`/products/${productId}`);
    setSelectedProduct(detail.data);
    setCoverageIds(detail.data.coverages?.filter((coverage) => coverage.mandatory).map((coverage) => coverage.id) ?? []);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: QuoteRequestInput = {
        productId: form.productId,
        ...(form.customerId ? { customerId: form.customerId } : {}),
        region: form.region,
        billingFrequency: 'annual',
        termMonths: form.termMonths,
        riskDetails: { priorClaims: Number(form.priorClaims) },
        coverages: coverageIds.map((coverageOptionId) => ({ coverageOptionId })),
        validForDays: 30,
      };
      const result = await api.post<Quote>('/quotes', body);
      router.push(`/quotes/${result.data.id}`);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="New quote" subtitle="Select a product and coverage; premium is calculated by the Python rating engine." />
      <ErrorAlert error={error} />
      {!products ? (
        <Loading />
      ) : (
        <form onSubmit={submit} className="grid cols-2">
          <div className="card">
            <h2>Quote details</h2>
            <Field label="Product" htmlFor="product">
              <select id="product" className="select" value={form.productId} onChange={(e) => void chooseProduct(e.target.value)} required>
                <option value="">Select a product…</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>{product.name} ({product.code})</option>
                ))}
              </select>
            </Field>
            {customers.length > 0 ? (
              <Field label="Customer" htmlFor="customer" hint="Leave blank to quote for yourself (policyholders only).">
                <select id="customer" className="select" value={form.customerId} onChange={(e) => setForm((c) => ({ ...c, customerId: e.target.value }))}>
                  <option value="">Select a customer…</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.fullName} · {customer.customerNumber}</option>
                  ))}
                </select>
              </Field>
            ) : null}
            <div className="form-row">
              <Field label="Region" htmlFor="region">
                <select id="region" className="select" value={form.region} onChange={(e) => setForm((c) => ({ ...c, region: e.target.value as QuoteRequestInput['region'] }))}>
                  <option value="metro">Metro</option>
                  <option value="regional">Regional</option>
                  <option value="remote">Remote</option>
                </select>
              </Field>
              <Field label="Term" htmlFor="term">
                <select id="term" className="select" value={form.termMonths} onChange={(e) => setForm((c) => ({ ...c, termMonths: Number(e.target.value) as 6 | 12 }))}>
                  <option value={6}>6 months</option>
                  <option value={12}>12 months</option>
                </select>
              </Field>
              <Field label="Prior claims (3 years)" htmlFor="priorClaims">
                <input id="priorClaims" className="input" type="number" min={0} max={50} value={form.priorClaims} onChange={(e) => setForm((c) => ({ ...c, priorClaims: Number(e.target.value) }))} />
              </Field>
            </div>
          </div>

          <div className="card">
            <h2>Coverages</h2>
            {!selectedProduct ? (
              <p className="muted small">Select a product to see the available coverage options.</p>
            ) : (
              <>
                {(selectedProduct.coverages ?? []).map((coverage) => (
                  <label key={coverage.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 0', borderBottom: '1px solid #eef2f7' }}>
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
                    <span>
                      <strong>{coverage.name}</strong>
                      <div className="small muted">{coverage.description}</div>
                      <div className="small">Limit {formatMoney(coverage.limitAmount)} · Deductible {formatMoney(coverage.deductibleAmount)}</div>
                    </span>
                  </label>
                ))}
                <button className="btn mt-3" type="submit" disabled={busy || !form.productId || coverageIds.length === 0}>
                  {busy ? 'Calculating premium…' : 'Create quote'}
                </button>
              </>
            )}
          </div>
        </form>
      )}
      {error ? <p className="small muted mt-2">{errorMessage(error)}</p> : null}
    </div>
  );
}
