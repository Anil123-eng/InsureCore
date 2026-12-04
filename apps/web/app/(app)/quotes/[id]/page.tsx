'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { Policy, Quote } from '@insurecore/shared';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, formatMoney, humanise } from '@/lib/format';
import { Badge, ErrorAlert, Loading, PageHeader } from '@/components/ui';

export default function QuoteDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [showDecline, setShowDecline] = useState(false);

  const load = useCallback(() => {
    api.get<Quote>(`/quotes/${params.id}`).then((result) => setQuote(result.data)).catch(setError);
  }, [params.id]);

  useEffect(load, [load]);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<Policy>(`/quotes/${params.id}/accept`);
      router.push(`/policies/${result.data.id}`);
    } catch (caught) {
      setError(caught);
      setBusy(false);
    }
  }

  async function decline() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/quotes/${params.id}/decline`, { reason: declineReason });
      setShowDecline(false);
      load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (error && !quote) return <div className="page"><PageHeader title="Quote" /><ErrorAlert error={error} /></div>;
  if (!quote) return <div className="page"><PageHeader title="Quote" /><Loading /></div>;

  const actionable = quote.status === 'quoted' || quote.status === 'draft';

  return (
    <div className="page">
      <PageHeader
        title={`Quote ${quote.quoteNumber}`}
        subtitle={`${quote.productName ?? quote.productCode ?? 'Product'} · ${humanise(quote.status)}`}
        actions={<Link href="/quotes" className="btn secondary">Back to quotes</Link>}
      />
      <ErrorAlert error={error} />

      <div className="grid cols-2">
        <div className="card">
          <div className="spread">
            <h2>Summary</h2>
            <Badge value={quote.status} />
          </div>
          <dl className="dl">
            <dt>Customer</dt><dd>{quote.customerName ?? '—'}</dd>
            <dt>Product</dt><dd>{quote.productName ?? quote.productCode ?? '—'}</dd>
            <dt>Region</dt><dd>{humanise(quote.region)}</dd>
            <dt>Term</dt><dd>{quote.termMonths} months</dd>
            <dt>Billing</dt><dd>{humanise(quote.billingFrequency)}</dd>
            <dt>Rating version</dt><dd>{quote.ratingVersion}</dd>
            <dt>Valid until</dt><dd>{formatDate(quote.validUntil)}</dd>
            <dt>Created</dt><dd>{formatDateTime(quote.createdAt)}</dd>
            {quote.acceptedAt ? (<><dt>Accepted</dt><dd>{formatDateTime(quote.acceptedAt)}</dd></>) : null}
          </dl>
          {quote.policyId ? (
            <p className="mt-2"><Link href={`/policies/${quote.policyId}`}>View the issued policy →</Link></p>
          ) : null}
          {actionable ? (
            <div className="row mt-3">
              <button className="btn" onClick={() => void accept()} disabled={busy}>Accept &amp; issue policy</button>
              <button className="btn secondary" onClick={() => setShowDecline((value) => !value)} disabled={busy}>Decline</button>
            </div>
          ) : null}
          {showDecline ? (
            <div className="mt-2">
              <div className="field">
                <label htmlFor="declineReason">Reason for declining</label>
                <textarea id="declineReason" className="textarea" value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} minLength={5} />
              </div>
              <button className="btn danger" onClick={() => void decline()} disabled={busy || declineReason.trim().length < 5}>Confirm decline</button>
            </div>
          ) : null}
        </div>

        <div className="card">
          <h2>Premium breakdown</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Line</th><th>Amount</th></tr></thead>
              <tbody>
                {(quote.premium?.lines ?? []).map((line) => (
                  <tr key={line.code}><td>{line.label}</td><td>{formatMoney(line.amount)}</td></tr>
                ))}
                <tr><td>Subtotal</td><td>{formatMoney(quote.premium?.subtotal)}</td></tr>
                <tr><td>Discounts</td><td>−{formatMoney(quote.premium?.discounts)}</td></tr>
                <tr><td>Taxes</td><td>{formatMoney(quote.premium?.taxes)}</td></tr>
                <tr><td>Policy fee</td><td>{formatMoney(quote.premium?.fees)}</td></tr>
                <tr><td><strong>Total</strong></td><td><strong>{formatMoney(quote.premium?.total)}</strong></td></tr>
                <tr><td>Monthly equivalent</td><td>{formatMoney(quote.premium?.monthlyTotal)}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="small muted mt-2">Every amount is calculated in exact decimal arithmetic and stored as a two-decimal string.</p>
        </div>
      </div>

      <div className="card mt-3">
        <h2>Coverages requested</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Coverage option</th><th>Limit</th><th>Deductible</th></tr></thead>
            <tbody>
              {quote.coverages.map((coverage) => (
                <tr key={coverage.coverageOptionId}>
                  <td>{coverage.coverageOptionId}</td>
                  <td>{coverage.limitAmount ? formatMoney(coverage.limitAmount) : 'Product default'}</td>
                  <td>{coverage.deductibleAmount ? formatMoney(coverage.deductibleAmount) : 'Product default'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
