'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { COMPLAINT_STATUS_LABEL, ComplaintStatus } from '@amigo/shared';
import { Button, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import {
  PriorityBadge,
  StatusBadge,
  formatDateTime,
  type ComplaintListItem,
} from '@amigo/web-core/complaints';
import { useAdmin } from './admin-shell';

interface Option {
  id: string;
  name: string;
}

export function ComplaintsTable() {
  const { societyId, isAdmin } = useAdmin();
  const categories = useApi(
    () => api.get<Option[]>('/complaint-categories', societyId),
    [societyId],
  );

  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'' | 'overdue' | 'unassigned'>('');
  const [items, setItems] = useState<ComplaintListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      const p = new URLSearchParams({ limit: '25' });
      if (status) p.set('status', status);
      if (priority) p.set('priority', priority);
      if (categoryId) p.set('category_id', categoryId);
      if (q.trim()) p.set('q', q.trim());
      if (view === 'overdue') p.set('overdue', 'true');
      if (view === 'unassigned') p.set('unassigned', 'true');
      if (after) p.set('cursor', after);
      try {
        const page = await api.page<ComplaintListItem>(`/complaints?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load complaints.');
      } finally {
        setLoading(false);
      }
    },
    [societyId, status, priority, categoryId, q, view],
  );

  // Debounce so typing in the search box does not fire a request per key.
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="stack">
      <h1>{isAdmin ? 'Complaints' : 'My assignments'}</h1>

      <div className="chips" role="group" aria-label="Quick views">
        {(
          [
            ['', 'All'],
            ...(isAdmin ? ([['unassigned', 'Needs assigning']] as const) : []),
            ['overdue', 'Overdue'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className="chip"
            aria-pressed={view === k}
            onClick={() => setView(k)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="filters">
        <TextInput
          type="search"
          placeholder="Search number or title"
          aria-label="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {Object.values(ComplaintStatus).map((s) => (
            <option key={s} value={s}>
              {COMPLAINT_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Priority"
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
        >
          <option value="">Any priority</option>
          <option value="URGENT">Urgent</option>
          <option value="HIGH">High</option>
          <option value="NORMAL">Normal</option>
        </Select>
        <Select
          aria-label="Category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">Any category</option>
          {(categories.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Number</th>
              <th>Complaint</th>
              <th>Resident</th>
              <th>Status</th>
              <th>Assigned to</th>
              <th>Due</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id}>
                <td className="code">
                  <Link href={`/complaints/${c.id}`}>{c.complaint_number}</Link>
                </td>
                <td>
                  <Link href={`/complaints/${c.id}`}>{c.title}</Link>
                  <div className="muted">
                    {c.category.name} <PriorityBadge priority={c.priority} />
                  </div>
                </td>
                <td>
                  {c.resident?.name ?? '—'}
                  <div className="muted">{c.resident?.flat}</div>
                </td>
                <td>
                  <StatusBadge status={c.status} />
                </td>
                <td>{c.assignee?.name ?? <span className="muted">Unassigned</span>}</td>
                <td className={c.is_overdue ? 'overdue' : undefined}>
                  {formatDateTime(c.due_at)}
                  {c.is_overdue && <div>Overdue</div>}
                </td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No complaints match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {loading && <Spinner />}
      {!loading && cursor && (
        <Button variant="secondary" onClick={() => load(cursor)}>
          Show more
        </Button>
      )}
    </div>
  );
}
