'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PARKING_STATUS_LABEL } from '@amigo/shared';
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
import { ParkingStatusBadge, type ParkingReportDetail } from '@amigo/web-core/parking';
import { BackLink } from '@amigo/web-core/screens';
import { useT } from '@amigo/web-core/i18n';

export function ParkingReportDetailView({ id }: { id: string }) {
  const t = useT();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const detail = useApi(
    () =>
      societyId
        ? api.get<ParkingReportDetail>(`/parking-reports/${id}`, societyId)
        : Promise.resolve(null),
    [societyId, id],
  );
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(status: 'CLOSED' | 'IN_PROGRESS', why?: string) {
    setBusy(true);
    setError(null);
    try {
      await api.patch(
        `/parking-reports/${id}/status`,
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
          {detail.error.status === 404 ? 'We could not find that report.' : detail.error.message}
        </Notice>
        <Link className="btn secondary block" href="/parking">
          {t('Back to parking')}
        </Link>
      </div>
    );
  }
  const r = detail.data;
  if (!r || !societyId) return null;
  const a = r.allowed;
  const canClose = a.transitions.some((t) => t.to === 'CLOSED');
  const canSendBack = a.transitions.some((t) => t.to === 'IN_PROGRESS');

  return (
    <div className="page stack">
      <BackLink href="/parking">{t('Parking')}</BackLink>
      <div>
        <h1>{r.category_label}</h1>
        <div className="meta">
          <ParkingStatusBadge status={r.status} />
          <span className="muted">{r.report_number}</span>
        </div>
      </div>

      {r.status === 'RESOLVED' && (
        <Card className="stack">
          <h2>{t('Has it been sorted out?')}</h2>
          {r.findings && (
            <p>
              <strong>{t('What security found:')}</strong> {r.findings}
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
                  {t('No, look again')}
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
                  onClick={() => change('IN_PROGRESS', reason.trim())}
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
      {r.status === 'REJECTED' && r.history.at(-1)?.reason && (
        <Notice tone="warn">
          {t('This report was not taken forward: {reason}', {
            reason: r.history.at(-1)?.reason ?? '',
          })}
        </Notice>
      )}

      <Card className="stack">
        <h2>{t('Details')}</h2>
        <p>{r.description}</p>
        <dl className="kv">
          <dt>{t('Where')}</dt>
          <dd>{r.location}</dd>
          {r.vehicle_registration && (
            <>
              <dt>{t('Vehicle')}</dt>
              <dd>{r.vehicle_registration}</dd>
            </>
          )}
          <dt>{t('Reported')}</dt>
          <dd>{formatDateTime(r.created_at)}</dd>
          {r.assignee && (
            <>
              <dt>{t('Handled by')}</dt>
              <dd>{r.assignee.name}</dd>
            </>
          )}
        </dl>
        <AttachmentGallery attachments={r.attachments} societyId={societyId} />
        {a.can_add_attachments && (
          <details>
            <summary>{t('Add more photos')}</summary>
            <div style={{ marginTop: 8 }}>
              <AddEvidence
                societyId={societyId}
                complaintId={r.id}
                resource="parking-reports"
                onAdded={() => void detail.reload()}
              />
            </div>
          </details>
        )}
      </Card>

      <Card className="stack">
        <h2>{t('Progress')}</h2>
        <Timeline history={r.history} labels={PARKING_STATUS_LABEL} />
      </Card>

      <Card className="stack">
        <h2>{t('Messages')}</h2>
        <Comments comments={r.comments} />
        {a.can_comment ? (
          <CommentForm
            societyId={societyId}
            complaintId={r.id}
            resource="parking-reports"
            allowInternal={false}
            onSent={() => void detail.reload()}
          />
        ) : (
          <p className="muted">
            {t('This report is closed. To report something new,')}{' '}
            <Link href="/parking/report">{t('start a new report')}</Link>.
          </p>
        )}
      </Card>
    </div>
  );
}
