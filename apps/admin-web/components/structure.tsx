'use client';

import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { useAdmin } from './admin-shell';

interface Building {
  id: string;
  name: string;
  code: string;
  flat_count: number;
}
interface Flat {
  id: string;
  flat_number: string;
  floor_number: number;
  status: string;
  building: { id: string; name: string; code: string };
}

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong.');

export function StructureView() {
  const { societyId } = useAdmin();
  const buildings = useApi(() => api.get<Building[]>('/admin/buildings', societyId), [societyId]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function addBuilding(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api.post('/admin/buildings', { name, code }, societyId);
      setName('');
      setCode('');
      setDone('Building added. Now generate its flats below.');
      await buildings.reload();
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <h1>Buildings &amp; flats</h1>

      <Card>
        <h2>Add a building or tower</h2>
        <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={addBuilding}>
          <div className="grow">
            <Field label="Name">
              <TextInput
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tower A"
                required
                maxLength={60}
              />
            </Field>
          </div>
          <div>
            <Field label="Short code" hint="(letters/digits)">
              <TextInput
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="A"
                required
                maxLength={12}
                style={{ width: 120 }}
              />
            </Field>
          </div>
          <Button type="submit" disabled={busy || !name.trim() || !code.trim()}>
            {busy ? <Spinner /> : 'Add'}
          </Button>
        </form>
        {error && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        {done && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="ok">{done}</Notice>
          </div>
        )}
      </Card>

      {buildings.loading && <Spinner />}
      {buildings.error && <Notice tone="error">{buildings.error.message}</Notice>}
      {buildings.data?.length === 0 && (
        <Notice tone="info">No buildings yet. Add your first one above.</Notice>
      )}
      {buildings.data?.map((b) => (
        <BuildingCard
          key={b.id}
          building={b}
          societyId={societyId}
          onChanged={() => buildings.reload()}
        />
      ))}
    </div>
  );
}

function BuildingCard({
  building,
  societyId,
  onChanged,
}: {
  building: Building;
  societyId: string;
  onChanged: () => void;
}) {
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('5');
  const [per, setPer] = useState('4');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [flats, setFlats] = useState<{ items: Flat[]; next: string | null } | null>(null);

  const n = (v: string) => Number.parseInt(v, 10);
  const valid = [from, to, per].every((v) => /^\d+$/.test(v)) && n(to) >= n(from) && n(per) >= 1;
  const total = valid ? (n(to) - n(from) + 1) * n(per) : 0;

  async function generate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api.post<{ created: number; skipped: number }>(
        `/admin/buildings/${building.id}/flats/generate`,
        { from_floor: n(from), to_floor: n(to), flats_per_floor: n(per) },
        societyId,
      );
      setResult(`${r.created} flats created${r.skipped ? `, ${r.skipped} already existed` : ''}.`);
      onChanged();
      if (flats) await loadFlats(true);
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusy(false);
    }
  }

  async function loadFlats(reset = false) {
    const qs = new URLSearchParams({ building_id: building.id, limit: '60' });
    if (!reset && flats?.next) qs.set('cursor', flats.next);
    try {
      const p = await api.page<Flat>(`/admin/flats?${qs}`, societyId);
      setFlats({
        items: reset || !flats ? p.items : [...flats.items, ...p.items],
        next: p.nextCursor,
      });
    } catch (err) {
      setError(msg(err));
    }
  }

  return (
    <Card className="stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>
          {building.name} <span className="muted">({building.code})</span>
        </h2>
        <span className="muted">{building.flat_count} flats</span>
      </div>

      <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={generate}>
        <Field label="From floor">
          <TextInput
            inputMode="numeric"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            style={{ width: 90 }}
          />
        </Field>
        <Field label="To floor">
          <TextInput
            inputMode="numeric"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            style={{ width: 90 }}
          />
        </Field>
        <Field label="Flats per floor">
          <TextInput
            inputMode="numeric"
            value={per}
            onChange={(e) => setPer(e.target.value)}
            style={{ width: 110 }}
          />
        </Field>
        <Button type="submit" variant="secondary" disabled={busy || !valid || total > 500}>
          {busy ? <Spinner /> : `Generate ${total || ''} flats`}
        </Button>
      </form>
      <p className="muted">
        Flat numbers follow the floor: floor 3 gives 301, 302 … Floor 0 gives G01, G02 … Safe to run
        again; existing flats are kept.
      </p>
      {total > 500 && (
        <Notice tone="warn">
          That is more than 500 flats at once. Split it into smaller batches.
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {result && <Notice tone="ok">{result}</Notice>}

      {!flats ? (
        building.flat_count > 0 && (
          <Button variant="link" onClick={() => loadFlats(true)}>
            Show flats
          </Button>
        )
      ) : (
        <>
          <div className="row">
            {flats.items.map((f) => (
              <span className="badge" key={f.id} title={`Floor ${f.floor_number}`}>
                {f.flat_number}
              </span>
            ))}
          </div>
          {flats.next && (
            <Button variant="secondary" small onClick={() => loadFlats()}>
              Load more
            </Button>
          )}
        </>
      )}
    </Card>
  );
}
