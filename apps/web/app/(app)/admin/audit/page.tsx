'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AuditEntry } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Empty, ErrorAlert, Loading, PageHeader, Success } from '@/components/ui';

interface VerifyResult {
  valid: boolean;
  checked: number;
  brokenAtId?: number;
  reason?: string;
}

export default function AdminAuditPage() {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [verification, setVerification] = useState<VerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(() => {
    setEntries(null);
    api
      .get<AuditEntry[]>(`/admin/audit${queryString({ page, pageSize: 25, action, entityType })}`)
      .then((result) => {
        setEntries(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, action, entityType]);

  useEffect(load, [load]);

  async function verify() {
    setVerifying(true);
    setError(null);
    try {
      const result = await api.get<VerifyResult>('/admin/audit/verify');
      setVerification(result.data);
    } catch (caught) {
      setError(caught);
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Audit trail"
        subtitle="Append-only, SHA-256 hash-chained. Any modification or deletion breaks the chain."
        actions={<button className="btn" onClick={() => void verify()} disabled={verifying}>{verifying ? 'Verifying…' : 'Verify chain'}</button>}
      />
      <ErrorAlert error={error} />
      {verification ? (
        verification.valid ? (
          <Success>Chain valid across {verification.checked} entries.</Success>
        ) : (
          <div className="alert error">
            Chain broken at entry {verification.brokenAtId ?? 'unknown'}: {verification.reason ?? 'hash mismatch'}
          </div>
        )
      ) : null}
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <input className="input" style={{ maxWidth: 240 }} placeholder="Action, e.g. claim.decided" value={action} onChange={(e) => { setPage(1); setAction(e.target.value); }} />
          <input className="input" style={{ maxWidth: 200 }} placeholder="Entity type" value={entityType} onChange={(e) => { setPage(1); setEntityType(e.target.value); }} />
          <span className="small muted">{total} entries</span>
        </div>
        {!entries ? (
          <Loading />
        ) : entries.length === 0 ? (
          <Empty title="No audit entries" detail="Audit entries are written by every privileged action." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Request</th></tr></thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.id}</td>
                    <td>{formatDateTime(entry.createdAt)}</td>
                    <td>{entry.actorId ? `${entry.actorId.slice(0, 8)}…` : 'system'}{entry.actorRole ? <div className="small muted">{entry.actorRole}</div> : null}</td>
                    <td>{entry.action}</td>
                    <td>{entry.entityType}<div className="small muted">{entry.entityId.slice(0, 12)}…</div></td>
                    <td className="small muted">{entry.requestId ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row mt-2">
          <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span className="small muted">Page {page}</span>
          <button className="btn secondary small" disabled={entries ? entries.length < 25 : true} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
