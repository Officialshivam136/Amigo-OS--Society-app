'use client';

import Link from 'next/link';
import { Card, Notice, Select, Spinner } from '@amigo/ui';
import { LogoutButton, TextSizeControl } from '@amigo/web-core/client';
import { LanguageCard, YourDataCard } from '@amigo/web-core/account';
import { useActiveMembership } from '@amigo/web-core/complaints';
import { PhoneAlerts } from '@amigo/web-core/push';
import { InstallPanel } from '@amigo/web-core/install';
import { useT } from '@amigo/web-core/i18n';

export function ProfileView() {
  const t = useT();
  const { me, entries, current, choose } = useActiveMembership(['RESIDENT']);
  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (me.error)
    return (
      <div className="page">
        <Notice tone="error">{me.error.message}</Notice>
      </div>
    );
  const user = me.data!.user;
  const flat = current?.membership.flat;

  return (
    <div className="page stack">
      <div className="profile-head">
        <span className="profile-initials" aria-hidden="true">
          {initials(user.name)}
        </span>
        <div>
          <h1>{user.name ?? 'Your profile'}</h1>
          {flat && (
            <p className="muted">
              {t('{building}, flat {flat}', {
                building: flat.building.name,
                flat: flat.flat_number,
              })}
            </p>
          )}
        </div>
      </div>
      <Card className="stack">
        <dl className="kv">
          <dt>{t('Mobile')}</dt>
          <dd>{user.mobile}</dd>
          {current && (
            <>
              <dt>{t('Society')}</dt>
              <dd>{current.society.name}</dd>
            </>
          )}
          {flat && (
            <>
              <dt>{t('Home')}</dt>
              <dd>
                {t('{building}, flat {flat}', {
                  building: flat.building.name,
                  flat: flat.flat_number,
                })}
              </dd>
            </>
          )}
          {current?.membership.relationship && (
            <>
              <dt>{t('You are')}</dt>
              <dd>{current.membership.relationship.replace('_', ' ').toLowerCase()}</dd>
            </>
          )}
        </dl>
      </Card>
      {entries.length > 1 && (
        <Select
          aria-label={t('Society')}
          value={current?.society.id}
          onChange={(e) => choose(e.target.value)}
        >
          {entries.map((e) => (
            <option key={e.society.id} value={e.society.id}>
              {e.society.name}
            </option>
          ))}
        </Select>
      )}
      <PhoneAlerts />
      <InstallPanel appName="Amigo" className="card stack" />
      <Card className="stack">
        <h2>{t('Text size')}</h2>
        <p className="muted">
          {t('Make the writing bigger everywhere in the app, on this phone.')}
        </p>
        <TextSizeControl />
      </Card>
      <LanguageCard />
      <YourDataCard />
      <Link href="/join">{t('Join another society')}</Link>
      <div className="profile-logout">
        <LogoutButton />
      </div>
    </div>
  );
}

function initials(name: string | null) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
