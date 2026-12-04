'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { Endorsement, PolicyDetail, Renewal } from '@insurecore/shared';
import { api } from '@/lib/api';
import { addDaysInput, formatDate, formatDateTime, formatMoney, humanise, toDateInput } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { Badge, ErrorAlert, Field, Info, Loading, PageHeader, Success } from '@/components/ui';
import { DocumentPanel } from '@/components/document-panel';

export default function PolicyDetailPage() {
  const params = useParams<{ id: string }>();
  const { hasRole } = useAuth();
  const [policy, setPolicy] = useState<PolicyDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [cancelReason, setCancelReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);
  const [endorsement, setEndorsement] = useState({
    type: 'change_limit' as Endorsement['type'],
    effectiveDate: toDateInput(),
    coverageOptionId: '',
    limitAmount: '',
    deductibleAmount: '',
    address: '',
    reason: '',
  });
  const [renewalExpiry, setRenewalExpiry] = useState(() => {
    const date = new Date();
    date.setFullYear(date.getFullYear() + 1);
    return date.toISOString().slice(0, 10);
  });

  const load = useCallback(() => {
    api.get<PolicyDetail>(`/policies/${params.id}`).then((result) => setPolicy(result.data)).catch(setError);
  }, [params.id]);

  useEffect(load, [load]);

  async function act(path: string, body?: unknown, message?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.post(path, body);
      if (message) setNotice(message);
      load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (error && !policy) return <div className="page"><PageHeader title="Policy" /><ErrorAlert error={error} /></div>;
  if (!policy) return <div className="page"><PageHeader title="Policy" /><Loading /></div>;

  return (
    <div className="page">
      <PageHeader
        title={`Policy ${policy.policyNumber}`}
        subtitle={`${policy.productName ?? policy.productCode ?? 'Product'} · ${humanise(policy.status)}`}
        actions={<Link href="/policies" className="btn secondary">Back to policies</Link>}
      />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}

      <div className="grid cols-2">
        <div className="card">
          <div className="spread"><h2>Policy summary</h2><Badge value={policy.status} /></div>
          <dl className="dl">
            <dt>Customer</dt><dd>{policy.customerName ?? '—'}</dd>
            <dt>Product</dt><dd>{policy.productName ?? policy.productCode ?? '—'}</dd>
            <dt>Effective</dt><dd>{formatDate(policy.effectiveDate)}</dd>
            <dt>Expiry</dt><dd>{formatDate(policy.expiryDate)}</dd>
            <dt>Premium</dt><dd>{formatMoney(policy.premiumAmount)} ({humanise(policy.billingFrequency)})</dd>
            <dt>Rating version</dt><dd>{policy.ratingVersion}</dd>
            <dt>Issued</dt><dd>{formatDateTime(policy.createdAt)}</dd>
          </dl>
          {policy.status === 'active' && hasRole('policyholder', 'agent', 'underwriter', 'admin') ? (
            <div className="mt-3">
              <button className="btn secondary" onClick={() => setShowCancel((value) => !value)}>Cancel policy</button>
              {showCancel ? (
                <div className="mt-2">
                  <Field label="Cancellation reason" htmlFor="cancelReason">
                    <textarea id="cancelReason" className="textarea" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} minLength={10} />
                  </Field>
                  <button
                    className="btn danger"
                    disabled={busy || cancelReason.trim().length < 10}
                    onClick={() => void act(`/policies/${policy.id}/cancel`, { reason: cancelReason }, 'Policy cancelled.')}
                  >
                    Confirm cancellation
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="card">
          <h2>Coverages</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Coverage</th><th>Limit</th><th>Deductible</th><th>Premium</th></tr></thead>
              <tbody>
                {policy.coverages.map((coverage) => (
                  <tr key={coverage.id}>
                    <td>{coverage.name ?? coverage.code}<div className="small muted">{coverage.code}</div></td>
                    <td>{formatMoney(coverage.limitAmount)}</td>
                    <td>{formatMoney(coverage.deductibleAmount)}</td>
                    <td>{formatMoney(coverage.premiumAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="mt-3">Insured parties</h3>
          {policy.insuredParties.length === 0 ? (
            <p className="muted small">No insured parties recorded.</p>
          ) : (
            <ul className="small">
              {policy.insuredParties.map((party) => (
                <li key={party.id}>{party.fullName} · {humanise(party.relationship)} · {formatDate(party.dateOfBirth)}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card mt-3">
        <h2>Documents</h2>
        <DocumentPanel documents={policy.documents} policyId={policy.id} onUploaded={load} />
      </div>

      <div className="grid cols-2 mt-3">
        <div className="card">
          <h2>Endorsements</h2>
          {policy.endorsements.length === 0 ? (
            <p className="muted small">No endorsements requested.</p>
          ) : (
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table>
                <thead><tr><th>Number</th><th>Type</th><th>Status</th><th>Delta</th></tr></thead>
                <tbody>
                  {policy.endorsements.map((item: Endorsement) => (
                    <tr key={item.id}>
                      <td>{item.endorsementNumber}</td>
                      <td>{humanise(item.type)}</td>
                      <td><Badge value={item.status} /></td>
                      <td>{formatMoney(item.premiumDelta)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {policy.status === 'active' && hasRole('policyholder', 'agent', 'underwriter', 'admin') ? (
            <details>
              <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>Request an endorsement</summary>
              <div className="mt-2">
                <div className="form-row">
                  <Field label="Type" htmlFor="endorsementType">
                    <select id="endorsementType" className="select" value={endorsement.type} onChange={(e) => setEndorsement((c) => ({ ...c, type: e.target.value as Endorsement['type'] }))}>
                      {['change_limit', 'change_deductible', 'add_coverage', 'remove_coverage', 'change_address', 'other'].map((value) => (
                        <option key={value} value={value}>{humanise(value)}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Effective date" htmlFor="effectiveDate">
                    <input id="effectiveDate" className="input" type="date" value={endorsement.effectiveDate} onChange={(e) => setEndorsement((c) => ({ ...c, effectiveDate: e.target.value }))} />
                  </Field>
                </div>
                <div className="form-row">
                  <Field label="Coverage option" htmlFor="coverageOptionId" hint="Required for limit/deductible changes or add/remove.">
                    <select id="coverageOptionId" className="select" value={endorsement.coverageOptionId} onChange={(e) => setEndorsement((c) => ({ ...c, coverageOptionId: e.target.value }))}>
                      <option value="">Select…</option>
                      {policy.coverages.map((coverage) => (
                        <option key={coverage.id} value={coverage.coverageOptionId}>{coverage.name ?? coverage.code}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="New limit" htmlFor="newLimit">
                    <input id="newLimit" className="input" inputMode="decimal" value={endorsement.limitAmount} onChange={(e) => setEndorsement((c) => ({ ...c, limitAmount: e.target.value }))} placeholder="50000.00" />
                  </Field>
                  <Field label="New deductible" htmlFor="newDeductible">
                    <input id="newDeductible" className="input" inputMode="decimal" value={endorsement.deductibleAmount} onChange={(e) => setEndorsement((c) => ({ ...c, deductibleAmount: e.target.value }))} placeholder="500.00" />
                  </Field>
                </div>
                {endorsement.type === 'change_address' ? (
                  <Field label="New address" htmlFor="newAddress">
                    <input id="newAddress" className="input" value={endorsement.address} onChange={(e) => setEndorsement((c) => ({ ...c, address: e.target.value }))} />
                  </Field>
                ) : null}
                <Field label="Reason" htmlFor="endorsementReason">
                  <input id="endorsementReason" className="input" value={endorsement.reason} onChange={(e) => setEndorsement((c) => ({ ...c, reason: e.target.value }))} minLength={5} />
                </Field>
                <button
                  className="btn"
                  disabled={busy || endorsement.reason.trim().length < 5}
                  onClick={() => {
                    const body: Record<string, unknown> = {
                      type: endorsement.type,
                      effectiveDate: endorsement.effectiveDate,
                      reason: endorsement.reason,
                    };
                    if (endorsement.coverageOptionId) body.coverageOptionId = endorsement.coverageOptionId;
                    if (endorsement.limitAmount) body.limitAmount = endorsement.limitAmount;
                    if (endorsement.deductibleAmount) body.deductibleAmount = endorsement.deductibleAmount;
                    if (endorsement.address) body.address = endorsement.address;
                    void act(`/policies/${policy.id}/endorsements`, body, 'Endorsement submitted for review.');
                  }}
                >
                  Submit endorsement
                </button>
              </div>
            </details>
          ) : null}
        </div>

        <div className="card">
          <h2>Renewals</h2>
          {policy.renewals.length === 0 ? (
            <p className="muted small">No renewals prepared.</p>
          ) : (
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table>
                <thead><tr><th>Number</th><th>New expiry</th><th>Premium</th><th>Status</th></tr></thead>
                <tbody>
                  {policy.renewals.map((renewal: Renewal) => (
                    <tr key={renewal.id}>
                      <td>{renewal.renewalNumber}</td>
                      <td>{formatDate(renewal.newExpiry)}</td>
                      <td>{formatMoney(renewal.premiumAmount)}</td>
                      <td><Badge value={renewal.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {policy.status === 'active' && hasRole('agent', 'underwriter', 'admin') ? (
            <div>
              <Info>Renewal premium is re-rated from the current approved rating version.</Info>
              <div className="row mt-2">
                <input className="input" style={{ maxWidth: 190 }} type="date" value={renewalExpiry} onChange={(e) => setRenewalExpiry(e.target.value)} />
                <button className="btn" disabled={busy} onClick={() => void act(`/policies/${policy.id}/renewals`, { newExpiryDate: renewalExpiry, notes: 'Prepared from the policy workspace' }, 'Renewal quote prepared.')}>
                  Prepare renewal
                </button>
              </div>
              <p className="small muted mt-1">Minimum new expiry: {formatDate(addDaysInput(1))}.</p>
            </div>
          ) : !hasRole('agent', 'underwriter', 'admin') ? (
            <p className="muted small">A staff member will prepare your renewal before expiry.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
