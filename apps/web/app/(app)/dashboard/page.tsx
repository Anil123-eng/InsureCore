'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { DashboardSummary } from '@insurecore/shared';
import { api } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { Badge, ErrorAlert, Loading, PageHeader, Stat } from '@/components/ui';

export default function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api
      .get<DashboardSummary>('/dashboard')
      .then((result) => setSummary(result.data))
      .catch(setError);
  }, []);

  if (error) return <div className="page"><PageHeader title="Dashboard" /><ErrorAlert error={error} /></div>;
  if (!summary) return <div className="page"><PageHeader title="Dashboard" /><Loading /></div>;

  return (
    <div className="page">
      <PageHeader
        title="Dashboard"
        subtitle="Your operational snapshot across policies, claims and settlements."
      />

      <div className="grid cols-4">
        {summary.cards.map((card) => (
          <Stat key={card.key} label={card.label} value={card.value} hint={card.hint} />
        ))}
      </div>

      <div className="grid cols-2 mt-3">
        <div className="card">
          <h2>Premium position</h2>
          <div className="grid cols-3">
            <Stat label="Written premium" value={formatMoney(summary.premium.written)} />
            <Stat label="Collected" value={formatMoney(summary.premium.collected)} />
            <Stat label="Outstanding" value={formatMoney(summary.premium.outstanding)} />
          </div>
          <p className="small muted mt-2">
            Written premium includes active and expired policies. Collected reflects active cover; outstanding is
            premium on policies awaiting activation.
          </p>
        </div>
        <div className="card">
          <h2>Next actions</h2>
          {summary.tasks.length === 0 ? (
            <p className="muted small">Nothing needs your attention right now.</p>
          ) : (
            <ul className="list-reset">
              {summary.tasks.map((task) => (
                <li key={task.id}>
                  <Link className="task" href={task.href}>
                    <div className="title">{task.title}</div>
                    <div className="detail">{task.detail}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid cols-2 mt-3">
        <div className="card">
          <div className="spread">
            <h2>Recent claims</h2>
            <Link href="/claims" className="small">View all</Link>
          </div>
          {summary.recentClaims.length === 0 ? (
            <p className="muted small">No claims yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Claim</th><th>Status</th><th>Amount</th><th>Incident</th></tr>
                </thead>
                <tbody>
                  {summary.recentClaims.map((claim) => (
                    <tr key={claim.id}>
                      <td><Link href={`/claims/${claim.id}`}>{claim.claimNumber}</Link></td>
                      <td><Badge value={claim.status} /></td>
                      <td>{formatMoney(claim.claimAmount)}</td>
                      <td>{formatDate(claim.incidentDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="spread">
            <h2>Recent policies</h2>
            <Link href="/policies" className="small">View all</Link>
          </div>
          {summary.recentPolicies.length === 0 ? (
            <p className="muted small">No policies yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Policy</th><th>Status</th><th>Premium</th><th>Expiry</th></tr>
                </thead>
                <tbody>
                  {summary.recentPolicies.map((policy) => (
                    <tr key={policy.id}>
                      <td><Link href={`/policies/${policy.id}`}>{policy.policyNumber}</Link></td>
                      <td><Badge value={policy.status} /></td>
                      <td>{formatMoney(policy.premiumAmount)}</td>
                      <td>{formatDate(policy.expiryDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card mt-3">
        <div className="spread">
          <h2>Recent quotes</h2>
          <Link href="/quotes" className="small">View all</Link>
        </div>
        {summary.recentQuotes.length === 0 ? (
          <p className="muted small">No quotes yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Quote</th><th>Product</th><th>Status</th><th>Total</th><th>Valid until</th></tr>
              </thead>
              <tbody>
                {summary.recentQuotes.map((quote) => (
                  <tr key={quote.id}>
                    <td><Link href={`/quotes/${quote.id}`}>{quote.quoteNumber}</Link></td>
                    <td>{quote.productName ?? quote.productCode ?? '—'}</td>
                    <td><Badge value={quote.status} /></td>
                    <td>{formatMoney(quote.premium?.total)}</td>
                    <td>{formatDate(quote.validUntil)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
