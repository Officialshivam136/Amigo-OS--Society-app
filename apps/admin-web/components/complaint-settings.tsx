'use client';

import { useState } from 'react';
import { Badge, Button, Card, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import { useAdmin } from './admin-shell';

interface Category {
  id: string;
  name: string;
  is_active: boolean;
}
interface Sla {
  [priority: string]: { responseMinutes: number; resolutionMinutes: number };
}
interface Settings {
  reopen_window_days: number;
  auto_close_days: number | null;
  sla: Sla;
  sla_is_default: boolean;
}
interface AuditRow {
  id: string;
  action: string;
  entity_type: string;
  actor: string;
  created_at: string;
}

const PRIORITIES = ['NORMAL', 'HIGH', 'URGENT'] as const;
const hours = (m: number) => Math.round((m / 60) * 100) / 100;

export function SettingsView() {
  return (
    <div className="stack">
      <h1>Settings</h1>
      <SettingsForm />
      <Categories />
      <AuditLog />
    </div>
  );
}

function SettingsForm() {
  const { societyId } = useAdmin();
  const s = useApi(() => api.get<Settings>('/admin/complaint-settings', societyId), [societyId]);
  const [days, setDays] = useState<string | null>(null);
  const [autoClose, setAutoClose] = useState<string | null>(null);
  const [sla, setSla] = useState<Record<string, { r: string; s: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  if (s.loading) return <Spinner />;
  if (s.error) return <Notice tone="error">{s.error.message}</Notice>;
  const cur = s.data!;
  const form =
    sla ??
    Object.fromEntries(
      PRIORITIES.map((p) => [
        p,
        {
          r: String(hours(cur.sla[p].responseMinutes)),
          s: String(hours(cur.sla[p].resolutionMinutes)),
        },
      ]),
    );

  const autoCloseValue =
    autoClose ?? (cur.auto_close_days === null ? '' : String(cur.auto_close_days));

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api.patch(
        '/admin/complaint-settings',
        {
          reopen_window_days: Number(days ?? cur.reopen_window_days),
          auto_close_days: autoCloseValue === '' ? null : Number(autoCloseValue),
          sla: Object.fromEntries(
            PRIORITIES.map((p) => [
              p,
              {
                responseMinutes: Math.round(Number(form[p].r) * 60),
                resolutionMinutes: Math.round(Number(form[p].s) * 60),
              },
            ]),
          ),
        },
        societyId,
      );
      setMsg({ tone: 'ok', text: 'Saved. New complaints use these targets.' });
      setSla(null);
      setDays(null);
      setAutoClose(null);
      void s.reload();
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'Could not save.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="stack">
      <h2>Response targets</h2>
      <p className="muted">
        {cur.sla_is_default ? 'These are Amigo’s suggested starting targets. ' : ''}
        They set the due time shown on each complaint. Hours, counted from when it is reported.
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>Priority</th>
            <th>First response (hours)</th>
            <th>Resolve within (hours)</th>
          </tr>
        </thead>
        <tbody>
          {PRIORITIES.map((p) => (
            <tr key={p}>
              <td>{p[0] + p.slice(1).toLowerCase()}</td>
              <td>
                <TextInput
                  inputMode="decimal"
                  aria-label={`${p} first response hours`}
                  value={form[p].r}
                  onChange={(e) => setSla({ ...form, [p]: { ...form[p], r: e.target.value } })}
                />
              </td>
              <td>
                <TextInput
                  inputMode="decimal"
                  aria-label={`${p} resolution hours`}
                  value={form[p].s}
                  onChange={(e) => setSla({ ...form, [p]: { ...form[p], s: e.target.value } })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field label="Residents can reopen a resolved complaint for (days)">
        <TextInput
          inputMode="numeric"
          value={days ?? String(cur.reopen_window_days)}
          onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      <Field
        label="Close a fixed complaint automatically after (days)"
        hint="(leave empty to wait for the resident)"
      >
        <TextInput
          inputMode="numeric"
          placeholder="Off"
          value={autoCloseValue}
          onChange={(e) => setAutoClose(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div>
        <Button onClick={save} disabled={busy}>
          {busy ? <Spinner /> : 'Save'}
        </Button>
      </div>
    </Card>
  );
}

function Categories() {
  const { societyId } = useAdmin();
  const list = useApi(
    () => api.get<Category[]>('/admin/complaint-categories', societyId),
    [societyId],
  );
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      setName('');
      void list.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    }
  }
  return (
    <Card className="stack">
      <h2>Complaint categories</h2>
      {list.loading && <Spinner />}
      <ul className="list">
        {(list.data ?? []).map((c) => (
          <li key={c.id} className="row between">
            <span>
              {c.name} {!c.is_active && <Badge>Hidden</Badge>}
            </span>
            <Button
              small
              variant="secondary"
              onClick={() =>
                act(() =>
                  api.patch(
                    `/admin/complaint-categories/${c.id}`,
                    { is_active: !c.is_active },
                    societyId,
                  ),
                )
              }
            >
              {c.is_active ? 'Hide' : 'Show'}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length >= 2)
            void act(() =>
              api.post('/admin/complaint-categories', { name: name.trim() }, societyId),
            );
        }}
      >
        <TextInput
          placeholder="New category name"
          aria-label="New category name"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          style={{ flex: 1 }}
        />
        <Button type="submit" small disabled={name.trim().length < 2}>
          Add
        </Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}

function AuditLog() {
  const { societyId } = useAdmin();
  const log = useApi(
    () => api.page<AuditRow>('/admin/audit-logs?limit=30', societyId),
    [societyId],
  );
  return (
    <Card className="stack">
      <h2>Recent activity</h2>
      {log.loading && <Spinner />}
      {log.error && <Notice tone="error">{log.error.message}</Notice>}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
            </tr>
          </thead>
          <tbody>
            {(log.data?.items ?? []).map((r) => (
              <tr key={r.id}>
                <td>{formatDateTime(r.created_at)}</td>
                <td>{r.actor}</td>
                <td>{r.action.replace(/_/g, ' ').toLowerCase()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
