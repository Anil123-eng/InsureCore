'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { Customer, VerificationResult } from '@insurecore/shared';
import { api } from '@/lib/api';
import { formatDate, humanise } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { Badge, ErrorAlert, Loading, PageHeader, Success } from '@/components/ui';

interface RevealedPii {
  customerId: string;
  nationalId: string;
  phone: string;
  address: string;
}

export default function CustomerDetailPage() {
  const params = useParams<{ id: string }>();
  const { hasRole } = useAuth();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pii, setPii] = useState<RevealedPii | null>(null);
  const [documentNumber, setDocumentNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [riskScore, setRiskScore] = useState(30);

  const load = useCallback(() => {
    api.get<Customer>(`/customers/${params.id}`).then((result) => setCustomer(result.data)).catch(setError);
  }, [params.id]);

  useEffect(load, [load]);

  async function reveal() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<RevealedPii>(`/customers/${params.id}/reveal`);
      setPii(result.data);
      setNotice('Full PII revealed. This access has been recorded in the audit chain.');
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<VerificationResult>('/integrations/identity/verify', {
        customerId: params.id,
        documentNumber: documentNumber || undefined,
        riskScore,
      });
      setNotice(`Identity check ${result.data.status} with score ${result.data.score} (reference ${result.data.providerReference}).`);
      load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (error && !customer) return <div className="page"><PageHeader title="Customer" /><ErrorAlert error={error} /></div>;
  if (!customer) return <div className="page"><PageHeader title="Customer" /><Loading /></div>;

  return (
    <div className="page">
      <PageHeader
        title={customer.fullName}
        subtitle={`Customer ${customer.customerNumber} · ${humanise(customer.region)} region`}
        actions={<Link href="/customers" className="btn secondary">Back to customers</Link>}
      />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}

      <div className="grid cols-2">
        <div className="card">
          <div className="spread"><h2>Profile</h2><Badge value={customer.kycStatus} /></div>
          <dl className="dl">
            <dt>Customer number</dt><dd>{customer.customerNumber}</dd>
            <dt>Email</dt><dd>{customer.email}</dd>
            <dt>Phone</dt><dd>{pii?.phone ?? customer.phone}</dd>
            <dt>National ID</dt><dd>{pii?.nationalId ?? customer.nationalIdMasked}</dd>
            <dt>Date of birth</dt><dd>{formatDate(customer.dateOfBirth)}{customer.age ? ` (age ${customer.age})` : ''}</dd>
            <dt>Address</dt><dd>{pii?.address ?? customer.address}</dd>
            <dt>Risk score</dt><dd>{customer.riskScore ?? '—'}</dd>
            <dt>Joined</dt><dd>{formatDate(customer.createdAt)}</dd>
          </dl>
          {pii ? (
            <p className="small muted mt-2">Full identity data is shown for this session only; re-open the page to mask it again.</p>
          ) : hasRole('admin') || customer.userId ? (
            <button className="btn secondary small mt-2" disabled={busy} onClick={() => void reveal()}>
              Reveal full identity (audited)
            </button>
          ) : (
            <p className="small muted mt-2">Only the policyholder or an administrator can reveal full identity data.</p>
          )}
        </div>

        <div className="card">
          <h2>Identity verification (sandbox)</h2>
          <p className="small muted">
            The sandbox provider returns a deterministic score. A score at or above 50 verifies KYC; below it is returned as failed.
          </p>
          <form onSubmit={verify}>
            <div className="field">
              <label htmlFor="documentNumber">Document number (optional)</label>
              <input id="documentNumber" className="input" value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} placeholder="Use the stored national ID" />
            </div>
            <div className="field">
              <label htmlFor="riskScore">Sandbox risk score (0–100)</label>
              <input id="riskScore" className="input" type="number" min={0} max={100} value={riskScore} onChange={(e) => setRiskScore(Number(e.target.value))} />
            </div>
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Run identity check'}</button>
          </form>
          <div className="divider" />
          <p className="small muted">
            Identity checks are idempotent, audited and never expose the underlying document number in logs.
          </p>
        </div>
      </div>
    </div>
  );
}
