'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/api';

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    dateOfBirth: '1990-01-01',
    nationalId: '',
    address: '',
    region: 'regional' as 'metro' | 'regional' | 'remote',
  });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  function update(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await register(form);
      router.replace('/dashboard');
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
      <div className="card" style={{ width: '100%', maxWidth: 620 }}>
        <h1 style={{ fontSize: '1.5rem' }}>Create your policyholder account</h1>
        <p className="muted small mt-1" style={{ marginBottom: 18 }}>
          Your personal details are encrypted at rest and only ever shown masked.
        </p>
        {error ? <div className="alert error">{errorMessage(error)}</div> : null}
        <form onSubmit={submit}>
          <div className="form-row">
            <div className="field">
              <label htmlFor="fullName">Full name</label>
              <input id="fullName" className="input" value={form.fullName} onChange={(e) => update('fullName', e.target.value)} required minLength={2} />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" className="input" type="email" value={form.email} onChange={(e) => update('email', e.target.value)} required />
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="password">Password</label>
              <input id="password" className="input" type="password" value={form.password} onChange={(e) => update('password', e.target.value)} required minLength={8} />
              <span className="hint">At least 8 characters with upper, lower, number and symbol.</span>
            </div>
            <div className="field">
              <label htmlFor="phone">Phone</label>
              <input id="phone" className="input" value={form.phone} onChange={(e) => update('phone', e.target.value)} placeholder="+15550100200" required />
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="dateOfBirth">Date of birth</label>
              <input id="dateOfBirth" className="input" type="date" value={form.dateOfBirth} onChange={(e) => update('dateOfBirth', e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="nationalId">National ID</label>
              <input id="nationalId" className="input" value={form.nationalId} onChange={(e) => update('nationalId', e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="region">Region</label>
              <select id="region" className="select" value={form.region} onChange={(e) => update('region', e.target.value)}>
                <option value="metro">Metro</option>
                <option value="regional">Regional</option>
                <option value="remote">Remote</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="address">Residential address</label>
            <input id="address" className="input" value={form.address} onChange={(e) => update('address', e.target.value)} required />
          </div>
          <button className="btn" type="submit" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>
        </form>
        <p className="small muted mt-3">
          Already registered? <Link href="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
