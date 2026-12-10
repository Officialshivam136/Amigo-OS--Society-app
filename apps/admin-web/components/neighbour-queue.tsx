'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { NEIGHBOUR_CATEGORY_LABEL, NeighbourCaseStatus } from '@amigo/shared';
import { Badge, Button, Card, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import {
  NEIGHBOUR_STAFF_STATUS_LABEL,
  NeighbourStatusBadge,
  type NeighbourCaseListItem,
} from '@amigo/web-core/neighbour';
import { useAdmin } from './admin-shell';

interface Access {
  is_handler: boolean;
}
interface Handler {
  membership_id: string;
  name: string | null;
  is_handler: boolean;
  is_me: boolean;
}

export function NeighbourQueue() {
  const { societyId } = useAdmin();
  const access = useApi(
    () => api.get<Access>('/neighbour-complaints/access', societyId),
    [societyId],
  );

  if (access.loading) return <Spinner />;
  if (access.error) return <Notice tone="error">{access.error.message}</Notice>;
  if (!access.data?.is_handler) {
    return (
      <div className="stack">
        <h1>Private cases</h1>
        <Notice tone="info">
          Confidential neighbour complaints can be opened only by authorised case handlers. If you
          need access, ask an existing case handler to add you.
        </Notice>
      </div>
    );
  }
  return (
    <div className="stack">
      <h1>Private cases</h1>
      <Notice tone="info">
        These are confidential. Every time you open a case it is recorded, and the people involved
        can be shown who looked.
      </Notice>
      <Queue />
      <Handlers />
    </div>
  );
}

function Queue() {
  const { societyId } = useAdmin();
  const [view, setView] = useState<'' | 'unassigned' | 'mine'>('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<NeighbourCaseListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      const p = new URLSearchParams({ limit: '25' });
      if (status) p.set('status', status);
      if (q.trim()) p.set('q', q.trim());
      if (view === 'unassigned') p.set('unassigned', 'true');
      if (view === 'mine') p.set('mine', 'true');
      if (after) p.set('cursor', after);
      try {
        const page = await api.page<NeighbourCaseListItem>(`/neighbour-complaints?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load cases.');
      } finally {
        setLoading(false);
      }
    },
    [societyId, status, q, view],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <>
      <div className="chips" role="group" aria-label="Quick views">
        {(
          [
            ['', 'All I can see'],
            ['unassigned', 'Intake queue'],
            ['mine', 'Assigned to me'],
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
          placeholder="Search by case number"
          aria-label="Search by case number"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {Object.values(NeighbourCaseStatus).map((s) => (
            <option key={s} value={s}>
              {NEIGHBOUR_STAFF_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Case</th>
              <th>Type</th>
              <th>Status</th>
              <th>Handler</th>
              <th>Received</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id}>
                <td className="code">
                  <Link href={`/neighbour/${c.id}`}>{c.case_number}</Link>
                  {c.confidentiality === 'ANONYMOUS' && (
                    <>
                      {' '}
                      <Badge>Anonymous</Badge>
                    </>
                  )}
                </td>
                <td>
                  {NEIGHBOUR_CATEGORY_LABEL[c.category as keyof typeof NEIGHBOUR_CATEGORY_LABEL]}
                </td>
                <td>
                  <NeighbourStatusBadge status={c.status} labels={NEIGHBOUR_STAFF_STATUS_LABEL} />
                </td>
                <td>
                  {c.assignee ? (
                    c.assignee.is_me ? (
                      'Me'
                    ) : (
                      c.assignee.name
                    )
                  ) : (
                    <span className="muted">In intake queue</span>
                  )}
                </td>
                <td>{formatDateTime(c.created_at)}</td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  No cases here.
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
    </>
  );
}

function Handlers() {
  const { societyId } = useAdmin();
  const list = useApi(
    () => api.get<Handler[]>('/admin/neighbour-handlers', societyId),
    [societyId],
  );
  const [error, setError] = useState<string | null>(null);

  async function set(h: Handler, enabled: boolean) {
    setError(null);
    try {
      await api.patch(`/admin/neighbour-handlers/${h.membership_id}`, { enabled }, societyId);
      void list.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not change that.');
    }
  }

  return (
    <Card className="stack">
      <h2>Who can handle private cases</h2>
      <p className="muted">
        Being an admin is not enough. Only the people listed here can open confidential cases, and
        only they can add or remove others.
      </p>
      {list.loading && <Spinner />}
      {error && <Notice tone="error">{error}</Notice>}
      <ul className="list">
        {(list.data ?? []).map((h) => (
          <li key={h.membership_id} className="row between">
            <span>
              {h.name ?? 'Unnamed'} {h.is_me && <span className="muted">(you)</span>}{' '}
              {h.is_handler && <Badge tone="ok">Case handler</Badge>}
            </span>
            <Button small variant="secondary" onClick={() => set(h, !h.is_handler)}>
              {h.is_handler ? 'Remove access' : 'Give access'}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
