'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import { useAdmin } from './admin-shell';

interface Invitation {
  id: string;
  code: string;
  role: string;
  flat_label: string | null;
  max_uses: number;
  used_count: number;
  expires_at: string;
  status: 'ACTIVE' | 'EXPIRED' | 'EXHAUSTED' | 'REVOKED';
}
interface Building {
  id: string;
  name: string;
  code: string;
}
interface Flat {
  id: string;
  flat_number: string;
}

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong.');
const tone = (s: Invitation['status']) =>
  s === 'ACTIVE' ? 'ok' : s === 'REVOKED' ? 'bad' : 'warn';
const ROLES = [
  ['RESIDENT', 'Resident'],
  ['MAINTENANCE_STAFF', 'Maintenance staff'],
  ['SECURITY', 'Security'],
] as const;

export function InvitationsView() {
  const { societyId } = useAdmin();
  const [list, setList] = useState<Invitation[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [role, setRole] = useState('RESIDENT');
  const [maxUses, setMaxUses] = useState('50');
  const [days, setDays] = useState('14');
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [buildingId, setBuildingId] = useState('');
  const [flats, setFlats] = useState<Flat[]>([]);
  const [flatId, setFlatId] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Invitation | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      try {
        const p = await api.page<Invitation>(
          `/admin/invitations?limit=25${cursor ? `&cursor=${cursor}` : ''}`,
          societyId,
        );
        setList((prev) => (cursor ? [...prev, ...p.items] : p.items));
        setNext(p.nextCursor);
      } catch (e) {
        setError(msg(e));
      } finally {
        setLoading(false);
      }
    },
    [societyId],
  );

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    api
      .get<Building[]>('/admin/buildings', societyId)
      .then(setBuildings)
      .catch(() => undefined);
  }, [societyId]);
  useEffect(() => {
    setFlatId('');
    if (!buildingId) {
      setFlats([]);
      return;
    }
    api
      .page<Flat>(`/admin/flats?building_id=${buildingId}&limit=100`, societyId)
      .then((p) => setFlats(p.items))
      .catch(() => undefined);
  }, [buildingId, societyId]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(null);
    setCopied(false);
    try {
      const inv = await api.post<Invitation>(
        '/admin/invitations',
        {
          role,
          max_uses: Number.parseInt(maxUses, 10),
          expires_in_days: Number.parseInt(days, 10),
          ...(flatId ? { flat_id: flatId } : {}),
        },
        societyId,
      );
      setCreated(inv);
      await load();
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setError(null);
    try {
      await api.post(`/admin/invitations/${id}/revoke`, {}, societyId);
      await load();
    } catch (err) {
      setError(msg(err));
    }
  }

  const valid =
    /^\d+$/.test(maxUses) &&
    +maxUses >= 1 &&
    +maxUses <= 500 &&
    /^\d+$/.test(days) &&
    +days >= 1 &&
    +days <= 90;

  return (
    <div className="stack">
      <h1>Invitations</h1>
      <p className="muted">
        Share a code with residents. They enter it in the app, and you approve each request under
        Members.
      </p>

      <Card>
        <h2>Create an invitation code</h2>
        <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={create}>
          <Field label="For">
            <Select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              style={{ width: 'auto' }}
            >
              {ROLES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          {role === 'RESIDENT' && (
            <>
              <Field label="One specific flat" hint="(optional)">
                <Select
                  value={buildingId}
                  onChange={(e) => setBuildingId(e.target.value)}
                  style={{ width: 'auto' }}
                >
                  <option value="">Any flat</option>
                  {buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {buildingId && (
                <Field label="Flat">
                  <Select
                    value={flatId}
                    onChange={(e) => setFlatId(e.target.value)}
                    style={{ width: 'auto' }}
                  >
                    <option value="">Choose</option>
                    {flats.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.flat_number}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </>
          )}
          <Field label="Max people">
            <TextInput
              inputMode="numeric"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              style={{ width: 90 }}
            />
          </Field>
          <Field label="Valid for (days)">
            <TextInput
              inputMode="numeric"
              value={days}
              onChange={(e) => setDays(e.target.value)}
              style={{ width: 90 }}
            />
          </Field>
          <Button type="submit" disabled={busy || !valid || (!!buildingId && !flatId)}>
            {busy ? <Spinner /> : 'Create code'}
          </Button>
        </form>
        {created && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="ok">
              New code: <span className="code">{created.code}</span>{' '}
              <Button
                small
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(created.code);
                  setCopied(true);
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </Notice>
          </div>
        )}
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      {loading && list.length === 0 && <Spinner />}
      {!loading && list.length === 0 && <Notice tone="info">No invitation codes yet.</Notice>}
      {list.length > 0 && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>For</th>
                <th>Used</th>
                <th>Expires</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td className="code">{i.code}</td>
                  <td>
                    {ROLES.find(([v]) => v === i.role)?.[1] ?? i.role}
                    {i.flat_label && <div className="muted">{i.flat_label}</div>}
                  </td>
                  <td>
                    {i.used_count} / {i.max_uses}
                  </td>
                  <td>
                    {new Date(i.expires_at).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </td>
                  <td>
                    <Badge tone={tone(i.status)}>{i.status.toLowerCase()}</Badge>
                  </td>
                  <td>
                    {i.status === 'ACTIVE' && (
                      <Button small variant="secondary" onClick={() => revoke(i.id)}>
                        Revoke
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {next && (
        <Button variant="secondary" disabled={loading} onClick={() => load(next)}>
          Load more
        </Button>
      )}
    </div>
  );
}
