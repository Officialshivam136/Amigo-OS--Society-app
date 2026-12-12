'use client';

import Link from 'next/link';
import { useState } from 'react';
import { NEIGHBOUR_STATUS_LABEL } from '@amigo/shared';
import { Button, Card, Field, Notice, Spinner } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import {
  AddEvidence,
  AttachmentGallery,
  CommentForm,
  Comments,
  Timeline,
  formatDateTime,
  useActiveMembership,
} from '@amigo/web-core/complaints';
import { NeighbourStatusBadge, type NeighbourCaseDetail } from '@amigo/web-core/neighbour';
import { BackLink } from '@amigo/web-core/screens';
import { useT } from '@amigo/web-core/i18n';

export function NeighbourDetailView({ id }: { id: string }) {
  const t = useT();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const detail = useApi(
    () =>
      societyId
        ? api.get<NeighbourCaseDetail>(`/neighbour-complaints/${id}`, societyId)
        : Promise.resolve(null),
    [societyId, id],
  );
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(status: 'CLOSED' | 'IN_MEDIATION', why?: string) {
    setBusy(true);
    setError(null);
    try {
      await api.patch(
        `/neighbour-complaints/${id}/status`,
        { status, ...(why ? { reason: why } : {}) },
        societyId,
      );
      setReopening(false);
      setReason('');
      void detail.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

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
          {detail.error.status === 404 ? 'We could not find that case.' : detail.error.message}
        </Notice>
        <Link className="btn secondary block" href="/neighbour">
          {t('Back to my private cases')}
        </Link>
      </div>
    );
  }
  const c = detail.data;
  if (!c || !societyId) return null;
  const a = c.allowed;
  const canClose = a.transitions.some((t) => t.to === 'CLOSED');
  const canSendBack = a.transitions.some((t) => t.to === 'IN_MEDIATION' && t.requires_reason);

  return (
    <div className="page stack">
      <BackLink href="/neighbour">{t('My private cases')}</BackLink>
      <div>
        <h1>{c.category_label}</h1>
        <div className="meta">
          <NeighbourStatusBadge status={c.status} />
          <span className="muted">{c.case_number}</span>
          {c.confidentiality === 'ANONYMOUS' && <span className="muted">{t('· anonymous')}</span>}
        </div>
      </div>

      {c.status === 'AWAITING_INFO' && (
        <Notice tone="warn">
          {t('The case handler needs more information from you. Please reply in Messages below.')}
        </Notice>
      )}

      {c.status === 'RESOLVED' && (
        <Card className="stack">
          <h2>{t('Has it been sorted out?')}</h2>
          {c.resolution && (
            <p>
              <strong>{t('Outcome recorded:')}</strong> {c.resolution}
            </p>
          )}
          {error && <Notice tone="error">{error}</Notice>}
          {!reopening ? (
            <div className="row">
              {canClose && (
                <Button disabled={busy} onClick={() => change('CLOSED')}>
                  {busy ? <Spinner /> : 'Yes, close it'}
                </Button>
              )}
              {canSendBack && (
                <Button variant="secondary" disabled={busy} onClick={() => setReopening(true)}>
                  {t('No, it is still happening')}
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
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => change('IN_MEDIATION', reason.trim())}
                >
                  {busy ? <Spinner /> : 'Send back'}
                </Button>
                <Button variant="secondary" onClick={() => setReopening(false)}>
                  {t('Cancel')}
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
      {c.status === 'REJECTED' && c.history.at(-1)?.reason && (
        <Notice tone="warn">
          {t('This was not taken forward: {reason}', { reason: c.history.at(-1)?.reason ?? '' })}
        </Notice>
      )}

      <Card className="stack">
        <h2>{t('Details')}</h2>
        <p>{c.description}</p>
        <dl className="kv">
          {c.subject_flat && (
            <>
              <dt>{t('Flat')}</dt>
              <dd>{c.subject_flat}</dd>
            </>
          )}
          {c.location_note && (
            <>
              <dt>{t('Where')}</dt>
              <dd>{c.location_note}</dd>
            </>
          )}
          <dt>{t('Raised')}</dt>
          <dd>{formatDateTime(c.created_at)}</dd>
          {c.assignee && (
            <>
              <dt>{t('Handled by')}</dt>
              <dd>{c.assignee.name}</dd>
            </>
          )}
        </dl>
        <AttachmentGallery
          attachments={c.attachments}
          societyId={societyId}
          urlPath={(attId) => `/neighbour-complaints/${c.id}/attachments/${attId}/url`}
        />
        {a.can_add_attachments && (
          <details>
            <summary>{t('Add more photos')}</summary>
            <div style={{ marginTop: 8 }}>
              <AddEvidence
                societyId={societyId}
                complaintId={c.id}
                resource="neighbour-complaints"
                onAdded={() => void detail.reload()}
              />
            </div>
          </details>
        )}
      </Card>

      <Card className="stack">
        <h2>{t('Progress')}</h2>
        <Timeline history={c.history} labels={NEIGHBOUR_STATUS_LABEL} />
      </Card>

      <Card className="stack">
        <h2>{t('Private messages')}</h2>
        <Comments comments={c.comments} />
        {a.can_comment ? (
          <CommentForm
            societyId={societyId}
            complaintId={c.id}
            resource="neighbour-complaints"
            allowInternal={false}
            onSent={() => void detail.reload()}
          />
        ) : (
          <p className="muted">
            {t('This case is closed. To raise something new,')}{' '}
            <Link href="/neighbour/new">{t('start a new one')}</Link>.
          </p>
        )}
      </Card>
    </div>
  );
}
