'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import { useAdmin } from './admin-shell';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  important: boolean;
  posted_by: string;
  expires_at: string | null;
  withdrawn_at: string | null;
  is_live: boolean;
  created_at: string;
  updated_at: string;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

/** The end of the chosen local day, as an instant the API stores. */
const endOfDay = (day: string) => new Date(`${day}T23:59:59`).toISOString();
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localDay(d.toISOString());
};

interface Draft {
  title: string;
  body: string;
  important: boolean;
  until: string;
}
const EMPTY: Draft = { title: '', body: '', important: false, until: '' };

export function AnnouncementsAdmin() {
  const { societyId, isAdmin } = useAdmin();
  const [items, setItems] = useState<Announcement[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const p = new URLSearchParams({ limit: '20' });
        if (after) p.set('cursor', after);
        const page = await api.page<Announcement>(`/admin/announcements?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load notices.');
      } finally {
        setLoading(false);
      }
    },
    [societyId],
  );
  useEffect(() => {
    if (isAdmin) void load();
  }, [load, isAdmin]);

  if (!isAdmin) return <Notice tone="warn">Only society administrators can post notices.</Notice>;

  const replace = (a: Announcement) => setItems((cur) => cur.map((x) => (x.id === a.id ? a : x)));

  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <div>
        <h1>Notice board</h1>
        <p className="muted" style={{ margin: 0 }}>
          Tell everyone in the society about water cuts, maintenance, meetings and events. Every
          resident gets an alert and sees the notice on their home screen.
        </p>
      </div>

      <section className="panel" aria-labelledby="new-notice">
        <div className="panel-head">
          <h2 id="new-notice">Post a notice</h2>
        </div>
        <NoticeForm
          submitLabel="Post notice"
          onSubmit={async (d) => {
            const res = await api.post<Announcement & { notified: number }>(
              '/admin/announcements',
              {
                title: d.title,
                body: d.body,
                important: d.important,
                ...(d.until ? { expires_at: endOfDay(d.until) } : {}),
              },
              societyId,
            );
            setItems((cur) => [res, ...cur]);
            setDone(
              res.notified === 0
                ? 'Notice posted. There are no residents to alert yet.'
                : `Notice posted. ${res.notified} ${res.notified === 1 ? 'resident was' : 'residents were'} alerted.`,
            );
          }}
        />
        {done && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="ok">{done}</Notice>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="all-notices">
        <div className="panel-head">
          <h2 id="all-notices">All notices</h2>
          {loading && <Spinner />}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {!loading && !error && items.length === 0 && (
          <p className="muted">No notices yet. The first one you post appears here.</p>
        )}
        <ul className="notice-list">
          {items.map((a) => (
            <li key={a.id} className={a.is_live ? undefined : 'ended'}>
              {editing === a.id ? (
                <NoticeForm
                  initial={{
                    title: a.title,
                    body: a.body,
                    important: a.important,
                    until: a.expires_at ? localDay(a.expires_at) : '',
                  }}
                  submitLabel="Save changes"
                  note="Saving does not send another alert."
                  onCancel={() => setEditing(null)}
                  onSubmit={async (d) => {
                    const res = await api.patch<Announcement>(
                      `/admin/announcements/${a.id}`,
                      {
                        title: d.title,
                        body: d.body,
                        important: d.important,
                        expires_at: d.until ? endOfDay(d.until) : null,
                      },
                      societyId,
                    );
                    replace(res);
                    setEditing(null);
                  }}
                />
              ) : (
                <NoticeItem
                  a={a}
                  onEdit={() => setEditing(a.id)}
                  onWithdraw={async () => {
                    if (
                      !window.confirm(
                        `Take down "${a.title}"? Residents will no longer see it. This cannot be undone.`,
                      )
                    )
                      return;
                    try {
                      replace(
                        await api.post<Announcement>(
                          `/admin/announcements/${a.id}/withdraw`,
                          {},
                          societyId,
                        ),
                      );
                    } catch (e) {
                      setError(e instanceof ApiError ? e.message : 'Could not take it down.');
                    }
                  }}
                />
              )}
            </li>
          ))}
        </ul>
        {!loading && cursor && (
          <Button variant="secondary" onClick={() => load(cursor)}>
            Show older
          </Button>
        )}
      </section>
    </div>
  );
}

function NoticeItem({
  a,
  onEdit,
  onWithdraw,
}: {
  a: Announcement;
  onEdit: () => void;
  onWithdraw: () => void;
}) {
  const status = a.withdrawn_at ? (
    <Badge>Taken down</Badge>
  ) : !a.is_live ? (
    <Badge>Ended</Badge>
  ) : a.important ? (
    <Badge tone="warn">Important, shown first</Badge>
  ) : (
    <Badge tone="ok">Showing</Badge>
  );
  return (
    <article>
      <div className="notice-item-head">
        <h3>{a.title}</h3>
        {status}
      </div>
      <p className="notice-body">{a.body}</p>
      <p className="muted small-text">
        Posted by {a.posted_by} on {when(a.created_at)}
        {a.updated_at !== a.created_at && !a.withdrawn_at && ', edited'}
        {a.withdrawn_at && `. Taken down ${when(a.withdrawn_at)}`}
        {!a.withdrawn_at &&
          a.expires_at &&
          (a.is_live ? `. Shows until ${dayOf(a.expires_at)}` : `. Ended ${dayOf(a.expires_at)}`)}
      </p>
      {!a.withdrawn_at && (
        <div className="row" style={{ gap: 8 }}>
          <Button variant="secondary" small onClick={onEdit}>
            Edit
          </Button>
          <Button variant="secondary" small onClick={onWithdraw}>
            Take down
          </Button>
        </div>
      )}
    </article>
  );
}

function NoticeForm({
  initial = EMPTY,
  submitLabel,
  note,
  onSubmit,
  onCancel,
}: {
  initial?: Draft;
  submitLabel: string;
  note?: string;
  onSubmit: (d: Draft) => Promise<void>;
  onCancel?: () => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit({ ...d, title: d.title.trim(), body: d.body.trim() });
          if (!onCancel) setD(EMPTY);
        } catch (err) {
          setError(err instanceof ApiError ? err.message : 'Could not save the notice.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Heading" hint="Short, for example: Water supply off on Sunday">
        <TextInput
          value={d.title}
          onChange={(e) => setD({ ...d, title: e.target.value })}
          minLength={3}
          maxLength={120}
          required
        />
      </Field>
      <Field label="Message">
        <textarea
          className="input"
          rows={4}
          value={d.body}
          onChange={(e) => setD({ ...d, body: e.target.value })}
          maxLength={4000}
          required
        />
      </Field>
      <div className="row" style={{ gap: 20, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Field label="Show until" hint="Optional. Leave empty to show it until you take it down.">
          <TextInput
            type="date"
            value={d.until}
            min={tomorrow()}
            onChange={(e) => setD({ ...d, until: e.target.value })}
          />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={d.important}
            onChange={(e) => setD({ ...d, important: e.target.checked })}
          />{' '}
          Important: keep it at the top
        </label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {note && (
        <p className="muted small-text" style={{ margin: 0 }}>
          {note}
        </p>
      )}
      <div className="row" style={{ gap: 8 }}>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving' : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
