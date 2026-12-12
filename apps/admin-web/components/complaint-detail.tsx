'use client';

import { useState } from 'react';
import { Button, Card, Field, Notice, Select, Spinner } from '@amigo/ui';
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
  type ComplaintDetail,
} from '@amigo/web-core/complaints';
import { useAdmin } from './admin-shell';
import { BackLink } from '@amigo/web-core/screens';

interface Assignee {
  membership_id: string;
  name: string | null;
  role: string;
}

export function ComplaintDetailView({ id }: { id: string }) {
  const { societyId, isAdmin } = useAdmin();
  const detail = useApi(
    () => api.get<ComplaintDetail>(`/complaints/${id}`, societyId),
    [societyId, id],
  );
  const assignees = useApi(
    () =>
      isAdmin
        ? api.get<Assignee[]>('/admin/assignees', societyId)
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
          {detail.error.status === 404 ? 'Complaint not found.' : detail.error.message}
        </Notice>
        <BackLink href="/complaints">All complaints</BackLink>
      </div>
    );
  }
  const c = detail.data!;
  const a = c.allowed;

  return (
    <div className="stack">
      <BackLink href="/complaints">{isAdmin ? 'All complaints' : 'My assignments'}</BackLink>
      <div>
        <h1>{c.title}</h1>
        <div className="meta">
          <span className="code">{c.complaint_number}</span>
          <StatusBadge status={c.status} />
          <PriorityBadge priority={c.priority} />
          {c.is_overdue && <span className="overdue">Overdue</span>}
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="detail-grid">
        <div className="stack">
          <Card className="stack">
            <h2>Details</h2>
            <p>{c.description}</p>
            <AttachmentGallery attachments={c.attachments} societyId={societyId} />
            {a.can_add_attachments && (
              <details>
                <summary>Add photos or video</summary>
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
            <h2>Messages and notes</h2>
            <Comments comments={c.comments} />
            {a.can_comment && (
              <CommentForm
                societyId={societyId}
                complaintId={c.id}
                allowInternal={a.can_comment_internal}
                onSent={() => void detail.reload()}
              />
            )}
          </Card>

          <Card className="stack">
            <h2>History</h2>
            <Timeline history={c.history} />
          </Card>
        </div>

        <div className="stack">
          <Card className="stack">
            <h2>Actions</h2>
            {a.transitions.length === 0 && !a.can_assign && !a.can_set_priority && (
              <p className="muted">No actions available right now.</p>
            )}

            {a.can_assign && (
              <Field label={c.assignee ? 'Reassign to' : 'Assign to'}>
                <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">Choose a person</option>
                  {(assignees.data ?? []).map((p) => (
                    <option key={p.membership_id} value={p.membership_id}>
                      {p.name ?? 'Unnamed'} ({p.role === 'SOCIETY_ADMIN' ? 'admin' : 'staff'})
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
                          `/complaints/${c.id}/assign`,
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
            {c.status === 'SUBMITTED' && a.can_assign && (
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
                              api.patch(`/complaints/${c.id}/status`, { status: t.to }, societyId),
                            )
                      }
                    >
                      {t.label}
                    </Button>
                  ))}
                </div>
                {pending && (
                  <div className="stack">
                    <Field label={`Reason for “${pending.label}”`}>
                      <textarea
                        className="input"
                        rows={2}
                        maxLength={500}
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
                              `/complaints/${c.id}/status`,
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
                    <p className="muted">The resident can see this reason.</p>
                  </div>
                )}
              </div>
            )}

            {a.can_set_priority && (
              <Field label="Priority">
                <Select
                  value={c.priority}
                  disabled={busy}
                  onChange={(e) =>
                    run(() =>
                      api.patch(
                        `/complaints/${c.id}/priority`,
                        { priority: e.target.value },
                        societyId,
                      ),
                    )
                  }
                >
                  <option value="NORMAL">Normal</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </Select>
              </Field>
            )}
          </Card>

          <Card>
            <h2>About</h2>
            <dl className="kv">
              <dt>Resident</dt>
              <dd>{c.resident?.name ?? '—'}</dd>
              <dt>Flat</dt>
              <dd>{c.resident?.flat ?? '—'}</dd>
              {c.resident?.mobile && (
                <>
                  <dt>Mobile</dt>
                  <dd>{c.resident.mobile}</dd>
                </>
              )}
              <dt>Category</dt>
              <dd>{c.category.name}</dd>
              <dt>Where</dt>
              <dd>
                {LOCATION_LABEL[c.location_type] ?? c.location_type}
                {c.location_reference ? ` · ${c.location_reference}` : ''}
              </dd>
              <dt>Reported</dt>
              <dd>{formatDateTime(c.created_at)}</dd>
              <dt>Due</dt>
              <dd className={c.is_overdue ? 'overdue' : undefined}>{formatDateTime(c.due_at)}</dd>
              <dt>Assigned to</dt>
              <dd>{c.assignee?.name ?? 'Nobody yet'}</dd>
              {c.feedback && (
                <>
                  <dt>Rating</dt>
                  <dd>
                    {'★'.repeat(c.feedback.rating)}
                    {'☆'.repeat(5 - c.feedback.rating)}
                    {c.feedback.comment ? ` — “${c.feedback.comment}”` : ''}
                  </dd>
                </>
              )}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
