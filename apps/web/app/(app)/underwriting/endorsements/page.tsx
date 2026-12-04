'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Endorsement } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDate, formatMoney, humanise } from '@/lib/format';
import { Badge, Empty, ErrorAlert, Loading, PageHeader } from '@/components/ui';

export default function EndorsementsPage() {
  const [items, setItems] = useState<Endorsement[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('submitted');
  const [error, setError] = useState<unknown>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    setItems(null);
    api
      .get<Endorsement[]>(`/endorsements${queryString({ page, pageSize: 20, status })}`)
      .then((result) => {
        setItems(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, status]);

  useEffect(load, [load]);

  async function decide(endorsement: Endorsement, decision: 'approve' | 'reject') {
    const note = (notes[endorsement.id] ?? '').trim();
    if (note.length < 3) {
      setError(new Error('Add a review note of at least 3 characters before deciding.'));
      return;
    }
    setBusyId(endorsement.id);
    setError(null);
    try {
      await api.post(`/endorsements/${endorsement.id}/decision`, { decision, notes: note });
      load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Underwriting · endorsements"
        subtitle="Endorsements are approved by a different underwriter and re-price the policy on approval."
      />
      <ErrorAlert error={error} />
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <select className="select" style={{ maxWidth: 220 }} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            {['draft', 'submitted', 'approved', 'rejected'].map((value) => (
              <option key={value} value={value}>{humanise(value)}</option>
            ))}
          </select>
          <span className="small muted">{total} endorsement(s)</span>
        </div>
        {!items ? (
          <Loading />
        ) : items.length === 0 ? (
          <Empty title="Nothing in this queue" detail="Endorsements submitted by staff or policyholders appear here." />
        ) : (
          <div className="grid">
            {items.map((item) => (
              <div key={item.id} className="card" style={{ boxShadow: 'none' }}>
                <div className="spread">
                  <div>
                    <strong>{item.endorsementNumber}</strong>
                    <div className="small muted">
                      {humanise(item.type)} · effective {formatDate(item.effectiveDate)} · premium delta {formatMoney(item.premiumDelta)}
                    </div>
                  </div>
                  <Badge value={item.status} />
                </div>
                <p className="small mt-1">{item.reason}</p>
                <pre className="small" style={{ background: '#f8fafc', padding: 10, borderRadius: 8, overflowX: 'auto' }}>
                  {JSON.stringify(item.changes, null, 2)}
                </pre>
                <div className="row">
                  <Link className="btn secondary small" href={`/policies/${item.policyId}`}>Open policy</Link>
                  {['draft', 'submitted'].includes(item.status) ? (
                    <>
                      <input
                        className="input"
                        style={{ maxWidth: 320 }}
                        placeholder="Review note (required)"
                        value={notes[item.id] ?? ''}
                        onChange={(e) => setNotes((current) => ({ ...current, [item.id]: e.target.value }))}
                      />
                      <button className="btn small" disabled={busyId === item.id} onClick={() => void decide(item, 'approve')}>Approve</button>
                      <button className="btn danger small" disabled={busyId === item.id} onClick={() => void decide(item, 'reject')}>Reject</button>
                    </>
                  ) : null}
                </div>
                {item.reviewNotes ? <p className="small muted mt-1">Review: {item.reviewNotes}</p> : null}
              </div>
            ))}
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
