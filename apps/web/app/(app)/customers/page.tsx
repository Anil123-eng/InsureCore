'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Customer, CustomerCreateInput } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDate, humanise } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { Badge, Empty, ErrorAlert, Field, Loading, PageHeader, Success } from '@/components/ui';

const emptyForm = {
  fullName: '',
  email: '',
  phone: '',
  dateOfBirth: '1990-01-01',
  nationalId: '',
  address: '',
  region: 'regional' as 'metro' | 'regional' | 'remote',
};

export default function CustomersPage() {
  const { hasRole } = useAuth();
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setCustomers(null);
    api
      .get<Customer[]>(`/customers${queryString({ page, pageSize: 20, q: search })}`)
      .then((result) => {
        setCustomers(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, search]);

  useEffect(load, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body: CustomerCreateInput = { ...form };
      const result = await api.post<Customer>('/customers', body);
      setNotice(`Customer ${result.data.customerNumber} created.`);
      setForm(emptyForm);
      setShowCreate(false);
      setPage(1);
      load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Customers"
        subtitle="PII is encrypted at rest; identity fields are masked unless explicitly revealed (and audited)."
        actions={
          hasRole('agent', 'admin') ? (
            <button className="btn" type="button" onClick={() => setShowCreate((value) => !value)}>
              {showCreate ? 'Close form' : 'New customer'}
            </button>
          ) : null
        }
      />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}

      {showCreate ? (
        <form className="card" onSubmit={create} style={{ marginBottom: 16 }}>
          <h2>Create customer</h2>
          <div className="form-row">
            <Field label="Full name" htmlFor="fullName">
              <input id="fullName" className="input" value={form.fullName} onChange={(e) => setForm((c) => ({ ...c, fullName: e.target.value }))} required minLength={2} />
            </Field>
            <Field label="Email" htmlFor="email">
              <input id="email" className="input" type="email" value={form.email} onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))} required />
            </Field>
            <Field label="Phone" htmlFor="phone">
              <input id="phone" className="input" value={form.phone} onChange={(e) => setForm((c) => ({ ...c, phone: e.target.value }))} placeholder="+15550100200" required />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Date of birth" htmlFor="dateOfBirth">
              <input id="dateOfBirth" className="input" type="date" value={form.dateOfBirth} onChange={(e) => setForm((c) => ({ ...c, dateOfBirth: e.target.value }))} required />
            </Field>
            <Field label="National ID" htmlFor="nationalId">
              <input id="nationalId" className="input" value={form.nationalId} onChange={(e) => setForm((c) => ({ ...c, nationalId: e.target.value }))} required />
            </Field>
            <Field label="Region" htmlFor="region">
              <select id="region" className="select" value={form.region} onChange={(e) => setForm((c) => ({ ...c, region: e.target.value as typeof c.region }))}>
                <option value="metro">Metro</option>
                <option value="regional">Regional</option>
                <option value="remote">Remote</option>
              </select>
            </Field>
          </div>
          <Field label="Address" htmlFor="address">
            <input id="address" className="input" value={form.address} onChange={(e) => setForm((c) => ({ ...c, address: e.target.value }))} required minLength={5} />
          </Field>
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create customer'}</button>
        </form>
      ) : null}

      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <input
            className="input"
            style={{ maxWidth: 280 }}
            placeholder="Search name, number or email"
            value={search}
            onChange={(e) => { setPage(1); setSearch(e.target.value); }}
          />
          <span className="small muted">{total} customer(s)</span>
        </div>
        {!customers ? (
          <Loading />
        ) : customers.length === 0 ? (
          <Empty title="No customers found" detail="Create a customer or adjust your search." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Number</th><th>Name</th><th>Email</th><th>Region</th><th>KYC</th><th>Risk</th><th>Joined</th></tr></thead>
              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.id}>
                    <td><Link href={`/customers/${customer.id}`}>{customer.customerNumber}</Link></td>
                    <td>{customer.fullName}</td>
                    <td>{customer.email}</td>
                    <td>{humanise(customer.region)}</td>
                    <td><Badge value={customer.kycStatus} /></td>
                    <td>{customer.riskScore ?? '—'}</td>
                    <td>{formatDate(customer.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row mt-2">
          <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span className="small muted">Page {page}</span>
          <button className="btn secondary small" disabled={customers ? customers.length < 20 : true} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
