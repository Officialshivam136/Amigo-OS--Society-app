'use client';

import Link from 'next/link';
import { Card, Notice, Select, Spinner } from '@amigo/ui';
import { LogoutButton, TextSizeControl } from '@amigo/web-core/client';
import { useActiveMembership } from '@amigo/web-core/complaints';
import { PhoneAlerts } from '@amigo/web-core/push';
import { InstallPanel } from '@amigo/web-core/install';

export function ProfileView() {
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
              {flat.building.name}, flat {flat.flat_number}
            </p>
          )}
        </div>
      </div>
      <Card className="stack">
        <dl className="kv">
          <dt>Mobile</dt>
          <dd>{user.mobile}</dd>
          {current && (
            <>
              <dt>Society</dt>
              <dd>{current.society.name}</dd>
            </>
          )}
          {flat && (
            <>
              <dt>Home</dt>
              <dd>
                {flat.building.name}, flat {flat.flat_number}
              </dd>
            </>
          )}
          {current?.membership.relationship && (
            <>
              <dt>You are</dt>
              <dd>{current.membership.relationship.replace('_', ' ').toLowerCase()}</dd>
            </>
          )}
        </dl>
      </Card>
      {entries.length > 1 && (
        <Select
          aria-label="Society"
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
        <h2>Text size</h2>
        <p className="muted">Make the writing bigger everywhere in the app, on this phone.</p>
        <TextSizeControl />
      </Card>
      <Link href="/join">Join another society</Link>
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
