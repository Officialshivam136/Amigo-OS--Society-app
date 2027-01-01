'use client';

import Link from 'next/link';
import { Badge, Notice, Spinner } from '@amigo/ui';
import { Illustration } from '@amigo/web-core/graphics';
import { api, useApi } from '@amigo/web-core/client';
import { useActiveMembership } from '@amigo/web-core/complaints';
import { BackLink } from '@amigo/web-core/screens';
import { useT } from '@amigo/web-core/i18n';

export interface SocietyNotice {
  id: string;
  title: string;
  body: string;
  important: boolean;
  posted_by: string;
  expires_at: string | null;
  is_live: boolean;
  created_at: string;
}

const posted = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });

function NoticeRow({ n }: { n: SocietyNotice }) {
  const t = useT();
  return (
    <Link
      href={`/notices/${n.id}`}
      className={n.important ? 'list-item notice-row important' : 'list-item notice-row'}
    >
      <span className="row-head">
        <span className="title">{n.title}</span>
        {n.important && <Badge tone="warn">{t('Important')}</Badge>}
      </span>
      <span className="row-sub notice-preview">{n.body}</span>
      <span className="row-ref">
        {t('From {name}', { name: n.posted_by })}, {posted(n.created_at)}
      </span>
    </Link>
  );
}

/** Up to three current notices on the home screen. Hidden when there are none. */
export function HomeNotices({ societyId }: { societyId: string }) {
  const t = useT();
  const list = useApi(
    () => api.page<SocietyNotice>('/announcements?limit=3', societyId),
    [societyId],
  );
  if (!list.data || list.data.items.length === 0) return null;
  const items = list.data.items.slice(0, 3);
  return (
    <section className="stack" aria-labelledby="notices">
      <div className="row between">
        <h2 id="notices">{t('Notices from your society')}</h2>
        <Link href="/notices">{t('See all')}</Link>
      </div>
      <ul className="list">
        {items.map((n) => (
          <li key={n.id}>
            <NoticeRow n={n} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function NoticeBoard() {
  const t = useT();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const list = useApi(
    async () => (societyId ? api.page<SocietyNotice>('/announcements?limit=50', societyId) : null),
    [societyId],
  );
  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  return (
    <div className="page stack">
      <h1>{t('Notices')}</h1>
      <p className="muted" style={{ margin: 0 }}>
        {t('News from your society office: water cuts, repairs, meetings and events.')}
      </p>
      {list.loading && <Spinner />}
      {list.error && <Notice tone="error">{list.error.message}</Notice>}
      {list.data && list.data.items.length === 0 && (
        <div className="empty">
          <Illustration name="notices" />
          <p>{t('No notices right now. When the office posts one, you get an alert.')}</p>
        </div>
      )}
      <ul className="list">
        {(list.data?.items ?? []).map((n) => (
          <li key={n.id}>
            <NoticeRow n={n} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NoticeDetail({ id }: { id: string }) {
  const t = useT();
  const { societyId } = useActiveMembership(['RESIDENT']);
  const n = useApi(
    async () => (societyId ? api.get<SocietyNotice>(`/announcements/${id}`, societyId) : null),
    [societyId, id],
  );
  return (
    <div className="page stack">
      <BackLink href="/notices">{t('All notices')}</BackLink>
      {n.loading && <Spinner />}
      {n.error && (
        <Notice tone="info">
          {n.error.status === 404
            ? 'This notice has been taken down by the society office.'
            : n.error.message}
        </Notice>
      )}
      {n.data && (
        <article className="card notice-full stack">
          {n.data.important && (
            <div>
              <Badge tone="warn">{t('Important')}</Badge>
            </div>
          )}
          <h1 style={{ margin: 0 }}>{n.data.title}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {t('From {name}', { name: n.data.posted_by })}, {posted(n.data.created_at)}
          </p>
          <p className="notice-text">{n.data.body}</p>
          {!n.data.is_live && <p className="muted">{t('This notice has ended.')}</p>}
        </article>
      )}
    </div>
  );
}
