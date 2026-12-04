'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, Suspense } from 'react';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/api';

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters';
  if (!PASSWORD_REGEX.test(password)) return 'Password must include uppercase, lowercase, number, and special character';
  return null;
}

function RegisterForm() {
  const { register } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const successMessage = searchParams.get('registered');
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  function update(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) {
      setErrors((current) => ({ ...current, [key]: '' }));
    }
  }

  function validateForm(): boolean {
    const newErrors: Record<string, string> = {};
    const passwordError = validatePassword(form.password);
    if (passwordError) newErrors.password = passwordError;
    if (!form.fullName.trim()) newErrors.fullName = 'Full name is required';
    if (!form.email.trim()) newErrors.email = 'Email is required';
    if (!form.phone.trim()) newErrors.phone = 'Phone is required';
    if (!form.nationalId.trim()) newErrors.nationalId = 'National ID is required';
    if (!form.address.trim()) newErrors.address = 'Address is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!validateForm()) return;
    setBusy(true);
    setError(null);
    try {
      await register(form);
      router.replace('/login?registered=1');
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
        {successMessage ? (
          <div className="alert success">Registration successful! Please sign in with your credentials.</div>
        ) : error ? (
          <div className="alert error">{errorMessage(error)}</div>
        ) : null}
        <form onSubmit={submit}>
          <div className="form-row">
            <div className="field">
              <label htmlFor="fullName">Full name</label>
              <input id="fullName" className="input" value={form.fullName} onChange={(e) => update('fullName', e.target.value)} required minLength={2} />
              {errors.fullName && <span className="error-text">{errors.fullName}</span>}
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" className="input" type="email" value={form.email} onChange={(e) => update('email', e.target.value)} required />
              {errors.email && <span className="error-text">{errors.email}</span>}
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="password">Password</label>
              <input id="password" className="input" type="password" value={form.password} onChange={(e) => update('password', e.target.value)} required minLength={8} />
              <span className="hint">At least 8 characters with upper, lower, number and symbol.</span>
              {errors.password && <span className="error-text">{errors.password}</span>}
            </div>
            <div className="field">
              <label htmlFor="phone">Phone</label>
              <input id="phone" className="input" value={form.phone} onChange={(e) => update('phone', e.target.value)} placeholder="+15550100200" required />
              {errors.phone && <span className="error-text">{errors.phone}</span>}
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
              {errors.nationalId && <span className="error-text">{errors.nationalId}</span>}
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
            {errors.address && <span className="error-text">{errors.address}</span>}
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

export default function RegisterPage() {
  return (
    <Suspense fallback={<div>Loading…</div>}>
      <RegisterForm />
    </Suspense>
  );
}
