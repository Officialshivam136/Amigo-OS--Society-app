'use client';

import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, authApi } from './client';
import { LanguageSwitch, useT } from './i18n';

/** Language chooser as a profile card. */
export function LanguageCard() {
  const t = useT();
  return (
    <Card className="stack">
      <h2>{t('Language')}</h2>
      <p className="muted">{t('Choose the language the app is shown in, on this phone.')}</p>
      <LanguageSwitch />
    </Card>
  );
}

/** Download everything we hold about the signed-in person, or delete the account. */
export function YourDataCard() {
  const t = useT();
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [word, setWord] = useState('');

  async function download() {
    setBusy('export');
    setError(null);
    setDone(null);
    try {
      const data = await api.get<unknown>('/auth/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'amigo-my-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDone(t('Your data was downloaded to this phone.'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Please try again.'));
    } finally {
      setBusy(null);
    }
  }

  async function remove(e: FormEvent) {
    e.preventDefault();
    if (word !== 'DELETE') return;
    setBusy('delete');
    setError(null);
    try {
      await api.post('/auth/me/delete', { confirm: 'DELETE' });
      await authApi.logout().catch(() => null);
      window.location.assign('/login');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t('Something went wrong. Please try again.'),
      );
      setBusy(null);
    }
  }

  return (
    <Card className="stack">
      <h2>{t('Your data')}</h2>
      <p className="muted">
        {t('Download a copy of what Amigo holds about you, or delete your account.')}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="ok">{done}</Notice>}
      <Button variant="secondary" small disabled={busy !== null} onClick={download}>
        {busy === 'export' ? <Spinner /> : t('Download my data')}
      </Button>
      {!confirming ? (
        <Button variant="danger" small onClick={() => setConfirming(true)}>
          {t('Delete my account')}
        </Button>
      ) : (
        <form className="stack" onSubmit={remove} noValidate>
          <Notice tone="warn">
            {t(
              'This signs you out everywhere and removes your name, mobile number, vehicles and alerts. Reports and bookings you made stay with your society as “Deleted user”. This cannot be undone.',
            )}
          </Notice>
          <Field label={t('Type DELETE to confirm')}>
            <TextInput
              className="input"
              value={word}
              onChange={(e) => setWord(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              aria-label={t('Type DELETE to confirm')}
            />
          </Field>
          <div className="row">
            <Button
              type="submit"
              variant="danger"
              small
              disabled={word !== 'DELETE' || busy !== null}
            >
              {busy === 'delete' ? <Spinner /> : t('Delete my account for good')}
            </Button>
            <Button
              type="button"
              variant="link"
              onClick={() => {
                setConfirming(false);
                setWord('');
                setError(null);
              }}
            >
              {t('Keep my account')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
