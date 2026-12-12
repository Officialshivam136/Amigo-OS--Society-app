'use client';

import { useState } from 'react';
import { Badge, Button, Card, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, LogoutButton, api, useApi } from '@amigo/web-core/client';
import { LanguageCard, YourDataCard } from '@amigo/web-core/account';
import { useActiveMembership } from '@amigo/web-core/complaints';
import { Stars, type ProviderSelf } from '@amigo/web-core/services';
import { InstallPanel } from '@amigo/web-core/install';
import { useT } from '@amigo/web-core/i18n';

export function ProfileView() {
  const t = useT();
  const { me, societyId, current } = useActiveMembership(['PROVIDER']);
  const profile = useApi(
    () => (societyId ? api.get<ProviderSelf>('/provider/me', societyId) : Promise.resolve(null)),
    [societyId],
  );
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me.loading || profile.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (!societyId) {
    return (
      <div className="page stack">
        <h1>{t('Profile')}</h1>
        <Notice tone="info">
          {t(
            'Your account is not linked to a society yet. Ask the society office to add you as a provider using this mobile number.',
          )}
        </Notice>
        <LanguageCard />
        <YourDataCard />
        <div className="profile-logout">
          <LogoutButton />
        </div>
      </div>
    );
  }
  if (profile.error)
    return (
      <div className="page stack">
        <Notice tone="error">{profile.error.message}</Notice>
        <div className="profile-logout">
          <LogoutButton />
        </div>
      </div>
    );
  const p = profile.data;
  if (!p) return null;
  const ready = p.verification_status === 'VERIFIED' && p.active_status === 'ACTIVE';

  async function setAvailable(is_available: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api.patch(
        '/provider/availability',
        { is_available, ...(note?.trim() ? { note: note.trim() } : {}) },
        societyId,
      );
      void profile.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not update. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page stack">
      <div className="profile-head">
        <span className="profile-initials" aria-hidden="true">
          {initials(p.business_name)}
        </span>
        <div>
          <h1>{p.business_name}</h1>
          <p className="muted">{current?.society.name}</p>
        </div>
      </div>

      {p.verification_status === 'PENDING' && (
        <Notice tone="warn">
          {t(
            'The society office has not verified you yet. You will start receiving jobs once they do.',
          )}
        </Notice>
      )}
      {p.verification_status === 'REJECTED' && (
        <Notice tone="error">
          The society office could not verify you
          {p.verification_note ? `: ${p.verification_note}` : '.'} Please speak to them.
        </Notice>
      )}
      {p.verification_status === 'VERIFIED' && p.active_status === 'INACTIVE' && (
        <Notice tone="warn">
          {t('Your account is inactive. The society office can turn it back on.')}
        </Notice>
      )}

      <Card className="stack">
        <h2>{t('Taking new jobs?')}</h2>
        <div className="row between">
          <span>
            {p.is_available ? (
              <Badge tone="ok">{t('Yes, taking jobs')}</Badge>
            ) : (
              <Badge tone="warn">{t('Not right now')}</Badge>
            )}
          </span>
          <Button
            variant="secondary"
            small
            disabled={busy || !ready}
            onClick={() => setAvailable(!p.is_available)}
          >
            {busy ? <Spinner /> : p.is_available ? 'Pause new jobs' : 'Take jobs again'}
          </Button>
        </div>
        <Field label={t('Note for the office')} hint={t('(optional, e.g. away until Monday)')}>
          <TextInput
            value={note ?? p.availability_note ?? ''}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <p className="muted">
          {t(
            'While paused, the office and residents cannot give you new jobs. Jobs you already hold are not affected.',
          )}
        </p>
      </Card>

      <Card className="stack">
        <h2>{t('Your record here')}</h2>
        <dl className="kv">
          <dt>{t('Contact')}</dt>
          <dd>{p.contact_name}</dd>
          <dt>{t('Works in')}</dt>
          <dd>{p.coverage_note ?? <span className="muted">{t('Not set')}</span>}</dd>
          <dt>{t('Services')}</dt>
          <dd>{p.categories.map((c) => c.name).join(', ')}</dd>
          <dt>{t('Open jobs')}</dt>
          <dd>{p.jobs_open}</dd>
          <dt>{t('Jobs done')}</dt>
          <dd>{p.jobs_completed}</dd>
          <dt>{t('Rating')}</dt>
          <dd>
            <Stars value={p.rating_average} />
            {p.rating_count > 0 ? ` (${p.rating_count})` : ''}
          </dd>
        </dl>
      </Card>
      <InstallPanel appName="Amigo Jobs" className="card stack" />
      <LanguageCard />
      <YourDataCard />
      <div className="profile-logout">
        <LogoutButton />
      </div>
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0];
  if (!first) return '?';
  return (first + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
