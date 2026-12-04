'use client';

import { useEffect, useState } from 'react';
import type { User } from '@insurecore/shared';
import { api } from '@/lib/api';
import { formatDateTime, humanise } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { Badge, ErrorAlert, Field, Loading, PageHeader, Success } from '@/components/ui';

export default function ProfilePage() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<User | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });

  useEffect(() => {
    api.get<User>('/auth/me').then((result) => setProfile(result.data)).catch(setError);
  }, []);

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (form.newPassword !== form.confirm) {
      setError(new Error('The new passwords do not match.'));
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setNotice('Password changed. All sessions are revoked; redirecting to sign in…');
      setTimeout(() => window.location.assign('/login'), 1500);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (!profile) return <div className="page"><PageHeader title="Profile" /><Loading /></div>;

  return (
    <div className="page">
      <PageHeader title="Profile & security" subtitle="Your session and credential controls." />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}

      <div className="grid cols-2">
        <div className="card">
          <div className="spread"><h2>Account</h2><Badge value={profile.status} /></div>
          <dl className="dl">
            <dt>Name</dt><dd>{profile.fullName}</dd>
            <dt>Email</dt><dd>{profile.email}</dd>
            <dt>Role</dt><dd>{humanise(profile.role)}</dd>
            <dt>Last login</dt><dd>{profile.lastLoginAt ? formatDateTime(profile.lastLoginAt) : '—'}</dd>
            <dt>Member since</dt><dd>{formatDateTime(profile.createdAt)}</dd>
          </dl>
          <p className="small muted mt-2">
            {user?.id === profile.id
              ? 'Access tokens are short-lived and bound to a server-side token version; changing your password or having an administrator change your role revokes them immediately.'
              : null}
          </p>
        </div>

        <form className="card" onSubmit={changePassword}>
          <h2>Change password</h2>
          <Field label="Current password" htmlFor="currentPassword">
            <input id="currentPassword" className="input" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm((c) => ({ ...c, currentPassword: e.target.value }))} required />
          </Field>
          <Field label="New password" htmlFor="newPassword" hint="At least 8 characters with upper, lower, number and symbol.">
            <input id="newPassword" className="input" type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm((c) => ({ ...c, newPassword: e.target.value }))} required minLength={8} />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm">
            <input id="confirm" className="input" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm((c) => ({ ...c, confirm: e.target.value }))} required minLength={8} />
          </Field>
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Updating…' : 'Change password'}</button>
        </form>
      </div>
    </div>
  );
}
