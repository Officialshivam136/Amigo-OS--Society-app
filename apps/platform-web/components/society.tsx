'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Card, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import { ROLE_LABEL, toE164, type SocietyDetail } from './types';
import { BackLink } from '@amigo/web-core/screens';

export function SocietyView({ id }: { id: string }) {
  const detail = useApi(() => api.get<SocietyDetail>(`/platform/societies/${id}`), [id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
      void detail.reload();
    }
  }

  if (detail.loading) return <Spinner />;
  if (detail.error) {
    return (
      <div className="stack">
        <Notice tone="error">
          {detail.error.status === 404 ? 'That society does not exist.' : detail.error.message}
        </Notice>
        <BackLink href="/">Societies</BackLink>
      </div>
    );
  }
  const s = detail.data!;
  const active = s.status === 'ACTIVE';

  return (
    <div className="stack">
      <BackLink href="/">Societies</BackLink>
      <div className="row between">
        <div>
          <h1>{s.name}</h1>
          <div className="meta">
            <Badge tone={active ? 'ok' : 'bad'}>{active ? 'Active' : 'Inactive'}</Badge>
            <span className="muted code">{s.code}</span>
            <span className="muted">Onboarded {formatDateTime(s.created_at)}</span>
          </div>
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="stats" aria-label="Counts">
        <Card>
          <div className="stat-value">{s.counts.buildings}</div>
          <div className="muted">Buildings</div>
        </Card>
        <Card>
          <div className="stat-value">{s.counts.flats}</div>
          <div className="muted">Flats</div>
        </Card>
        {Object.entries(ROLE_LABEL).map(([role, label]) => (
          <Card key={role}>
            <div className="stat-value">{s.counts.members_by_role[role] ?? 0}</div>
            <div className="muted">{label}</div>
          </Card>
        ))}
        <Card>
          <div className="stat-value">{s.counts.pending_memberships}</div>
          <div className="muted">Waiting for approval</div>
        </Card>
      </div>

      <Admins society={s} busy={busy} run={run} onAdded={() => void detail.reload()} />
      <Details society={s} onSaved={() => void detail.reload()} />

      <Card className="stack">
        <h2>{active ? 'Deactivate this society' : 'Reactivate this society'}</h2>
        <p className="muted">
          {active
            ? 'Everyone in the society, admins included, loses access immediately. Nothing is deleted, and you can turn it back on.'
            : 'Members get their access back as it was.'}
        </p>
        <div>
          <Button
            variant={active ? 'danger' : undefined}
            disabled={busy}
            onClick={() => {
              if (
                active &&
                !window.confirm(
                  `Deactivate ${s.name}? All of its members will be signed out of it.`,
                )
              )
                return;
              void run(() =>
                api.patch(`/platform/societies/${s.id}`, {
                  status: active ? 'INACTIVE' : 'ACTIVE',
                }),
              );
            }}
          >
            {active ? 'Deactivate' : 'Reactivate'}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function Admins({
  society: s,
  busy,
  run,
  onAdded,
}: {
  society: SocietyDetail;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  onAdded: () => void;
}) {
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const e164 = toE164(mobile);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!e164 || name.trim().length < 2) return;
    setAdding(true);
    setError(null);
    setOk(null);
    try {
      await api.post(`/platform/societies/${s.id}/admins`, { mobile: e164, name: name.trim() });
      setOk(`${name.trim()} can now sign in to the admin app with ${e164}.`);
      setName('');
      setMobile('');
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the administrator.');
    } finally {
      setAdding(false);
    }
  }

  return (
    <Card className="stack">
      <h2>Administrators</h2>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Mobile</th>
              <th>Status</th>
              <th>Private cases</th>
              <th>Since</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.admins.map((a) => (
              <tr key={a.membership_id}>
                <td>{a.name ?? <span className="muted">No name</span>}</td>
                <td className="code">{a.mobile}</td>
                <td>
                  <Badge tone={a.status === 'ACTIVE' ? 'ok' : 'bad'}>
                    {a.status.toLowerCase()}
                  </Badge>
                </td>
                <td>{a.can_handle_confidential ? 'Handler' : <span className="muted">No</span>}</td>
                <td>{formatDateTime(a.since)}</td>
                <td>
                  {a.status === 'ACTIVE' ? (
                    <Button
                      small
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Suspend ${a.name ?? a.mobile}? They are signed out at once.`,
                          )
                        )
                          return;
                        void run(() =>
                          api.patch(`/platform/societies/${s.id}/admins/${a.membership_id}`, {
                            status: 'SUSPENDED',
                          }),
                        );
                      }}
                    >
                      Suspend
                    </Button>
                  ) : a.status === 'SUSPENDED' ? (
                    <Button
                      small
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          api.patch(`/platform/societies/${s.id}/admins/${a.membership_id}`, {
                            status: 'ACTIVE',
                          }),
                        )
                      }
                    >
                      Restore
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        A society always keeps at least one active administrator and one private-case handler. New
        administrators are not case handlers until the society&apos;s existing handlers add them.
      </p>

      <form className="stack" onSubmit={add}>
        <h3>Add an administrator</h3>
        <div className="row">
          <Field label="Name">
            <TextInput value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Mobile number">
            <TextInput inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />
          </Field>
        </div>
        {mobile && !e164 && <Notice tone="warn">Enter a 10-digit Indian mobile number.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {ok && <Notice tone="ok">{ok}</Notice>}
        <div>
          <Button type="submit" disabled={adding || !e164 || name.trim().length < 2}>
            {adding ? <Spinner /> : 'Add administrator'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Details({ society: s, onSaved }: { society: SocietyDetail; onSaved: () => void }) {
  const [f, setF] = useState({
    name: s.name,
    address: s.address ?? '',
    city: s.city ?? '',
    state: s.state ?? '',
    pincode: s.pincode ?? '',
    timezone: s.timezone,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF((cur) => ({ ...cur, [k]: e.target.value }));
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/platform/societies/${s.id}/details`, {
        name: f.name.trim(),
        address: f.address,
        city: f.city,
        state: f.state,
        pincode: f.pincode.trim(),
        timezone: f.timezone.trim(),
      });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form className="stack" onSubmit={save}>
        <h2>Details</h2>
        <Field label="Name">
          <TextInput value={f.name} onChange={set('name')} />
        </Field>
        <Field label="Address">
          <TextInput value={f.address} onChange={set('address')} />
        </Field>
        <div className="row">
          <Field label="City">
            <TextInput value={f.city} onChange={set('city')} />
          </Field>
          <Field label="State">
            <TextInput value={f.state} onChange={set('state')} />
          </Field>
          <Field label="PIN code">
            <TextInput inputMode="numeric" value={f.pincode} onChange={set('pincode')} />
          </Field>
        </div>
        <Field label="Timezone">
          <TextInput value={f.timezone} onChange={set('timezone')} />
        </Field>
        <p className="muted">The society code ({s.code}) cannot be changed.</p>
        {error && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="ok">Saved.</Notice>}
        <div>
          <Button type="submit" disabled={busy || f.name.trim().length < 3}>
            {busy ? <Spinner /> : 'Save details'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
