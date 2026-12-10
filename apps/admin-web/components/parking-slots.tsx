'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import type { SlotItem } from '@amigo/web-core/parking';
import { useAdmin } from './admin-shell';
import { ParkingTabs } from './parking-tabs';

interface Building {
  id: string;
  name: string;
}
interface Flat {
  id: string;
  flat_number: string;
  building: { id: string; name: string };
}

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong.');

export function ParkingSlotsView() {
  const { societyId } = useAdmin();
  const buildings = useApi(() => api.get<Building[]>('/admin/buildings', societyId), [societyId]);
  const [buildingId, setBuildingId] = useState('');
  const [filter, setFilter] = useState<'' | 'free' | 'allocated'>('');
  const [items, setItems] = useState<SlotItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flats, setFlats] = useState<Flat[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      const all: Flat[] = [];
      let after: string | null = null;
      do {
        const page: { items: Flat[]; nextCursor: string | null } = await api.page<Flat>(
          `/admin/flats?limit=100${after ? `&cursor=${after}` : ''}`,
          societyId,
        );
        all.push(...page.items);
        after = page.nextCursor;
      } while (after && all.length < 2000);
      if (live) setFlats(all);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [societyId]);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      const p = new URLSearchParams({ limit: '50' });
      if (buildingId) p.set('building_id', buildingId);
      if (filter) p.set('allocated', filter === 'allocated' ? 'true' : 'false');
      if (after) p.set('cursor', after);
      try {
        const page = await api.page<SlotItem>(`/parking-slots?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(msg(e));
      } finally {
        setLoading(false);
      }
    },
    [societyId, buildingId, filter],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function setFlat(slot: SlotItem, flatId: string) {
    setError(null);
    try {
      await api.patch(
        `/admin/parking-slots/${slot.id}`,
        { assigned_flat_id: flatId || null },
        societyId,
      );
      void load();
    } catch (e) {
      setError(msg(e));
    }
  }

  return (
    <div className="stack">
      <h1>Parking</h1>
      <ParkingTabs />
      {buildings.data && buildings.data.length === 0 && (
        <Notice tone="info">Add a building first, then you can create its parking slots.</Notice>
      )}
      <AddSlots
        buildings={buildings.data ?? []}
        onDone={() => void load()}
        defaultBuilding={buildingId}
      />

      <Card className="stack">
        <h2>Slots</h2>
        <div className="filters">
          <Select
            aria-label="Building"
            value={buildingId}
            onChange={(e) => setBuildingId(e.target.value)}
          >
            <option value="">All buildings</option>
            {(buildings.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Allocation"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
          >
            <option value="">Any</option>
            <option value="allocated">Allocated to a flat</option>
            <option value="free">Not allocated</option>
          </Select>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Slot</th>
                <th>Allocated to flat</th>
                <th>Vehicle parked</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id}>
                  <td className="code">{s.label}</td>
                  <td>
                    <Select
                      aria-label={`Flat for slot ${s.label}`}
                      value={s.flat?.id ?? ''}
                      disabled={!!s.vehicle}
                      title={s.vehicle ? 'Remove the vehicle from this slot first' : undefined}
                      onChange={(e) => setFlat(s, e.target.value)}
                    >
                      <option value="">Not allocated</option>
                      {flats.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.building.name} {f.flat_number}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="code">{s.vehicle?.registration_number ?? '—'}</td>
                  <td>
                    {s.status === 'ACTIVE' ? <Badge tone="ok">In use</Badge> : <Badge>Off</Badge>}
                  </td>
                </tr>
              ))}
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    No slots yet.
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
      </Card>
    </div>
  );
}

function AddSlots({
  buildings,
  onDone,
  defaultBuilding,
}: {
  buildings: Building[];
  onDone: () => void;
  defaultBuilding: string;
}) {
  const { societyId } = useAdmin();
  const [building, setBuilding] = useState('');
  const [prefix, setPrefix] = useState('P-');
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('20');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const chosen = building || defaultBuilding || buildings[0]?.id || '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const r = await api.post<{ created: number; skipped: number }>(
        '/admin/parking-slots/generate',
        { building_id: chosen, prefix, from: Number(from), to: Number(to) },
        societyId,
      );
      setResult({
        tone: 'ok',
        text: `Created ${r.created} slot${r.created === 1 ? '' : 's'}${r.skipped ? `; ${r.skipped} already existed` : ''}.`,
      });
      onDone();
    } catch (err) {
      setResult({ tone: 'error', text: msg(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="stack">
      <h2>Add slots</h2>
      <p className="muted">
        Create a numbered range in one go, for example P-1 to P-20. Slots that already exist are
        skipped.
      </p>
      <form className="filters" onSubmit={submit}>
        <Field label="Building">
          <Select value={chosen} onChange={(e) => setBuilding(e.target.value)}>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prefix">
          <TextInput value={prefix} maxLength={10} onChange={(e) => setPrefix(e.target.value)} />
        </Field>
        <Field label="From">
          <TextInput
            inputMode="numeric"
            value={from}
            onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))}
          />
        </Field>
        <Field label="To">
          <TextInput
            inputMode="numeric"
            value={to}
            onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))}
          />
        </Field>
        <div style={{ alignSelf: 'end' }}>
          <Button type="submit" disabled={busy || !chosen || !from || !to}>
            {busy ? <Spinner /> : 'Create slots'}
          </Button>
        </div>
      </form>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
    </Card>
  );
}
