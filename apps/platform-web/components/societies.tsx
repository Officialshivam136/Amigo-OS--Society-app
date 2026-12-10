'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { api, useApi } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import { ROLE_LABEL, type Overview, type SocietyRow } from './types';

export function SocietiesView() {
  const overview = useApi(() => api.get<Overview>('/platform/overview'));
  const list = useApi(() => api.get<SocietyRow[]>('/platform/societies'));
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');

  const term = q.trim().toLowerCase();
  const rows = (list.data ?? []).filter(
    (s) =>
      (!status || s.status === status) &&
      (!term ||
        s.name.toLowerCase().includes(term) ||
        s.code.toLowerCase().includes(term) ||
        (s.city ?? '').toLowerCase().includes(term)),
  );

  return (
    <div className="stack">
      <div className="row between">
        <h1>Societies</h1>
        <Link className="btn" href="/societies/new">
          Onboard a society
        </Link>
      </div>

      {overview.data && (
        <div className="stats" aria-label="Overview">
          <Stat label="Active societies" value={overview.data.societies_active} />
          <Stat label="Inactive" value={overview.data.societies_inactive} />
          {Object.entries(ROLE_LABEL).map(([role, label]) => (
            <Stat key={role} label={label} value={overview.data!.members_by_role[role] ?? 0} />
          ))}
          <Stat label="Waiting for approval" value={overview.data.pending_memberships} />
        </div>
      )}

      <div className="filters">
        <TextInput
          type="search"
          placeholder="Search by name, code or city"
          aria-label="Search societies"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </Select>
      </div>

      {list.loading && <Spinner />}
      {list.error && <Notice tone="error">{list.error.message}</Notice>}
      {list.data && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Society</th>
                <th>Code</th>
                <th>City</th>
                <th>Members</th>
                <th>Status</th>
                <th>Onboarded</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link href={`/societies/${s.id}`}>{s.name}</Link>
                  </td>
                  <td className="code">{s.code}</td>
                  <td>{s.city ?? <span className="muted">-</span>}</td>
                  <td>{s.member_count}</td>
                  <td>
                    <Badge tone={s.status === 'ACTIVE' ? 'ok' : 'bad'}>
                      {s.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                    </Badge>
                  </td>
                  <td>{formatDateTime(s.created_at)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
                    {list.data.length === 0 ? 'No societies yet.' : 'No society matches.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <div className="stat-value">{value}</div>
      <div className="muted">{label}</div>
    </Card>
  );
}
