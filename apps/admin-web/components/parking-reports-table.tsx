'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { PARKING_CATEGORY_LABEL, PARKING_STATUS_LABEL, ParkingReportStatus } from '@amigo/shared';
import { Button, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import { ParkingStatusBadge, type ParkingReportListItem } from '@amigo/web-core/parking';
import { useAdmin } from './admin-shell';
import { ParkingTabs } from './parking-tabs';

interface Stats {
  open: number;
  unassigned: number;
  open_by_category?: Record<string, number>;
}

/** The kinds the office asked to keep an eye on: disputes and no-parking problems. */
const FOCUS = ['NO_PARKING_ZONE', 'SLOT_DISPUTE', 'VEHICLE_DAMAGE', 'BLOCKED_PARKING'] as const;
const SHORT: Record<(typeof FOCUS)[number], string> = {
  NO_PARKING_ZONE: 'No-parking area',
  SLOT_DISPUTE: 'Slot disputes',
  VEHICLE_DAMAGE: 'Vehicle damage',
  BLOCKED_PARKING: 'Blocked cars',
};

export function ParkingReportsTable() {
  const { societyId, isAdmin } = useAdmin();
  const stats = useApi(
    () => (isAdmin ? api.get<Stats>('/admin/parking-stats', societyId) : Promise.resolve(null)),
    [societyId, isAdmin],
  );

  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'' | 'unassigned'>('');
  const [items, setItems] = useState<ParkingReportListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      const p = new URLSearchParams({ limit: '25' });
      if (status) p.set('status', status);
      if (category) p.set('category', category);
      if (q.trim()) p.set('q', q.trim());
      if (view === 'unassigned') p.set('unassigned', 'true');
      if (after) p.set('cursor', after);
      try {
        const page = await api.page<ParkingReportListItem>(`/parking-reports?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load parking reports.');
      } finally {
        setLoading(false);
      }
    },
    [societyId, status, category, q, view],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="stack">
      <h1>{isAdmin ? 'Parking' : 'My parking tasks'}</h1>
      <ParkingTabs />

      {isAdmin && stats.data && (
        <dl className="figures panel">
          <div className="figure">
            <dt>Open reports</dt>
            <dd>{stats.data.open}</dd>
          </div>
          <div className="figure">
            <dt>Need assigning</dt>
            <dd>{stats.data.unassigned}</dd>
          </div>
          {FOCUS.map((k) => (
            <div key={k} className="figure">
              <dt>{PARKING_CATEGORY_LABEL[k]}</dt>
              <dd>{stats.data!.open_by_category?.[k] ?? 0}</dd>
            </div>
          ))}
        </dl>
      )}

      {isAdmin && (
        <div className="chips" role="group" aria-label="Quick views">
          <button
            type="button"
            className="chip"
            aria-pressed={view === '' && !category}
            onClick={() => {
              setView('');
              setCategory('');
            }}
          >
            All
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={view === 'unassigned'}
            onClick={() => {
              setView('unassigned');
              setCategory('');
            }}
          >
            Needs assigning
          </button>
          {FOCUS.map((k) => (
            <button
              key={k}
              type="button"
              className="chip"
              aria-pressed={view === '' && category === k}
              onClick={() => {
                setView('');
                setCategory(k);
              }}
            >
              {SHORT[k]}
              {!!stats.data?.open_by_category?.[k] && (
                <span className="chip-count">{stats.data.open_by_category[k]}</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="filters">
        <TextInput
          type="search"
          placeholder="Search number, place or vehicle"
          aria-label="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {Object.values(ParkingReportStatus).map((s) => (
            <option key={s} value={s}>
              {PARKING_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Any category</option>
          {Object.entries(PARKING_CATEGORY_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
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
              <th>Issue</th>
              <th>Vehicle</th>
              <th>Reported by</th>
              <th>Status</th>
              <th>Assigned to</th>
              <th>Reported</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.id}>
                <td className="code">
                  <Link href={`/parking/${r.id}`}>{r.report_number}</Link>
                </td>
                <td>
                  <Link href={`/parking/${r.id}`}>{r.category_label}</Link>
                  <div className="muted">{r.location}</div>
                </td>
                <td className="code">{r.vehicle_registration ?? '—'}</td>
                <td>
                  {r.reporter?.name ?? '—'}
                  <div className="muted">{r.reporter?.flat}</div>
                </td>
                <td>
                  <ParkingStatusBadge status={r.status} />
                </td>
                <td>{r.assignee?.name ?? <span className="muted">Unassigned</span>}</td>
                <td>{formatDateTime(r.created_at)}</td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
                  {isAdmin
                    ? 'No parking reports match these filters.'
                    : 'No parking tasks have been assigned to you.'}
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
