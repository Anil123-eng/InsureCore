'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/api';

const DEMO = [
  { email: 'customer@insurecore.test', label: 'Policyholder' },
  { email: 'agent@insurecore.test', label: 'Agent' },
  { email: 'underwriter@insurecore.test', label: 'Underwriter' },
  { email: 'claims@insurecore.test', label: 'Claims officer' },
  { email: 'finance@insurecore.test', label: 'Finance officer' },
  { email: 'admin@insurecore.test', label: 'Administrator' },
];

export default function LoginPage() {
  const { login, user } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('customer@insurecore.test');
  const [password, setPassword] = useState('InsureCore!2026');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) router.replace('/dashboard');
  }, [user, router]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login({ email, password });
      router.replace('/dashboard');
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 440px' }}>
      <section
        style={{
          background: 'linear-gradient(135deg, #0b2533 0%, #0e5266 60%, #0e7c86 100%)',
          color: '#e8f3f7',
          padding: '60px 56px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div>
          <div style={{ fontSize: '1.5rem', fontWeight: 800, letterSpacing: '-0.03em' }}>InsureCore</div>
          <p style={{ color: '#a9c9d6', marginTop: 6 }}>Digital insurance operations platform</p>
        </div>
        <div style={{ maxWidth: 520 }}>
          <h1 style={{ fontSize: '2.4rem', lineHeight: 1.15, letterSpacing: '-0.03em' }}>
            Quote, underwrite, and settle claims with an auditable workflow.
          </h1>
          <p style={{ color: '#bcd7e3', marginTop: 18, fontSize: '1rem', lineHeight: 1.65 }}>
            Versioned rating rules, separation of duties, idempotent payments and an append-only audit chain —
            everything an insurer needs to move fast without losing control.
          </p>
        </div>
        <p style={{ color: '#8fb3c4', fontSize: '0.8rem' }}>
          Sandbox environment · no real customer data · payments and identity checks are simulated
        </p>
      </section>

      <section style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <div style={{ width: '100%', maxWidth: 360 }}>
          <h2 style={{ fontSize: '1.4rem' }}>Sign in</h2>
          <p className="muted small mt-1" style={{ marginBottom: 22 }}>
            Use a demo account or your own credentials.
          </p>
          {error ? <div className="alert error">{errorMessage(error)}</div> : null}
          <form onSubmit={submit}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            <button className="btn" type="submit" disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <p className="small muted mt-3">
            New policyholder? <Link href="/register">Create an account</Link>
          </p>
          <div className="divider" />
          <p className="small muted" style={{ marginBottom: 8 }}>
            Demo accounts (password <code>InsureCore!2026</code>)
          </p>
          <div className="row">
            {DEMO.map((account) => (
              <button
                key={account.email}
                type="button"
                className="btn secondary small"
                onClick={() => {
                  setEmail(account.email);
                  setPassword('InsureCore!2026');
                }}
              >
                {account.label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
