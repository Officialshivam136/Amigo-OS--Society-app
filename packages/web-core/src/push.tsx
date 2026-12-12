'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Notice, Spinner } from '@amigo/ui';
import { ApiError, api } from './client';
import { useT } from './i18n';

interface PushConfig {
  push_enabled: boolean;
  vapid_public_key: string | null;
}
interface Preference {
  category: string;
  label: string;
  push_enabled: boolean;
}

type State =
  | { kind: 'loading' }
  | { kind: 'unavailable'; reason: string }
  | { kind: 'blocked' }
  | { kind: 'off' }
  | { kind: 'on'; endpoint: string };

/** The browser wants the VAPID key as bytes, not text. */
function keyToBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const supported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

/** Turns phone alerts on or off for THIS browser, and lets the person pick which kinds they want. */
/** `about` finishes the sentence "when something changes on …", e.g. "your jobs" for providers. */
export function PhoneAlerts({ about = 'your requests' }: { about?: string } = {}) {
  const t = useT();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [config, setConfig] = useState<PushConfig | null>(null);
  const [prefs, setPrefs] = useState<Preference[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const cfg = await api.get<PushConfig>('/devices/config');
      setConfig(cfg);
      if (!cfg.push_enabled || !cfg.vapid_public_key) {
        return setState({
          kind: 'unavailable',
          reason: 'Phone alerts are not switched on for this service yet.',
        });
      }
      if (!supported()) {
        return setState({
          kind: 'unavailable',
          reason:
            'This browser cannot show phone alerts. On iPhone, add this app to your Home Screen first, then open it from there.',
        });
      }
      if (Notification.permission === 'denied') return setState({ kind: 'blocked' });
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setState(
        sub && Notification.permission === 'granted'
          ? { kind: 'on', endpoint: sub.endpoint }
          : { kind: 'off' },
      );
      setPrefs(await api.get<Preference[]>('/notification-preferences'));
    } catch (e) {
      setState({
        kind: 'unavailable',
        reason: e instanceof ApiError ? e.message : 'Could not check phone alerts.',
      });
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function enable() {
    if (!config?.vapid_public_key) return;
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? { kind: 'blocked' } : { kind: 'off' });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyToBytes(config.vapid_public_key),
        }));
      await api.post('/devices/register', { subscription: sub.toJSON() });
      await refresh();
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'Could not turn on phone alerts. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/proxy/devices', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'x-amigo-csrf': '1' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      await refresh();
    } catch {
      setError('Could not turn off phone alerts. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(p: Preference) {
    setPrefs((cur) =>
      cur.map((x) => (x.category === p.category ? { ...x, push_enabled: !p.push_enabled } : x)),
    );
    try {
      const body = JSON.stringify({ category: p.category, push_enabled: !p.push_enabled });
      const res = await fetch('/api/proxy/notification-preferences', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-amigo-csrf': '1' },
        body,
      });
      if (!res.ok) throw new Error();
    } catch {
      setPrefs((cur) =>
        cur.map((x) => (x.category === p.category ? { ...x, push_enabled: p.push_enabled } : x)),
      );
      setError('Could not save that choice. Please try again.');
    }
  }

  return (
    <Card className="stack">
      <h2>{t('Phone alerts')}</h2>
      {state.kind === 'loading' && <Spinner />}
      {state.kind === 'unavailable' && <p className="muted">{state.reason}</p>}
      {state.kind === 'blocked' && (
        <Notice tone="warn">
          {t(
            "Alerts are blocked for this site. Allow notifications in your browser's site settings, then come back here.",
          )}
        </Notice>
      )}
      {state.kind === 'off' && (
        <>
          <p className="muted">
            {t('Get a notification on this phone when something changes on {about}.', { about })}
          </p>
          <div>
            <Button onClick={enable} disabled={busy}>
              {busy ? <Spinner /> : 'Turn on phone alerts'}
            </Button>
          </div>
        </>
      )}
      {state.kind === 'on' && (
        <>
          <Notice tone="ok">{t('Phone alerts are on for this device.')}</Notice>
          {prefs.map((p) => (
            <label key={p.category} className="check">
              <input type="checkbox" checked={p.push_enabled} onChange={() => toggle(p)} />{' '}
              {p.label}
            </label>
          ))}
          <div>
            <Button variant="secondary" small onClick={disable} disabled={busy}>
              {t('Turn off on this device')}
            </Button>
          </div>
        </>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}
