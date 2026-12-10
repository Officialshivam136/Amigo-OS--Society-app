'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PARKING_STATUS_LABEL } from '@amigo/shared';
import { Button, Card, Field, Notice, Select, Spinner } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import {
  AddEvidence,
  AttachmentGallery,
  CommentForm,
  Comments,
  Timeline,
  formatDateTime,
} from '@amigo/web-core/complaints';
import { ParkingStatusBadge, type ParkingReportDetail } from '@amigo/web-core/parking';
import { useAdmin } from './admin-shell';

interface Assignee {
  membership_id: string;
  name: string | null;
  role: string;
}

export function ParkingReportDetailView({ id }: { id: string }) {
  const { societyId, isAdmin } = useAdmin();
  const detail = useApi(
    () => api.get<ParkingReportDetail>(`/parking-reports/${id}`, societyId),
    [societyId, id],
  );
  const assignees = useApi(
    () =>
      isAdmin
        ? api.get<Assignee[]>('/admin/parking-assignees', societyId)
        : Promise.resolve([] as Assignee[]),
    [societyId, isAdmin],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assignee, setAssignee] = useState('');
  const [pending, setPending] = useState<{ to: string; label: string } | null>(null);
  const [reason, setReason] = useState('');

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await detail.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      void detail.reload(); // someone else may have changed it; show the current state
    } finally {
      setBusy(false);
    }
  }

  if (detail.loading && !detail.data) return <Spinner />;
  if (detail.error && !detail.data) {
    return (
      <div className="stack">
        <Notice tone="error">
          {detail.error.status === 404 ? 'Parking report not found.' : detail.error.message}
        </Notice>
        <Link href="/parking">← Parking</Link>
      </div>
    );
  }
  const r = detail.data!;
  const a = r.allowed;
  const findingsPrompt =
    pending?.to === 'RESOLVED'
      ? 'What did you find, and what was done? (the resident can see this)'
      : `Reason for “${pending?.label}” (the resident can see this)`;

  return (
    <div className="stack">
      <Link href="/parking" className="muted">
        ← {isAdmin ? 'All parking reports' : 'My parking tasks'}
      </Link>
      <div>
        <h1>{r.category_label}</h1>
        <div className="meta">
          <span className="code">{r.report_number}</span>
          <ParkingStatusBadge status={r.status} />
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="detail-grid">
        <div className="stack">
          <Card className="stack">
            <h2>Details</h2>
            <p>{r.description}</p>
            <dl className="kv">
              <dt>Where</dt>
              <dd>{r.location}</dd>
              {r.findings && (
                <>
                  <dt>Findings</dt>
                  <dd>{r.findings}</dd>
                </>
              )}
            </dl>
            <AttachmentGallery attachments={r.attachments} societyId={societyId} />
            {a.can_add_attachments && (
              <details>
                <summary>Add photos (evidence)</summary>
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
            <h2>Messages and notes</h2>
            <Comments comments={r.comments} />
            {a.can_comment && (
              <CommentForm
                societyId={societyId}
                complaintId={r.id}
                resource="parking-reports"
                allowInternal={a.can_comment_internal}
                onSent={() => void detail.reload()}
              />
            )}
          </Card>

          <Card className="stack">
            <h2>History</h2>
            <Timeline history={r.history} labels={PARKING_STATUS_LABEL} />
          </Card>
        </div>

        <div className="stack">
          <Card className="stack">
            <h2>Actions</h2>
            {a.transitions.length === 0 && !a.can_assign && (
              <p className="muted">No actions available right now.</p>
            )}

            {a.can_assign && (
              <Field label={r.assignee ? 'Reassign to' : 'Assign to'}>
                <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">Choose a person</option>
                  {(assignees.data ?? []).map((p) => (
                    <option key={p.membership_id} value={p.membership_id}>
                      {p.name ?? 'Unnamed'} ({p.role === 'SOCIETY_ADMIN' ? 'admin' : 'security'})
                    </option>
                  ))}
                </Select>
                <div style={{ marginTop: 8 }}>
                  <Button
                    small
                    disabled={!assignee || busy}
                    onClick={() =>
                      run(() =>
                        api.patch(
                          `/parking-reports/${r.id}/assign`,
                          { assignee_membership_id: assignee },
                          societyId,
                        ),
                      )
                    }
                  >
                    {busy ? <Spinner /> : 'Assign'}
                  </Button>
                </div>
              </Field>
            )}
            {r.status === 'SUBMITTED' && isAdmin && (
              <p className="muted">Move to “Under review” first, then assign.</p>
            )}

            {a.transitions.length > 0 && (
              <div className="stack">
                <div className="muted">Change status</div>
                <div className="row">
                  {a.transitions.map((t) => (
                    <Button
                      key={t.to}
                      small
                      variant={t.requires_reason ? 'secondary' : undefined}
                      disabled={busy}
                      onClick={() =>
                        t.requires_reason
                          ? (setPending({ to: t.to, label: t.label }), setReason(''))
                          : run(() =>
                              api.patch(
                                `/parking-reports/${r.id}/status`,
                                { status: t.to },
                                societyId,
                              ),
                            )
                      }
                    >
                      {t.to === 'RESOLVED' ? 'Record findings and resolve' : t.label}
                    </Button>
                  ))}
                </div>
                {pending && (
                  <div className="stack">
                    <Field label={findingsPrompt}>
                      <textarea
                        className="input"
                        rows={3}
                        maxLength={1000}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </Field>
                    <div className="row">
                      <Button
                        small
                        disabled={busy || reason.trim().length < 3}
                        onClick={() =>
                          run(async () => {
                            await api.patch(
                              `/parking-reports/${r.id}/status`,
                              { status: pending.to, reason: reason.trim() },
                              societyId,
                            );
                            setPending(null);
                          })
                        }
                      >
                        Confirm
                      </Button>
                      <Button small variant="secondary" onClick={() => setPending(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card>
            <h2>About</h2>
            <dl className="kv">
              {r.reporter?.name && (
                <>
                  <dt>Reported by</dt>
                  <dd>{r.reporter.name}</dd>
                </>
              )}
              <dt>Flat</dt>
              <dd>{r.reporter?.flat ?? '—'}</dd>
              {r.reporter?.mobile && (
                <>
                  <dt>Mobile</dt>
                  <dd>{r.reporter.mobile}</dd>
                </>
              )}
              <dt>Contact</dt>
              <dd>{r.contact_preference === 'PHONE_CALL' ? 'Happy to be phoned' : 'In the app'}</dd>
              <dt>Reported</dt>
              <dd>{formatDateTime(r.created_at)}</dd>
              <dt>Assigned to</dt>
              <dd>{r.assignee?.name ?? 'Nobody yet'}</dd>
            </dl>
          </Card>

          <Card>
            <h2>Vehicle</h2>
            {!r.vehicle_registration ? (
              <p className="muted">No vehicle number was given.</p>
            ) : (
              <dl className="kv">
                <dt>Number</dt>
                <dd className="code">{r.vehicle_registration}</dd>
                {r.vehicle_details ? (
                  <>
                    {r.vehicle_details.owner_name && (
                      <>
                        <dt>Owner</dt>
                        <dd>{r.vehicle_details.owner_name}</dd>
                      </>
                    )}
                    <dt>Owner’s flat</dt>
                    <dd>{r.vehicle_details.flat ?? '—'}</dd>
                    <dt>Assigned slot</dt>
                    <dd>{r.vehicle_details.slot ?? 'None'}</dd>
                  </>
                ) : (
                  <>
                    <dt>Registered</dt>
                    <dd>Not found in this society (visitor or outside vehicle)</dd>
                  </>
                )}
              </dl>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
