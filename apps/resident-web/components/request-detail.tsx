'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, Field, Notice, Spinner } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import {
  AddEvidence,
  AttachmentGallery,
  CommentForm,
  Comments,
  LOCATION_LABEL,
  PriorityBadge,
  StatusBadge,
  Timeline,
  formatDateTime,
  useActiveMembership,
  type ComplaintDetail,
} from '@amigo/web-core/complaints';
import { BackLink } from '@amigo/web-core/screens';
import { useT } from '@amigo/web-core/i18n';

function useAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, clear: () => setError(null) };
}

export function RequestDetail({ id }: { id: string }) {
  const t = useT();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const detail = useApi(
    () =>
      societyId ? api.get<ComplaintDetail>(`/complaints/${id}`, societyId) : Promise.resolve(null),
    [societyId, id],
  );
  const act = useAction(() => void detail.reload());
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');

  if (me.loading || detail.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (detail.error) {
    return (
      <div className="page stack">
        <Notice tone="error">
          {detail.error.status === 404 ? 'We could not find that request.' : detail.error.message}
        </Notice>
        <Link className="btn secondary block" href="/requests">
          {t('Back to my requests')}
        </Link>
      </div>
    );
  }
  const c = detail.data;
  if (!c || !societyId) return null;
  const a = c.allowed;

  return (
    <div className="page stack">
      <BackLink href="/requests">{t('My requests')}</BackLink>
      <div>
        <h1>{c.title}</h1>
        <div className="meta">
          <StatusBadge status={c.status} />
          <PriorityBadge priority={c.priority} />
          <span className="muted">{c.complaint_number}</span>
        </div>
      </div>

      {c.status === 'RESOLVED' && (
        <Card className="stack">
          <h2>{t('Is the problem fixed?')}</h2>
          <p>
            {t('Your society office marked this as resolved')}
            {c.reopen_deadline && a.can_reopen
              ? `. You can reopen it until ${formatDateTime(c.reopen_deadline)}`
              : ''}
            .
          </p>
          {act.error && <Notice tone="error">{act.error}</Notice>}
          {!reopening ? (
            <div className="row">
              {a.can_confirm && (
                <Button
                  disabled={act.busy}
                  onClick={() =>
                    act.run(() => api.post(`/complaints/${c.id}/confirm`, {}, societyId))
                  }
                >
                  {act.busy ? <Spinner /> : 'Yes, it is fixed'}
                </Button>
              )}
              {a.can_reopen && (
                <Button variant="secondary" disabled={act.busy} onClick={() => setReopening(true)}>
                  {t('No, reopen it')}
                </Button>
              )}
            </div>
          ) : (
            <div className="stack">
              <Field label={t('What is still wrong?')}>
                <textarea
                  className="input"
                  rows={3}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <div className="row">
                <Button
                  disabled={act.busy || reason.trim().length < 3}
                  onClick={() =>
                    act.run(async () => {
                      await api.post(
                        `/complaints/${c.id}/reopen`,
                        { reason: reason.trim() },
                        societyId,
                      );
                      setReopening(false);
                      setReason('');
                    })
                  }
                >
                  {act.busy ? <Spinner /> : 'Reopen'}
                </Button>
                <Button variant="secondary" onClick={() => setReopening(false)}>
                  {t('Cancel')}
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {a.can_give_feedback && (
        <Card className="stack">
          <h2>{t('How was the service?')}</h2>
          <div className="stars" role="group" aria-label={t('Rating')}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`${n} star${n > 1 ? 's' : ''}`}
                aria-pressed={rating >= n}
                onClick={() => setRating(n)}
              >
                ★
              </button>
            ))}
          </div>
          <textarea
            className="input"
            rows={2}
            maxLength={500}
            placeholder={t('Anything to add? (optional)')}
            aria-label={t('Comment')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          {act.error && <Notice tone="error">{act.error}</Notice>}
          <Button
            disabled={!rating || act.busy}
            onClick={() =>
              act.run(() =>
                api.post(
                  `/complaints/${c.id}/feedback`,
                  { rating, ...(comment.trim() ? { comment: comment.trim() } : {}) },
                  societyId,
                ),
              )
            }
          >
            {act.busy ? <Spinner /> : 'Submit rating'}
          </Button>
        </Card>
      )}
      {c.feedback && (
        <Notice tone="ok">
          {t('You rated this')} {'★'.repeat(c.feedback.rating)}
          {'☆'.repeat(5 - c.feedback.rating)}. {t('Thank you.')}
        </Notice>
      )}

      <Card className="stack">
        <h2>{t('Details')}</h2>
        <p>{c.description}</p>
        <dl className="kv">
          <dt>{t('Category')}</dt>
          <dd>{c.category.name}</dd>
          <dt>{t('Where')}</dt>
          <dd>
            {t(LOCATION_LABEL[c.location_type] ?? c.location_type)}
            {c.location_reference ? ` · ${c.location_reference}` : ''}
          </dd>
          <dt>{t('Reported')}</dt>
          <dd>{formatDateTime(c.created_at)}</dd>
          {c.assignee && (
            <>
              <dt>{t('Handled by')}</dt>
              <dd>
                {c.assignee.name} {t('(society staff)')}
              </dd>
            </>
          )}
          {c.due_at &&
            c.status !== 'CLOSED' &&
            c.status !== 'RESOLVED' &&
            c.status !== 'REJECTED' && (
              <>
                <dt>{t('Target')}</dt>
                <dd>{formatDateTime(c.due_at)}</dd>
              </>
            )}
        </dl>
        <AttachmentGallery attachments={c.attachments} societyId={societyId} />
        {a.can_add_attachments && (
          <details>
            <summary>{t('Add more photos or a video')}</summary>
            <div style={{ marginTop: 8 }}>
              <AddEvidence
                societyId={societyId}
                complaintId={c.id}
                onAdded={() => void detail.reload()}
              />
            </div>
          </details>
        )}
      </Card>

      <Card className="stack">
        <h2>{t('Progress')}</h2>
        <Timeline history={c.history} />
      </Card>

      <Card className="stack">
        <h2>{t('Messages')}</h2>
        <Comments comments={c.comments} />
        {a.can_comment ? (
          <CommentForm
            societyId={societyId}
            complaintId={c.id}
            allowInternal={false}
            onSent={() => void detail.reload()}
          />
        ) : (
          <p className="muted">
            {t('This request is closed. To report something new,')}{' '}
            <Link href="/report">{t('start a new report')}</Link>.
          </p>
        )}
      </Card>
    </div>
  );
}
