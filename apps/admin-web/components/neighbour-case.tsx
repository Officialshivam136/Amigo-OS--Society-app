'use client';

import Link from 'next/link';
import { useState } from 'react';
import { NEIGHBOUR_CATEGORY_LABEL } from '@amigo/shared';
import { Badge, Button, Card, Field, Notice, Select, Spinner } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import {
  AddEvidence,
  AttachmentGallery,
  CommentForm,
  Comments,
  Timeline,
  formatDateTime,
} from '@amigo/web-core/complaints';
import {
  NEIGHBOUR_STAFF_STATUS_LABEL,
  NeighbourStatusBadge,
  type NeighbourCaseDetail,
} from '@amigo/web-core/neighbour';
import { useAdmin } from './admin-shell';

interface Handler {
  membership_id: string;
  name: string | null;
  is_handler: boolean;
  is_me: boolean;
}
interface AccessEntry {
  id: string;
  action: string;
  who: string;
  at: string;
}

const ACTION_LABEL: Record<string, string> = {
  VIEW_CASE: 'Opened the case',
  VIEW_ATTACHMENT: 'Opened a photo or video',
  VIEW_ACCESS_LOG: 'Viewed this access history',
  ADD_COMMENT: 'Sent a message',
  ADD_ATTACHMENTS: 'Added files',
  ASSIGN: 'Assigned the case',
  REASSIGN: 'Handed the case over',
};
const actionLabel = (a: string) =>
  ACTION_LABEL[a] ??
  (a.startsWith('STATUS_')
    ? `Changed status to ${NEIGHBOUR_STAFF_STATUS_LABEL[a.slice(7) as keyof typeof NEIGHBOUR_STAFF_STATUS_LABEL] ?? a.slice(7)}`
    : a);

export function NeighbourCaseView({ id }: { id: string }) {
  const { societyId } = useAdmin();
  const detail = useApi(
    () => api.get<NeighbourCaseDetail>(`/neighbour-complaints/${id}`, societyId),
    [societyId, id],
  );
  const handlers = useApi(
    () => api.get<Handler[]>('/admin/neighbour-handlers', societyId),
    [societyId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assignee, setAssignee] = useState('');
  const [pending, setPending] = useState<{ to: string; label: string } | null>(null);
  const [reason, setReason] = useState('');
  const [resolving, setResolving] = useState(false);
  const [outcome, setOutcome] = useState('');
  const [log, setLog] = useState<AccessEntry[] | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await detail.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      void detail.reload();
    } finally {
      setBusy(false);
    }
  }

  if (detail.loading && !detail.data) return <Spinner />;
  if (detail.error && !detail.data) {
    return (
      <div className="stack">
        <Notice tone="error">
          {detail.error.status === 404
            ? 'Case not found, or you are not authorised to see it.'
            : detail.error.message}
        </Notice>
        <Link href="/neighbour">← Private cases</Link>
      </div>
    );
  }
  const c = detail.data!;
  const a = c.allowed;
  const staff = NEIGHBOUR_STAFF_STATUS_LABEL;

  return (
    <div className="stack">
      <Link href="/neighbour" className="muted">
        ← Private cases
      </Link>
      <div>
        <h1>{NEIGHBOUR_CATEGORY_LABEL[c.category as keyof typeof NEIGHBOUR_CATEGORY_LABEL]}</h1>
        <div className="meta">
          <span className="code">{c.case_number}</span>
          <NeighbourStatusBadge status={c.status} labels={staff} />
          {c.confidentiality === 'ANONYMOUS' && <Badge>Anonymous</Badge>}
        </div>
      </div>
      <Notice tone="info">
        Confidential. Do not share this case, or who raised it, with the neighbour or anyone not on
        the case. This visit has been recorded.
      </Notice>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="detail-grid">
        <div className="stack">
          <Card className="stack">
            <h2>Details</h2>
            <p>{c.description}</p>
            <AttachmentGallery
              attachments={c.attachments}
              societyId={societyId}
              urlPath={(attId) => `/neighbour-complaints/${c.id}/attachments/${attId}/url`}
            />
            {c.resolution && (
              <p>
                <strong>Outcome recorded:</strong> {c.resolution}
              </p>
            )}
            {a.can_add_attachments && (
              <details>
                <summary>Add files</summary>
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
            <h2>Messages and mediation notes</h2>
            <Comments comments={c.comments} />
            {a.can_comment && (
              <CommentForm
                societyId={societyId}
                complaintId={c.id}
                resource="neighbour-complaints"
                allowInternal={a.can_comment_internal}
                onSent={() => void detail.reload()}
              />
            )}
          </Card>

          <Card className="stack">
            <h2>History</h2>
            <Timeline history={c.history} labels={staff} />
          </Card>

          {a.can_view_access_log && (
            <Card className="stack">
              <h2>Who has looked at this case</h2>
              {!log ? (
                <div>
                  <Button
                    small
                    variant="secondary"
                    onClick={() =>
                      void api
                        .get<AccessEntry[]>(`/neighbour-complaints/${c.id}/access-log`, societyId)
                        .then(setLog)
                        .catch((e) =>
                          setError(e instanceof ApiError ? e.message : 'Could not load.'),
                        )
                    }
                  >
                    Show access history
                  </Button>
                </div>
              ) : (
                <div className="table-scroll">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Who</th>
                        <th>What</th>
                      </tr>
                    </thead>
                    <tbody>
                      {log.map((e) => (
                        <tr key={e.id}>
                          <td>{formatDateTime(e.at)}</td>
                          <td>{e.who}</td>
                          <td>{actionLabel(e.action)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="stack">
          <Card className="stack">
            <h2>Actions</h2>
            {a.transitions.length === 0 && !a.can_assign && !a.can_resolve && (
              <p className="muted">No actions available to you right now.</p>
            )}

            {a.can_assign && (
              <Field label={c.assignee ? 'Hand over to' : 'Assign to'}>
                <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">Choose a case handler</option>
                  {(handlers.data ?? [])
                    .filter((h) => h.is_handler)
                    .map((h) => (
                      <option key={h.membership_id} value={h.membership_id}>
                        {h.name ?? 'Unnamed'}
                        {h.is_me ? ' (me)' : ''}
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
                          `/neighbour-complaints/${c.id}/assign`,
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
            {c.status === 'SUBMITTED' && (
              <p className="muted">Move to “Under review” first, then assign a case handler.</p>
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
                          ? (setPending({ to: t.to, label: staff[t.to] }), setReason(''))
                          : run(() =>
                              api.patch(
                                `/neighbour-complaints/${c.id}/status`,
                                { status: t.to },
                                societyId,
                              ),
                            )
                      }
                    >
                      {t.to === 'AWAITING_INFO' ? 'Ask reporter for more information' : staff[t.to]}
                    </Button>
                  ))}
                </div>
                {pending && (
                  <div className="stack">
                    <Field label={`Reason for “${pending.label}” (the reporter can see this)`}>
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
                              `/neighbour-complaints/${c.id}/status`,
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

            {a.can_resolve && (
              <div className="stack">
                {!resolving ? (
                  <div>
                    <Button small onClick={() => setResolving(true)}>
                      Record the outcome and resolve
                    </Button>
                  </div>
                ) : (
                  <>
                    <Field label="What was agreed or done? (the reporter can see this)">
                      <textarea
                        className="input"
                        rows={3}
                        maxLength={2000}
                        value={outcome}
                        onChange={(e) => setOutcome(e.target.value)}
                      />
                    </Field>
                    <div className="row">
                      <Button
                        small
                        disabled={busy || outcome.trim().length < 5}
                        onClick={() =>
                          run(async () => {
                            await api.post(
                              `/neighbour-complaints/${c.id}/resolve`,
                              { resolution: outcome.trim() },
                              societyId,
                            );
                            setResolving(false);
                            setOutcome('');
                          })
                        }
                      >
                        Resolve
                      </Button>
                      <Button small variant="secondary" onClick={() => setResolving(false)}>
                        Cancel
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </Card>

          <Card>
            <h2>About</h2>
            <dl className="kv">
              <dt>Raised by</dt>
              <dd>
                {c.reporter
                  ? `${c.reporter.name ?? 'Unnamed'}${c.reporter.flat ? ` · ${c.reporter.flat}` : ''}`
                  : 'Anonymous (identity hidden from everyone)'}
              </dd>
              <dt>About flat</dt>
              <dd>{c.subject_flat ?? 'Not given'}</dd>
              {c.location_note && (
                <>
                  <dt>Where</dt>
                  <dd>{c.location_note}</dd>
                </>
              )}
              <dt>Received</dt>
              <dd>{formatDateTime(c.created_at)}</dd>
              <dt>Case handler</dt>
              <dd>{c.assignee?.name ?? 'Nobody yet'}</dd>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
