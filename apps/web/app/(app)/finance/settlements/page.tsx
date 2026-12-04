'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Settlement } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDateTime, formatMoney, humanise } from '@/lib/format';
import { Badge, Empty, ErrorAlert, Loading, PageHeader } from '@/components/ui';

export default function SettlementsPage() {
  const [items, setItems] = useState<Settlement[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    setItems(null);
    api
      .get<Settlement[]>(`/settlements${queryString({ page, pageSize: 20, status })}`)
      .then((result) => {
        setItems(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, status]);

  useEffect(load, [load]);

  return (
    <div className="page">
      <PageHeader
        title="Settlements"
        subtitle="Settlements are prepared by finance, then executed exactly once through an idempotent payment provider."
      />
      <ErrorAlert error={error} />
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <select className="select" style={{ maxWidth: 200 }} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            <option value="">All statuses</option>
            {['pending', 'processing', 'paid', 'failed', 'reversed'].map((value) => (
              <option key={value} value={value}>{humanise(value)}</option>
            ))}
          </select>
          <span className="small muted">{total} settlement(s)</span>
        </div>
        {!items ? (
          <Loading />
        ) : items.length === 0 ? (
          <Empty title="No settlements found" detail="Approved claims appear here once finance prepares a settlement." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Settlement</th><th>Claim</th><th>Amount</th><th>Status</th><th>Reference</th><th>Created</th></tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td><Link href={`/finance/settlements/${item.id}`}>{item.settlementNumber}</Link></td>
                    <td>{item.claimNumber ?? item.claimId}</td>
                    <td>{formatMoney(item.amount)}</td>
                    <td><Badge value={item.status} /></td>
                    <td>{item.paymentReference ?? '—'}</td>
                    <td>{formatDateTime(item.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row mt-2">
          <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span className="small muted">Page {page}</span>
          <button className="btn secondary small" disabled={items ? items.length < 20 : true} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
