'use client';

import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import { toE164, type StaffRow } from './types';

export function StaffView() {
  const list = useApi(() => api.get<StaffRow[]>('/platform/admins'));
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const e164 = toE164(mobile);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      return false;
    } finally {
      setBusy(false);
      void list.reload();
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!e164) return;
    if (await run(() => api.post('/platform/admins', { mobile: e164, name: name.trim() }))) {
      setName('');
      setMobile('');
    }
  }

  return (
    <div className="stack">
      <h1>Amigo staff</h1>
      <Notice tone="info">
        These people can onboard and deactivate societies and manage their administrators. They get
        no access to complaints, private cases or bookings inside a society.
      </Notice>
      {error && <Notice tone="error">{error}</Notice>}
      {list.loading && <Spinner />}
      {list.data && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Mobile</th>
                <th>Since</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.name ?? <span className="muted">No name</span>}
                    {u.is_me && <span className="muted"> (you)</span>}
                  </td>
                  <td className="code">{u.mobile}</td>
                  <td>{formatDateTime(u.since)}</td>
                  <td>
                    {!u.is_me && (
                      <Button
                        small
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(`Remove platform access for ${u.name ?? u.mobile}?`))
                            return;
                          void run(() => api.del(`/platform/admins/${u.id}`));
                        }}
                      >
                        Remove access
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Card>
        <form className="stack" onSubmit={add}>
          <h2>Add a staff member</h2>
          <div className="row">
            <Field label="Name">
              <TextInput value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Mobile number">
              <TextInput
                inputMode="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </Field>
          </div>
          {mobile && !e164 && <Notice tone="warn">Enter a 10-digit Indian mobile number.</Notice>}
          <div>
            <Button type="submit" disabled={busy || !e164 || name.trim().length < 2}>
              {busy ? <Spinner /> : 'Give platform access'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
