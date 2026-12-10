'use client';

import { useCallback, useEffect, useState } from 'react';
import { VEHICLE_TYPE_LABEL } from '@amigo/shared';
import { Badge, Button, Card, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import type { SlotItem, VehicleItem } from '@amigo/web-core/parking';
import { useAdmin } from './admin-shell';
import { ParkingTabs } from './parking-tabs';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong.');

export function ParkingVehiclesView() {
  const { societyId, isAdmin } = useAdmin();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<VehicleItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      const p = new URLSearchParams({ limit: '25', status: 'ACTIVE' });
      if (q.trim()) p.set('q', q.trim());
      if (after) p.set('cursor', after);
      try {
        const page = await api.page<VehicleItem>(`/vehicles?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(msg(e));
      } finally {
        setLoading(false);
      }
    },
    [societyId, q],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="stack">
      <h1>{isAdmin ? 'Parking' : 'Vehicle lookup'}</h1>
      <ParkingTabs />
      <Card className="stack">
        <h2>Vehicles</h2>
        <TextInput
          type="search"
          placeholder="Search by registration number"
          aria-label="Search by registration number"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {error && <Notice tone="error">{error}</Notice>}
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Registration</th>
                <th>Vehicle</th>
                <th>Owner</th>
                <th>Flat</th>
                <th>Slot</th>
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <VehicleRow key={v.id} v={v} canAssign={isAdmin} onChanged={() => void load()} />
              ))}
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted">
                    {q.trim() ? 'No vehicle with that number.' : 'No vehicles registered yet.'}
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

function VehicleRow({
  v,
  canAssign,
  onChanged,
}: {
  v: VehicleItem;
  canAssign: boolean;
  onChanged: () => void;
}) {
  const { societyId } = useAdmin();
  const [options, setOptions] = useState<SlotItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Only slots allocated to this vehicle's flat can be chosen; loaded when the admin opens the list.
  async function loadOptions() {
    if (options || !v.flat_id) return;
    try {
      const page = await api.page<SlotItem>(
        `/parking-slots?flat_id=${v.flat_id}&limit=50`,
        societyId,
      );
      setOptions(
        page.items.filter((s) => s.status === 'ACTIVE' && (!s.vehicle || s.vehicle.id === v.id)),
      );
    } catch (e) {
      setError(msg(e));
    }
  }
  async function assign(slotId: string) {
    setError(null);
    try {
      await api.patch(`/vehicles/${v.id}`, { assigned_slot_id: slotId || null }, societyId);
      onChanged();
    } catch (e) {
      setError(msg(e));
    }
  }

  return (
    <tr>
      <td className="code">{v.registration_number}</td>
      <td>
        {VEHICLE_TYPE_LABEL[v.vehicle_type]}
        <div className="muted">{[v.make_model, v.colour].filter(Boolean).join(' · ')}</div>
      </td>
      <td>{v.owner?.name ?? '—'}</td>
      <td>{v.flat ?? '—'}</td>
      <td>
        {canAssign ? (
          <>
            <Select
              aria-label={`Slot for ${v.registration_number}`}
              value={v.slot?.id ?? ''}
              onFocus={loadOptions}
              onMouseDown={loadOptions}
              onChange={(e) => assign(e.target.value)}
            >
              <option value="">No slot</option>
              {v.slot && <option value={v.slot.id}>{v.slot.label}</option>}
              {(options ?? [])
                .filter((s) => s.id !== v.slot?.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
            </Select>
            {options && options.length === 0 && !v.slot && (
              <div className="muted">No free slot is allocated to this flat.</div>
            )}
            {error && <div className="overdue">{error}</div>}
          </>
        ) : v.slot ? (
          <Badge tone="ok">{v.slot.label}</Badge>
        ) : (
          <span className="muted">None</span>
        )}
      </td>
    </tr>
  );
}
