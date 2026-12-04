'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Policy } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { Badge, Empty, ErrorAlert, Loading, PageHeader } from '@/components/ui';

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<Policy[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [expiring, setExpiring] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    setPolicies(null);
    api
      .get<Policy[]>(`/policies${queryString({ page, pageSize: 20, status, expiringSoon: expiring ? 'true' : undefined })}`)
      .then((result) => {
        setPolicies(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, status, expiring]);

  useEffect(load, [load]);

  return (
    <div className="page">
      <PageHeader title="Policies" subtitle="Active cover, renewals and endorsements with full audit history." />
      <ErrorAlert error={error} />
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <select className="select" style={{ maxWidth: 200 }} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            <option value="">All statuses</option>
            {['pending', 'active', 'expired', 'cancelled', 'lapsed'].map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
          <label className="small row" style={{ gap: 6 }}>
            <input type="checkbox" checked={expiring} onChange={(e) => { setPage(1); setExpiring(e.target.checked); }} />
            Expiring within 30 days
          </label>
          <span className="small muted">{total} policy(ies)</span>
        </div>
        {!policies ? (
          <Loading />
        ) : policies.length === 0 ? (
          <Empty title="No policies found" detail="Policies are created when a quote is accepted." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Policy</th><th>Customer</th><th>Product</th><th>Status</th><th>Premium</th><th>Effective</th><th>Expiry</th></tr></thead>
              <tbody>
                {policies.map((policy) => (
                  <tr key={policy.id}>
                    <td><Link href={`/policies/${policy.id}`}>{policy.policyNumber}</Link></td>
                    <td>{policy.customerName ?? '—'}</td>
                    <td>{policy.productName ?? policy.productCode ?? '—'}</td>
                    <td><Badge value={policy.status} /></td>
                    <td>{formatMoney(policy.premiumAmount)}</td>
                    <td>{formatDate(policy.effectiveDate)}</td>
                    <td>{formatDate(policy.expiryDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row mt-2">
          <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span className="small muted">Page {page}</span>
          <button className="btn secondary small" disabled={policies ? policies.length < 20 : true} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
