'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { Settlement } from '@insurecore/shared';
import { api } from '@/lib/api';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { Badge, ErrorAlert, Loading, PageHeader, Success } from '@/components/ui';

export default function SettlementDetailPage() {
  const params = useParams<{ id: string }>();
  const { hasRole } = useAuth();
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState(false);

  const load = useCallback(() => {
    api.get<Settlement>(`/settlements/${params.id}`).then((result) => setSettlement(result.data)).catch(setError);
  }, [params.id]);

  useEffect(load, [load]);

  async function execute() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<Settlement>(`/settlements/${params.id}/execute`, { simulateFailure });
      setSettlement(result.data);
      setNotice(
        result.data.status === 'paid'
          ? `Payment sent. Provider reference ${result.data.paymentReference}.`
          : `Payment ended in status ${result.data.status}.`,
      );
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (error && !settlement) return <div className="page"><PageHeader title="Settlement" /><ErrorAlert error={error} /></div>;
  if (!settlement) return <div className="page"><PageHeader title="Settlement" /><Loading /></div>;

  const canExecute = hasRole('finance_officer', 'admin') && ['pending', 'failed'].includes(settlement.status);

  return (
    <div className="page">
      <PageHeader
        title={`Settlement ${settlement.settlementNumber}`}
        subtitle={`Claim ${settlement.claimNumber ?? settlement.claimId}`}
        actions={<Link href="/finance/settlements" className="btn secondary">Back to settlements</Link>}
      />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}

      <div className="grid cols-2">
        <div className="card">
          <div className="spread"><h2>Payment</h2><Badge value={settlement.status} /></div>
          <dl className="dl">
            <dt>Amount</dt><dd>{formatMoney(settlement.amount)}</dd>
            <dt>Claim</dt><dd>{settlement.claimNumber ?? settlement.claimId}</dd>
            <dt>Prepared by</dt><dd>{settlement.approvedBy}</dd>
            <dt>Executed by</dt><dd>{settlement.executedBy ?? '—'}</dd>
            <dt>Provider reference</dt><dd>{settlement.paymentReference ?? '—'}</dd>
            <dt>Created</dt><dd>{formatDateTime(settlement.createdAt)}</dd>
            <dt>Updated</dt><dd>{formatDateTime(settlement.updatedAt)}</dd>
          </dl>
          <div className="row mt-2">
            <Link className="btn secondary small" href={`/claims/${settlement.claimId}`}>Open claim</Link>
          </div>
        </div>

        <div className="card">
          <h2>Execute payment</h2>
          {canExecute ? (
            <>
              <p className="small muted">
                Execution is idempotent: retrying with the same request key cannot pay twice. The sandbox provider can
                be told to decline the payment so the failure path can be demonstrated.
              </p>
              <label className="row small" style={{ gap: 6, marginBottom: 12 }}>
                <input type="checkbox" checked={simulateFailure} onChange={(e) => setSimulateFailure(e.target.checked)} />
                Simulate a provider decline
              </label>
              <button className="btn" disabled={busy} onClick={() => void execute()}>
                {busy ? 'Sending…' : simulateFailure ? 'Attempt payment (will fail)' : 'Pay settlement'}
              </button>
            </>
          ) : settlement.status === 'paid' ? (
            <p className="small">This settlement has been paid and cannot be paid again.</p>
          ) : (
            <p className="small muted">
              {hasRole('finance_officer', 'admin')
                ? `A settlement in status ${settlement.status} cannot be executed.`
                : 'Only finance officers can execute settlements.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
