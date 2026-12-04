'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Quote } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { Badge, Empty, ErrorAlert, LinkButton, Loading, PageHeader } from '@/components/ui';
import { useAuth } from '@/lib/auth';

const STATUSES = ['', 'draft', 'quoted', 'accepted', 'declined', 'expired'];

export default function QuotesPage() {
  const { hasRole } = useAuth();
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    setQuotes(null);
    api
      .get<Quote[]>(`/quotes${queryString({ page, pageSize: 20, status })}`)
      .then((result) => {
        setQuotes(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, status]);

  useEffect(load, [load]);

  return (
    <div className="page">
      <PageHeader
        title="Quotes"
        subtitle="Rating decisions are versioned and reproducible for every quote."
        actions={
          hasRole('policyholder', 'agent', 'underwriter', 'admin') ? (
            <LinkButton href="/quotes/new">New quote</LinkButton>
          ) : null
        }
      />
      <ErrorAlert error={error} />
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <select className="select" style={{ maxWidth: 220 }} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value ? value.replace(/_/g, ' ') : 'All statuses'}</option>
            ))}
          </select>
          <span className="small muted">{total} quote(s)</span>
        </div>
        {!quotes ? (
          <Loading />
        ) : quotes.length === 0 ? (
          <Empty title="No quotes found" detail="Create a quote to start the underwriting workflow." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Quote</th><th>Customer</th><th>Product</th><th>Status</th><th>Total premium</th><th>Valid until</th></tr>
              </thead>
              <tbody>
                {quotes.map((quote) => (
                  <tr key={quote.id}>
                    <td><Link href={`/quotes/${quote.id}`}>{quote.quoteNumber}</Link></td>
                    <td>{quote.customerName ?? '—'}</td>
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
        <div className="row mt-2">
          <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span className="small muted">Page {page}</span>
          <button className="btn secondary small" disabled={quotes ? quotes.length < 20 : true} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
