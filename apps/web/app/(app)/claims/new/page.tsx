'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { Claim, ClaimCreateInput, Policy, PolicyDetail } from '@insurecore/shared';
import { api } from '@/lib/api';
import { formatMoney, toDateInput } from '@/lib/format';
import { ErrorAlert, Field, Loading, PageHeader } from '@/components/ui';

const CLAIM_TYPES = [
  'accident', 'theft', 'fire', 'flood', 'medical', 'travel_delay', 'baggage_loss', 'water_damage', 'other',
] as const;

export default function NewClaimPage() {
  const router = useRouter();
  const [policies, setPolicies] = useState<Policy[] | null>(null);
  const [selected, setSelected] = useState<PolicyDetail | null>(null);
  const [form, setForm] = useState({
    policyId: '',
    claimType: 'accident' as ClaimCreateInput['claimType'],
    incidentDate: toDateInput(),
    description: '',
  });
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Policy[]>('/policies?pageSize=50&status=active').then((result) => setPolicies(result.data)).catch(setError);
  }, []);

  async function choosePolicy(policyId: string) {
    setForm((current) => ({ ...current, policyId }));
    setAmounts({});
    if (!policyId) {
      setSelected(null);
      return;
    }
    const detail = await api.get<PolicyDetail>(`/policies/${policyId}`);
    setSelected(detail.data);
  }

  const total = Object.values(amounts).reduce((sum, value) => sum + (Number(value) || 0), 0);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const coverages = Object.entries(amounts)
        .filter(([, value]) => Number(value) > 0)
        .map(([policyCoverageId, claimedAmount]) => ({ policyCoverageId, claimedAmount: Number(claimedAmount).toFixed(2) }));
      const body: ClaimCreateInput = {
        policyId: form.policyId,
        claimType: form.claimType,
        incidentDate: form.incidentDate,
        description: form.description,
        claimAmount: total.toFixed(2),
        coverages,
        documentIds: [],
      };
      const result = await api.post<Claim>('/claims', body);
      router.push(`/claims/${result.data.id}`);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="Submit a claim" subtitle="The claim is checked against the policy period, coverage limits and exclusions." />
      <ErrorAlert error={error} />
      {!policies ? (
        <Loading />
      ) : policies.length === 0 ? (
        <div className="card"><p>You need an active policy before submitting a claim.</p></div>
      ) : (
        <form onSubmit={submit} className="grid cols-2">
          <div className="card">
            <h2>Incident</h2>
            <Field label="Policy" htmlFor="policyId">
              <select id="policyId" className="select" value={form.policyId} onChange={(e) => void choosePolicy(e.target.value)} required>
                <option value="">Select a policy…</option>
                {policies.map((policy) => (
                  <option key={policy.id} value={policy.id}>{policy.policyNumber} · {policy.productName ?? policy.productCode}</option>
                ))}
              </select>
            </Field>
            <div className="form-row">
              <Field label="Claim type" htmlFor="claimType">
                <select id="claimType" className="select" value={form.claimType} onChange={(e) => setForm((c) => ({ ...c, claimType: e.target.value as ClaimCreateInput['claimType'] }))}>
                  {CLAIM_TYPES.map((type) => <option key={type} value={type}>{type.replace(/_/g, ' ')}</option>)}
                </select>
              </Field>
              <Field label="Incident date" htmlFor="incidentDate">
                <input id="incidentDate" className="input" type="date" max={toDateInput()} value={form.incidentDate} onChange={(e) => setForm((c) => ({ ...c, incidentDate: e.target.value }))} required />
              </Field>
            </div>
            <Field label="What happened?" htmlFor="description" hint="At least 20 characters. Include dates, location and circumstances.">
              <textarea id="description" className="textarea" value={form.description} onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))} minLength={20} required />
            </Field>
          </div>

          <div className="card">
            <h2>Claimed coverages</h2>
            {!selected ? (
              <p className="muted small">Select a policy to allocate the claimed amount across coverages.</p>
            ) : (
              <>
                {selected.coverages.map((coverage) => (
                  <div key={coverage.id} className="field">
                    <label htmlFor={`amount-${coverage.id}`}>
                      {coverage.name ?? coverage.code} <span className="muted">(limit {formatMoney(coverage.limitAmount)})</span>
                    </label>
                    <input
                      id={`amount-${coverage.id}`}
                      className="input"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amounts[coverage.id] ?? ''}
                      onChange={(e) => setAmounts((current) => ({ ...current, [coverage.id]: e.target.value }))}
                    />
                  </div>
                ))}
                <div className="divider" />
                <div className="spread">
                  <strong>Total claimed</strong>
                  <strong>{formatMoney(total)}</strong>
                </div>
                <p className="small muted mt-1">The total is the sum of the coverage amounts and is sent as the claim amount.</p>
                <button className="btn mt-3" type="submit" disabled={busy || !form.policyId || total <= 0 || form.description.trim().length < 20}>
                  {busy ? 'Submitting…' : 'Submit claim'}
                </button>
              </>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
