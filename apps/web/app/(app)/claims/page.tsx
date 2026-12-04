'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Claim } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { Badge, Empty, ErrorAlert, LinkButton, Loading, PageHeader } from '@/components/ui';

export default function ClaimsPage() {
  const { hasRole } = useAuth();
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [assignedToMe, setAssignedToMe] = useState(false);
  const [unassigned, setUnassigned] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    setClaims(null);
    api
      .get<Claim[]>(
        `/claims${queryString({
          page,
          pageSize: 20,
          status,
          assignedToMe: assignedToMe ? 'true' : undefined,
          unassigned: unassigned ? 'true' : undefined,
        })}`,
      )
      .then((result) => {
        setClaims(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, status, assignedToMe, unassigned]);

  useEffect(load, [load]);

  return (
    <div className="page">
      <PageHeader
        title="Claims"
        subtitle="Every claim is validated against the policy period, coverages and exclusions before a decision."
        actions={hasRole('policyholder', 'agent', 'admin') ? <LinkButton href="/claims/new">Submit a claim</LinkButton> : null}
      />
      <ErrorAlert error={error} />
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <select className="select" style={{ maxWidth: 210 }} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            <option value="">All statuses</option>
            {['submitted', 'completeness_check', 'under_review', 'info_requested', 'approved', 'partially_approved', 'rejected', 'appealing', 'settled', 'closed', 'withdrawn'].map((value) => (
              <option key={value} value={value}>{value.replace(/_/g, ' ')}</option>
            ))}
          </select>
          {hasRole('claims_officer', 'admin') ? (
            <>
              <label className="small row" style={{ gap: 6 }}>
                <input type="checkbox" checked={assignedToMe} onChange={(e) => { setPage(1); setAssignedToMe(e.target.checked); }} />
                Assigned to me
              </label>
              <label className="small row" style={{ gap: 6 }}>
                <input type="checkbox" checked={unassigned} onChange={(e) => { setPage(1); setUnassigned(e.target.checked); }} />
                Unassigned
              </label>
            </>
          ) : null}
          <span className="small muted">{total} claim(s)</span>
        </div>
        {!claims ? (
          <Loading />
        ) : claims.length === 0 ? (
          <Empty title="No claims found" detail="Claims appear here once submitted against a policy." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Claim</th><th>Policy</th><th>Customer</th><th>Type</th><th>Status</th><th>Claimed</th><th>Approved</th><th>Incident</th></tr></thead>
              <tbody>
                {claims.map((claim) => (
                  <tr key={claim.id}>
                    <td><Link href={`/claims/${claim.id}`}>{claim.claimNumber}</Link></td>
                    <td>{claim.policyNumber ?? '—'}</td>
                    <td>{claim.customerName ?? '—'}</td>
                    <td>{claim.claimType.replace(/_/g, ' ')}</td>
                    <td><Badge value={claim.status} /></td>
                    <td>{formatMoney(claim.claimAmount)}</td>
                    <td>{formatMoney(claim.approvedAmount)}</td>
                    <td>{formatDate(claim.incidentDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row mt-2">
          <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span className="small muted">Page {page}</span>
          <button className="btn secondary small" disabled={claims ? claims.length < 20 : true} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
