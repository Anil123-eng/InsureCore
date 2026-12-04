'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { statusTone } from '@/lib/format';
import { errorMessage } from '@/lib/api';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}

export function Badge({ value }: { value: string | null | undefined }) {
  const label = value ? value.replace(/_/g, ' ') : 'unknown';
  return <span className={`badge ${statusTone(value)}`}>{label}</span>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="stat">
      <div className="value">{value}</div>
      <div className="label">{label}</div>
      {hint ? <div className="small muted mt-1">{hint}</div> : null}
    </div>
  );
}

export function ErrorAlert({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="alert error">{errorMessage(error)}</div>;
}

export function Info({ children }: { children: ReactNode }) {
  return <div className="alert info">{children}</div>;
}

export function Success({ children }: { children: ReactNode }) {
  return <div className="alert success">{children}</div>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="card">
      <div className="skeleton" style={{ width: '45%', marginBottom: 10 }} />
      <div className="skeleton" style={{ width: '80%', marginBottom: 10 }} />
      <div className="skeleton" style={{ width: '65%' }} />
      <p className="muted small mt-2">{label}</p>
    </div>
  );
}

export function Empty({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '36px 20px' }}>
      <h3>{title}</h3>
      {detail ? <p className="muted small mt-1">{detail}</p> : null}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function LinkButton({
  href,
  children,
  variant,
}: {
  href: string;
  children: ReactNode;
  variant?: 'secondary';
}) {
  return (
    <Link className={`btn${variant ? ` ${variant}` : ''}`} href={href}>
      {children}
    </Link>
  );
}
