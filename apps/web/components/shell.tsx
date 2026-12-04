'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { Role } from '@insurecore/shared';
import { useAuth } from '@/lib/auth';

interface NavItem {
  href: string;
  label: string;
  roles?: Role[];
}

const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/quotes', label: 'Quotes', roles: ['policyholder', 'agent', 'underwriter', 'admin'] },
  { href: '/policies', label: 'Policies' },
  { href: '/claims', label: 'Claims' },
  { href: '/customers', label: 'Customers', roles: ['agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin'] },
  { href: '/underwriting/endorsements', label: 'Underwriting', roles: ['underwriter', 'admin'] },
  { href: '/finance/settlements', label: 'Settlements', roles: ['finance_officer', 'claims_officer', 'admin'] },
  { href: '/admin/users', label: 'Users', roles: ['admin'] },
  { href: '/admin/audit', label: 'Audit', roles: ['admin'] },
  { href: '/admin/rating-rules', label: 'Rating rules', roles: ['admin', 'underwriter'] },
  { href: '/admin/analytics', label: 'Analytics', roles: ['admin'] },
];

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  if (loading) {
    return (
      <div className="page">
        <div className="card">
          <div className="skeleton" style={{ width: '40%', marginBottom: 10 }} />
          <div className="skeleton" style={{ width: '70%' }} />
          <p className="muted small mt-2">Restoring your session…</p>
        </div>
      </div>
    );
  }
  if (!user) return null;
  return <>{children}</>;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { user, logout, hasRole } = useAuth();
  const pathname = usePathname();
  if (!user) return null;

  const items = NAV.filter((item) => !item.roles || hasRole(...item.roles));

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', minHeight: '100vh' }}>
      <aside
        style={{
          background: '#0b2533',
          color: '#dbe7ee',
          padding: '20px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <Link href="/dashboard" style={{ color: '#fff', padding: '4px 10px 16px', display: 'block' }}>
          <strong style={{ fontSize: '1.1rem', letterSpacing: '-0.02em' }}>InsureCore</strong>
          <div style={{ color: '#8fb3c4', fontSize: '0.72rem' }}>Insurance operations</div>
        </Link>
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              style={{
                color: active ? '#fff' : '#b9cedb',
                background: active ? '#13465c' : 'transparent',
                padding: '9px 11px',
                borderRadius: 8,
                fontSize: '0.88rem',
                fontWeight: active ? 600 : 400,
                textDecoration: 'none',
              }}
            >
              {item.label}
            </Link>
          );
        })}
        <div style={{ marginTop: 'auto', padding: '14px 10px 0', borderTop: '1px solid #1d4457' }}>
          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#fff' }}>{user.fullName}</div>
          <div style={{ fontSize: '0.72rem', color: '#8fb3c4', marginBottom: 10 }}>{user.role.replace(/_/g, ' ')}</div>
          <button type="button" className="btn secondary small" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </aside>
      <main>
        <div
          style={{
            background: '#fff',
            borderBottom: '1px solid #e2e8f0',
            padding: '12px 26px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.85rem',
          }}
        >
          <span className="muted">Signed in as {user.email}</span>
          <Link href="/profile" className="small">
            Profile &amp; security
          </Link>
        </div>
        {children}
      </main>
    </div>
  );
}
