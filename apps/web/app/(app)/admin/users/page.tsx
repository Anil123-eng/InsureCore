'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Role, User, UserStatus } from '@insurecore/shared';
import { api, queryString } from '@/lib/api';
import { formatDateTime, humanise } from '@/lib/format';
import { Badge, Empty, ErrorAlert, Loading, PageHeader, Success } from '@/components/ui';

const ROLES: Role[] = ['policyholder', 'agent', 'underwriter', 'claims_officer', 'finance_officer', 'admin'];
const STATUSES: UserStatus[] = ['active', 'suspended', 'disabled'];

export default function AdminUsersPage() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setUsers(null);
    api
      .get<User[]>(`/admin/users${queryString({ page, pageSize: 20, role, status, q: search })}`)
      .then((result) => {
        setUsers(result.data);
        setTotal(result.meta.total ?? result.data.length);
      })
      .catch(setError);
  }, [page, role, status, search]);

  useEffect(load, [load]);

  async function change(user: User, change: { role?: Role; status?: UserStatus }) {
    setBusyId(user.id);
    setError(null);
    setNotice(null);
    try {
      const result = await api.patch<User>(`/admin/users/${user.id}/access`, change);
      setNotice(`${result.data.fullName} updated. Existing sessions were revoked.`);
      load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Users & access"
        subtitle="Any role or status change bumps the token version, revoking the user's live access tokens immediately."
      />
      <ErrorAlert error={error} />
      {notice ? <Success>{notice}</Success> : null}
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <input className="input" style={{ maxWidth: 240 }} placeholder="Search name or email" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} />
          <select className="select" style={{ maxWidth: 180 }} value={role} onChange={(e) => { setPage(1); setRole(e.target.value); }}>
            <option value="">All roles</option>
            {ROLES.map((value) => <option key={value} value={value}>{humanise(value)}</option>)}
          </select>
          <select className="select" style={{ maxWidth: 160 }} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            <option value="">All statuses</option>
            {STATUSES.map((value) => <option key={value} value={value}>{humanise(value)}</option>)}
          </select>
          <span className="small muted">{total} user(s)</span>
        </div>
        {!users ? (
          <Loading />
        ) : users.length === 0 ? (
          <Empty title="No users found" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last login</th><th>Change access</th></tr></thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.fullName}</td>
                    <td>{user.email}</td>
                    <td>{humanise(user.role)}</td>
                    <td><Badge value={user.status} /></td>
                    <td>{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : '—'}</td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <select
                          className="select"
                          style={{ maxWidth: 160 }}
                          value={user.role}
                          disabled={busyId === user.id}
                          onChange={(e) => void change(user, { role: e.target.value as Role })}
                        >
                          {ROLES.map((value) => <option key={value} value={value}>{humanise(value)}</option>)}
                        </select>
                        <select
                          className="select"
                          style={{ maxWidth: 130 }}
                          value={user.status}
                          disabled={busyId === user.id}
                          onChange={(e) => void change(user, { status: e.target.value as UserStatus })}
                        >
                          {STATUSES.map((value) => <option key={value} value={value}>{humanise(value)}</option>)}
                        </select>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row mt-2">
          <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span className="small muted">Page {page}</span>
          <button className="btn secondary small" disabled={users ? users.length < 20 : true} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
