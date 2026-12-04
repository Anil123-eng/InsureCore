'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { Claim, ClaimDetail, Settlement, TimelineEvent } from '@insurecore/shared';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, formatMoney, humanise } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { Badge, ErrorAlert, Field, Info, Loading, PageHeader, Success } from '@/components/ui';
import { DocumentPanel } from '@/components/document-panel';

export default function ClaimDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, hasRole } = useAuth();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [assessment, setAssessment] = useState({
    findings: '',
    coverageApplicable: true,
    exclusions: '',
    recommendedAmount: '',
  });
  const [decision, setDecision] = useState({
    decision: 'approve' as 'approve' | 'partial_approve' | 'reject' | 'request_info',
    approvedAmount: '',
    reason: '',
  });
  const [withdrawReason, setWithdrawReason] = useState('');
  const [appealReason, setAppealReason] = useState('');
  const [appealDecision, setAppealDecision] = useState({ appealId: '', outcome: 'upheld' as 'upheld' | 'overturned' | 'rejected', notes: '' });
  const [settlementAmount, setSettlementAmount] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const load = useCallback(() => {
    Promise.all([
      api.get<ClaimDetail>(`/claims/${params.id}`),
      api.get<TimelineEvent[]>(`/claims/${params.id}/timeline`).catch(() => null),
    ])
      .then(([detail, events]) => {
        setClaim(detail.data);
        setTimeline(events?.data ?? []);
        setSettlementAmount(detail.data.approvedAmount);
      })
      .catch(setError);
  }, [params.id]);

  useEffect(load, [load]);

  async function act(path: string, body: unknown, message: string, after?: (data: unknown) => void) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<unknown>(path, body);
      setNotice(message);
      after?.(result.data);
      load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (error && !claim) return <div className="page"><PageHeader title="Claim" /><ErrorAlert error={error} /></div>;
  if (!claim) return <div className="page"><PageHeader title="Claim" /><Loading /></div>;

  const canAssess = hasRole('claims_officer', 'admin') && claim.status === 'under_review';
  const canDecide = hasRole('claims_officer', 'admin') && claim.status === 'under_review';
  const canWithdraw = hasRole('policyholder', 'agent', 'admin') && !['settled', 'closed', 'withdrawn'].includes(claim.status);
  const canAppeal = hasRole('policyholder', 'agent', 'admin') && ['rejected', 'partially_approved', 'approved'].includes(claim.status) && claim.appeals.length === 0;
  const canSettle = hasRole('finance_officer', 'admin') && ['approved', 'partially_approved'].includes(claim.status) && !claim.settlement;
  const openAppeals = claim.appeals.filter((appeal) => ['open', 'under_review'].includes(appeal.status));
  const latestAssessment = claim.assessments[0];

  return (
    <div className="page">
      <PageHeader
        title={`Claim ${claim.claimNumber}`}
        subtitle={`${claim.policyNumber ?? 'Policy'} · ${humanise(claim.claimType)} incident on ${formatDate(claim.incidentDate)}`}
        actions={<Link href="/claims" className="btn secondary">Back to claims</Link>}
      />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}

      <div className="grid cols-2">
        <div className="card">
          <div className="spread"><h2>Claim summary</h2><Badge value={claim.status} /></div>
          <dl className="dl">
            <dt>Customer</dt><dd>{claim.customerName ?? '—'}</dd>
            <dt>Policy</dt><dd>{claim.policyNumber ?? claim.policyId}</dd>
            <dt>Claimed amount</dt><dd>{formatMoney(claim.claimAmount)}</dd>
            <dt>Reserve</dt><dd>{formatMoney(claim.reserveAmount)}</dd>
            <dt>Approved amount</dt><dd>{formatMoney(claim.approvedAmount)}</dd>
            <dt>Deductible applied</dt><dd>{formatMoney(claim.deductibleApplied)}</dd>
            <dt>Decision round</dt><dd>{claim.decisionRound}</dd>
            <dt>Assigned to</dt><dd>{claim.assignedToName ?? (claim.assignedTo ? claim.assignedTo : 'Unassigned')}</dd>
            <dt>Reported</dt><dd>{formatDate(claim.reportedDate)}</dd>
            <dt>Decided</dt><dd>{formatDateTime(claim.decidedAt)}</dd>
            <dt>Settled</dt><dd>{formatDateTime(claim.settledAt)}</dd>
          </dl>
          <h3 className="mt-3">Incident description</h3>
          <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{claim.description}</p>
          {claim.decisionSummary ? (<><h3 className="mt-3">Decision summary</h3><p className="small">{claim.decisionSummary}</p></>) : null}
          <div className="row mt-3">
            {hasRole('claims_officer', 'admin') && claim.assignedTo !== user?.id ? (
              <button className="btn secondary small" disabled={busy} onClick={() => void act(`/claims/${claim.id}/assign`, { officerId: user?.id, note: 'Self-assigned from the claim workspace' }, 'Claim assigned to you.')}>
                Assign to me
              </button>
            ) : null}
            {claim.settlement ? (
              <Link className="btn secondary small" href={`/finance/settlements/${claim.settlement.id}`}>View settlement</Link>
            ) : null}
          </div>
          {canWithdraw ? (
            <details className="mt-2">
              <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>Withdraw claim</summary>
              <div className="mt-2">
                <Field label="Reason" htmlFor="withdrawReason">
                  <input id="withdrawReason" className="input" value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} minLength={5} />
                </Field>
                <button className="btn danger small" disabled={busy || withdrawReason.trim().length < 5} onClick={() => void act(`/claims/${claim.id}/withdraw`, { reason: withdrawReason }, 'Claim withdrawn.')}>
                  Confirm withdrawal
                </button>
              </div>
            </details>
          ) : null}
        </div>

        <div className="card">
          <h2>Evidence</h2>
          <Info>
            {claim.evidence.complete
              ? 'All required evidence has been received.'
              : `Missing required evidence: ${claim.evidence.missing.map(humanise).join(', ')}.`}
          </Info>
          <div className="small muted">Required: {claim.evidence.required.map(humanise).join(', ') || 'None'}</div>
          <div className="small muted">Present: {claim.evidence.present.map(humanise).join(', ') || 'None'}</div>
          <div className="divider" />
          <DocumentPanel documents={claim.documents} claimId={claim.id} onUploaded={load} />
        </div>
      </div>

      {latestAssessment ? (
        <div className="card mt-3">
          <div className="spread">
            <h2>Eligibility assessment</h2>
            <span className="small muted">{formatDateTime(latestAssessment.createdAt)}</span>
          </div>
          <div className="grid cols-2">
            <div>
              <dl className="dl">
                <dt>Coverage applicable</dt><dd>{latestAssessment.coverageApplicable ? 'Yes' : 'No'}</dd>
                <dt>Recommended amount</dt><dd>{formatMoney(latestAssessment.recommendedAmount)}</dd>
                <dt>Assessment status</dt><dd>{humanise(latestAssessment.status)}</dd>
                <dt>Exclusions applied</dt><dd>{latestAssessment.exclusionsApplied.join(', ') || 'None'}</dd>
              </dl>
              <p className="small mt-2" style={{ whiteSpace: 'pre-wrap' }}>{latestAssessment.findings}</p>
            </div>
            <div>
              <h3>Engine result</h3>
              <pre className="small" style={{ background: '#f8fafc', padding: 12, borderRadius: 10, overflowX: 'auto' }}>
                {JSON.stringify(latestAssessment.eligibility, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      ) : null}

      {canAssess ? (
        <div className="card mt-3">
          <h2>Record an assessment</h2>
          <p className="small muted">The eligibility engine recalculates the payable amount; your recommendation is capped by its result.</p>
          <Field label="Findings" htmlFor="findings" hint="At least 10 characters.">
            <textarea id="findings" className="textarea" value={assessment.findings} onChange={(e) => setAssessment((c) => ({ ...c, findings: e.target.value }))} />
          </Field>
          <div className="form-row">
            <Field label="Coverage applicable" htmlFor="coverageApplicable">
              <select id="coverageApplicable" className="select" value={assessment.coverageApplicable ? 'yes' : 'no'} onChange={(e) => setAssessment((c) => ({ ...c, coverageApplicable: e.target.value === 'yes' }))}>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </Field>
            <Field label="Recommended amount" htmlFor="recommendedAmount" hint="Leave blank to use the engine payable amount.">
              <input id="recommendedAmount" className="input" inputMode="decimal" value={assessment.recommendedAmount} onChange={(e) => setAssessment((c) => ({ ...c, recommendedAmount: e.target.value }))} placeholder="0.00" />
            </Field>
            <Field label="Exclusions applied" htmlFor="exclusions" hint="Comma separated.">
              <input id="exclusions" className="input" value={assessment.exclusions} onChange={(e) => setAssessment((c) => ({ ...c, exclusions: e.target.value }))} />
            </Field>
          </div>
          <button
            className="btn"
            disabled={busy || assessment.findings.trim().length < 10}
            onClick={() =>
              void act(
                `/claims/${claim.id}/assess`,
                {
                  findings: assessment.findings,
                  coverageApplicable: assessment.coverageApplicable,
                  exclusionsApplied: assessment.exclusions.split(',').map((value) => value.trim()).filter(Boolean),
                  recommendedAmount: assessment.recommendedAmount ? Number(assessment.recommendedAmount).toFixed(2) : '0.00',
                },
                'Assessment recorded.',
              )
            }
          >
            Save assessment
          </button>
        </div>
      ) : null}

      {canDecide ? (
        <div className="card mt-3">
          <h2>Decision</h2>
          <div className="form-row">
            <Field label="Decision" htmlFor="decision">
              <select id="decision" className="select" value={decision.decision} onChange={(e) => setDecision((c) => ({ ...c, decision: e.target.value as typeof c.decision }))}>
                <option value="approve">Approve</option>
                <option value="partial_approve">Partially approve</option>
                <option value="reject">Reject</option>
                <option value="request_info">Request information</option>
              </select>
            </Field>
            <Field label="Approved amount" htmlFor="approvedAmount" hint="Required for approvals; cannot exceed the assessment.">
              <input id="approvedAmount" className="input" inputMode="decimal" value={decision.approvedAmount} onChange={(e) => setDecision((c) => ({ ...c, approvedAmount: e.target.value }))} placeholder={latestAssessment?.recommendedAmount ?? '0.00'} />
            </Field>
          </div>
          <Field label="Reason" htmlFor="decisionReason" hint="At least 10 characters; this is shown in the audit trail.">
            <textarea id="decisionReason" className="textarea" value={decision.reason} onChange={(e) => setDecision((c) => ({ ...c, reason: e.target.value }))} />
          </Field>
          <button
            className="btn"
            disabled={busy || decision.reason.trim().length < 10 || (['approve', 'partial_approve'].includes(decision.decision) && !decision.approvedAmount)}
            onClick={() =>
              void act(
                `/claims/${claim.id}/decide`,
                {
                  decision: decision.decision,
                  ...(decision.approvedAmount ? { approvedAmount: Number(decision.approvedAmount).toFixed(2) } : {}),
                  reason: decision.reason,
                  ...(latestAssessment ? { assessmentId: latestAssessment.id } : {}),
                },
                'Decision recorded.',
              )
            }
          >
            Record decision
          </button>
        </div>
      ) : null}

      {canAppeal ? (
        <div className="card mt-3">
          <h2>Appeal this decision</h2>
          <Field label="Why should the decision be reviewed?" htmlFor="appealReason" hint="At least 20 characters. Appeals are reviewed by an independent underwriter.">
            <textarea id="appealReason" className="textarea" value={appealReason} onChange={(e) => setAppealReason(e.target.value)} />
          </Field>
          <button className="btn" disabled={busy || appealReason.trim().length < 20} onClick={() => void act(`/claims/${claim.id}/appeal`, { reason: appealReason }, 'Appeal submitted for independent review.')}>
            Submit appeal
          </button>
        </div>
      ) : null}

      {claim.appeals.length > 0 ? (
        <div className="card mt-3">
          <h2>Appeals</h2>
          {claim.appeals.map((appeal) => (
            <div key={appeal.id} className="card" style={{ marginBottom: 12, boxShadow: 'none' }}>
              <div className="spread">
                <strong>{appeal.appealNumber}</strong>
                <Badge value={appeal.status} />
              </div>
              <p className="small mt-1">{appeal.reason}</p>
              {appeal.decisionNotes ? <p className="small muted">Decision: {appeal.decisionNotes}</p> : null}
              {hasRole('underwriter', 'admin') && ['open', 'under_review'].includes(appeal.status) ? (
                <div className="mt-2">
                  <div className="form-row">
                    <Field label="Outcome" htmlFor={`outcome-${appeal.id}`}>
                      <select id={`outcome-${appeal.id}`} className="select" value={appealDecision.appealId === appeal.id ? appealDecision.outcome : 'upheld'} onChange={(e) => setAppealDecision({ appealId: appeal.id, outcome: e.target.value as 'upheld' | 'overturned' | 'rejected', notes: appealDecision.notes })}>
                        <option value="upheld">Uphold original decision</option>
                        <option value="overturned">Overturn and re-open</option>
                        <option value="rejected">Reject the appeal</option>
                      </select>
                    </Field>
                  </div>
                  <Field label="Notes" htmlFor={`notes-${appeal.id}`}>
                    <input id={`notes-${appeal.id}`} className="input" value={appealDecision.appealId === appeal.id ? appealDecision.notes : ''} onChange={(e) => setAppealDecision({ appealId: appeal.id, outcome: appealDecision.outcome, notes: e.target.value })} />
                  </Field>
                  <button
                    className="btn small"
                    disabled={busy || (appealDecision.appealId === appeal.id && appealDecision.notes.trim().length < 10)}
                    onClick={() => void act(`/appeals/${appeal.id}/decide`, { outcome: appealDecision.appealId === appeal.id ? appealDecision.outcome : 'upheld', notes: appealDecision.notes }, 'Appeal decision recorded.')}
                  >
                    Record appeal decision
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {canSettle ? (
        <div className="card mt-3">
          <h2>Prepare settlement</h2>
          <p className="small muted">A finance officer can settle up to the approved amount. Settling below it requires an administrator override reason. The decision-maker cannot settle the same claim.</p>
          <div className="form-row">
            <Field label="Settlement amount" htmlFor="settlementAmount">
              <input id="settlementAmount" className="input" inputMode="decimal" value={settlementAmount} onChange={(e) => setSettlementAmount(e.target.value)} />
            </Field>
            <Field label="Override reason" htmlFor="overrideReason" hint="Only needed for a partial settlement.">
              <input id="overrideReason" className="input" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
            </Field>
          </div>
          <button
            className="btn"
            disabled={busy || Number(settlementAmount) <= 0}
            onClick={() =>
              void act(
                `/settlements/claims/${claim.id}`,
                {
                  amount: Number(settlementAmount).toFixed(2),
                  ...(overrideReason.trim().length >= 10 ? { overrideReason } : {}),
                },
                'Settlement prepared.',
                (data) => {
                  const settlement = data as Settlement;
                  if (settlement?.id) router.push(`/finance/settlements/${settlement.id}`);
                },
              )
            }
          >
            Create settlement
          </button>
        </div>
      ) : null}

      <div className="grid cols-2 mt-3">
        <div className="card">
          <h2>Claimed coverages</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Coverage</th><th>Claimed</th><th>Approved</th></tr></thead>
              <tbody>
                {claim.coverages.map((coverage) => (
                  <tr key={coverage.id}>
                    <td>{coverage.name ?? coverage.code ?? coverage.policyCoverageId}</td>
                    <td>{formatMoney(coverage.claimedAmount)}</td>
                    <td>{formatMoney(coverage.approvedAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="mt-3">Decision history</h3>
          {claim.decisions.length === 0 ? <p className="muted small">No decisions recorded.</p> : (
            <ul className="small">
              {claim.decisions.map((item) => (
                <li key={item.id}>Round {item.round}: {humanise(item.decision)} · {formatMoney(item.approvedAmount)} · {formatDateTime(item.createdAt)}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <h2>Timeline</h2>
          {timeline.length === 0 ? <p className="muted small">No workflow events yet.</p> : (
            <div className="timeline">
              {timeline.map((event) => (
                <div key={event.id} className="timeline-item">
                  <div className="small"><strong>{humanise(event.toStatus)}</strong> {event.fromStatus ? <span className="muted">from {humanise(event.fromStatus)}</span> : null}</div>
                  <div className="small muted">{event.reason ?? 'Workflow transition'}</div>
                  <div className="small muted">{formatDateTime(event.createdAt)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
