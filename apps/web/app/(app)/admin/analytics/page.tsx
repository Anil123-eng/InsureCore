'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, queryString } from '@/lib/api';
import { formatDate, formatMoney, humanise } from '@/lib/format';
import { ErrorAlert, Loading, PageHeader, Stat } from '@/components/ui';

interface AnalyticsSummary {
  dateFrom: string;
  dateTo: string;
  claims: {
    total: number; open: number; approved: number; rejected: number; settled: number;
    claimedAmount: string; approvedAmount: string; paidAmount: string; averageDecisionDays?: number | null;
  };
  policies: { active: number; expiringSoon: number; cancelled: number; writtenPremium: string };
  settlements: { pending: number; paid: number; failed: number; pendingAmount: string; paidAmount: string };
}

interface Breakdown {
  dimension: string;
  dateFrom: string;
  dateTo: string;
  rows: Array<Record<string, unknown>>;
}

interface FraudSignal {
  rows: Array<Record<string, unknown>>;
}

const DIMENSIONS = ['status', 'claim_type', 'product', 'line_of_business', 'region'];

export default function AnalyticsPage() {
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
  const [fraud, setFraud] = useState<FraudSignal | null>(null);
  const [dimension, setDimension] = useState('status');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    setError(null);
    const range = { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined };
    api.get<AnalyticsSummary>(`/admin/analytics/summary${queryString(range)}`).then((r) => setSummary(r.data)).catch(setError);
    api
      .get<Breakdown>(`/admin/analytics/breakdown${queryString({ ...range, dimension })}`)
      .then((r) => setBreakdown(r.data))
      .catch(() => setBreakdown(null));
    api
      .get<FraudSignal>(`/admin/analytics/fraud-signals${queryString(range)}`)
      .then((r) => setFraud(r.data))
      .catch(() => setFraud(null));
  }, [dimension, dateFrom, dateTo]);

  useEffect(load, [load]);

  return (
    <div className="page">
      <PageHeader
        title="Analytics"
        subtitle="Read-only aggregates computed by the Python service in a READ ONLY transaction with a statement timeout."
      />
      <ErrorAlert error={error} />

      <div className="card">
        <div className="form-row">
          <div className="field">
            <label htmlFor="dateFrom">From</label>
            <input id="dateFrom" className="input" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="dateTo">To</label>
            <input id="dateTo" className="input" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="dimension">Breakdown</label>
            <select id="dimension" className="select" value={dimension} onChange={(e) => setDimension(e.target.value)}>
              {DIMENSIONS.map((value) => <option key={value} value={value}>{humanise(value)}</option>)}
            </select>
          </div>
        </div>
      </div>

      {!summary ? (
        <div className="mt-3"><Loading /></div>
      ) : (
        <>
          <p className="small muted mt-3">Period {formatDate(summary.dateFrom)} → {formatDate(summary.dateTo)}</p>
          <div className="grid cols-4 mt-1">
            <Stat label="Claims" value={summary.claims.total} hint={`${summary.claims.open} open`} />
            <Stat label="Approved claims" value={summary.claims.approved} hint={`${summary.claims.rejected} rejected`} />
            <Stat label="Settled claims" value={summary.claims.settled} hint="Paid in full" />
            <Stat label="Average decision" value={summary.claims.averageDecisionDays != null ? `${summary.claims.averageDecisionDays.toFixed(1)} d` : '—'} />
          </div>
          <div className="grid cols-4 mt-2">
            <Stat label="Claimed" value={formatMoney(summary.claims.claimedAmount)} />
            <Stat label="Approved" value={formatMoney(summary.claims.approvedAmount)} />
            <Stat label="Paid" value={formatMoney(summary.claims.paidAmount)} />
            <Stat label="Written premium" value={formatMoney(summary.policies.writtenPremium)} />
          </div>
          <div className="grid cols-4 mt-2">
            <Stat label="Active policies" value={summary.policies.active} hint={`${summary.policies.expiringSoon} expiring soon`} />
            <Stat label="Cancelled policies" value={summary.policies.cancelled} />
            <Stat label="Pending settlements" value={summary.settlements.pending} hint={formatMoney(summary.settlements.pendingAmount)} />
            <Stat label="Failed settlements" value={summary.settlements.failed} hint={`${formatMoney(summary.settlements.paidAmount)} paid`} />
          </div>
        </>
      )}

      <div className="grid cols-2 mt-3">
        <div className="card">
          <h2>Breakdown by {humanise(dimension)}</h2>
          {!breakdown ? (
            <p className="muted small">No breakdown available.</p>
          ) : breakdown.rows.length === 0 ? (
            <p className="muted small">No rows for this period.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>{Object.keys(breakdown.rows[0]).map((key) => <th key={key}>{humanise(key)}</th>)}</tr>
                </thead>
                <tbody>
                  {breakdown.rows.map((row, index) => (
                    <tr key={index}>
                      {Object.keys(breakdown.rows[0]).map((key) => (
                        <td key={key}>{typeof row[key] === 'string' || typeof row[key] === 'number' ? String(row[key]) : JSON.stringify(row[key])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h2>Fraud signals</h2>
          <p className="small muted">Customers with repeated claims in the period. Signals are investigative prompts, not decisions.</p>
          {!fraud ? (
            <p className="muted small">Fraud analytics unavailable.</p>
          ) : fraud.rows.length === 0 ? (
            <p className="muted small">No repeated-claim patterns detected.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>{Object.keys(fraud.rows[0]).map((key) => <th key={key}>{humanise(key)}</th>)}</tr>
                </thead>
                <tbody>
                  {fraud.rows.map((row, index) => (
                    <tr key={index}>
                      {Object.keys(fraud.rows[0]).map((key) => (
                        <td key={key}>{typeof row[key] === 'string' || typeof row[key] === 'number' ? String(row[key]) : JSON.stringify(row[key])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
