'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  COMPLAINT_PRIORITY_LABEL,
  COMPLAINT_STATUS_LABEL,
  UPLOAD_RULES,
  isAllowedMime,
  isVideoMime,
  maxBytesFor,
  type ComplaintPriority,
  type ComplaintStatus,
} from '@amigo/shared';
import { Badge, Button, Notice, Spinner } from '@amigo/ui';
import {
  ApiError,
  api,
  getStoredSociety,
  storeSociety,
  useApi,
  useMe,
  type MeResponse,
} from './client';
import { useT } from './i18n';

// ───────────────────────── types (mirror the API's response shapes) ─────────────────────────

export interface ComplaintListItem {
  id: string;
  complaint_number: string;
  title: string;
  category: { id: string; name: string };
  status: ComplaintStatus;
  priority: ComplaintPriority;
  created_at: string;
  due_at: string | null;
  is_overdue: boolean;
  resident?: { name: string | null; flat: string | null; mobile?: string } | null;
  assignee?: { membership_id: string; name: string | null } | null;
}

export interface ComplaintDetail extends ComplaintListItem {
  description: string;
  location_type: string;
  location_reference: string | null;
  preferred_access_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  reopen_deadline: string | null;
  feedback: { rating: number; comment: string | null; at: string } | null;
  attachments: {
    id: string;
    file_name: string;
    content_type: string;
    size_bytes: number;
    kind: 'image' | 'video';
  }[];
  comments: {
    id: string;
    body: string;
    visibility: 'RESIDENT_VISIBLE' | 'ADMIN_INTERNAL';
    author: string;
    mine: boolean;
    created_at: string;
  }[];
  history: {
    id: string;
    from_status: ComplaintStatus | null;
    to_status: ComplaintStatus;
    reason: string | null;
    by: string;
    created_at: string;
  }[];
  allowed: {
    transitions: { to: ComplaintStatus; label: string; requires_reason: boolean }[];
    can_assign: boolean;
    can_set_priority: boolean;
    can_comment: boolean;
    can_comment_internal: boolean;
    can_add_attachments: boolean;
    can_confirm: boolean;
    can_reopen: boolean;
    can_give_feedback: boolean;
  };
}

export const LOCATION_LABEL: Record<string, string> = {
  INSIDE_FLAT: 'Inside my flat',
  COMMON_AREA: 'Common area',
  LIFT: 'Lift',
  PARKING_AREA: 'Parking area',
  GARDEN: 'Garden',
  OTHER: 'Somewhere else',
};

// ───────────────────────── small helpers ─────────────────────────

const dateFmt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const formatDateTime = (iso: string | null | undefined) =>
  iso ? dateFmt.format(new Date(iso)) : '';

const STATUS_TONE: Partial<Record<ComplaintStatus, 'ok' | 'warn' | 'bad'>> = {
  SUBMITTED: 'warn',
  ON_HOLD: 'warn',
  REOPENED: 'warn',
  RESOLVED: 'ok',
  REJECTED: 'bad',
};

export function StatusBadge({ status }: { status: ComplaintStatus }) {
  const t = useT();
  return <Badge tone={STATUS_TONE[status]}>{t(COMPLAINT_STATUS_LABEL[status])}</Badge>;
}

export function PriorityBadge({ priority }: { priority: ComplaintPriority }) {
  const t = useT();
  if (priority === 'NORMAL') return null;
  return (
    <Badge tone={priority === 'URGENT' ? 'bad' : 'warn'}>
      {t(COMPLAINT_PRIORITY_LABEL[priority])}
    </Badge>
  );
}

/** The society the signed-in person is acting in, for the given roles. Remembers the choice across visits. */
export function useActiveMembership(roles: string[]) {
  const me = useMe();
  const [selected, setSelected] = useState<string | null>(null);
  const key = roles.join(',');
  const entries = useMemo(
    () =>
      (me.data?.memberships ?? []).filter(
        (e) =>
          roles.includes(e.membership.role) &&
          e.membership.status === 'ACTIVE' &&
          e.society.status === 'ACTIVE',
      ),
    [me.data, key],
  );
  useEffect(() => {
    if (!entries.length) return;
    const stored = getStoredSociety();
    setSelected(entries.some((e) => e.society.id === stored) ? stored : entries[0].society.id);
  }, [entries]);
  const current: MeResponse['memberships'][number] | undefined =
    entries.find((e) => e.society.id === selected) ?? entries[0];
  return {
    me,
    entries,
    current,
    societyId: current?.society.id,
    choose: (id: string) => {
      storeSociety(id);
      setSelected(id);
    },
  };
}

// ───────────────────────── uploads ─────────────────────────

const MAX_EDGE = 1600;

/** Shrinks big phone photos before upload (they are often 5-12 MB). Falls back to the original if it cannot. */
export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size < 400 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export interface UploadItem {
  key: string;
  name: string;
  kind: 'image' | 'video';
  status: 'uploading' | 'done' | 'error';
  preview?: string;
  attachmentId?: string;
  error?: string;
}

interface PresignResult {
  attachment_id: string;
  upload_url: string;
  headers: Record<string, string>;
}

/** Two-step upload: ask the API for a signed URL, then send the bytes straight to storage. */
export function useUploads(societyId: string | undefined) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const counter = useRef(0);
  const latest = useRef<UploadItem[]>([]);
  latest.current = items;

  const patch = (key: string, p: Partial<UploadItem>) =>
    setItems((cur) => {
      const next = cur.map((i) => (i.key === key ? { ...i, ...p } : i));
      latest.current = next;
      return next;
    });
  const push = (item: UploadItem) =>
    setItems((cur) => {
      const next = [...cur, item];
      latest.current = next;
      return next;
    });

  const add = useCallback(
    async (files: File[]) => {
      if (!societyId) return;
      for (const original of files) {
        const key = `u${++counter.current}`;
        const isVideo = isVideoMime(original.type);
        const kind = isVideo ? 'video' : 'image';
        const base: UploadItem = { key, name: original.name, kind, status: 'uploading' };

        const problem = (() => {
          if (!isAllowedMime(original.type))
            return 'Only JPEG, PNG or WebP photos and MP4, MOV or WebM videos can be attached.';
          return null;
        })();
        const current = latest.current;
        if (
          !problem &&
          current.filter((i) => i.status !== 'error').length >=
            UPLOAD_RULES.maxAttachmentsPerComplaint
        ) {
          push({
            ...base,
            status: 'error',
            error: `You can attach up to ${UPLOAD_RULES.maxAttachmentsPerComplaint} files.`,
          });
          continue;
        }
        if (
          !problem &&
          isVideo &&
          current.some((i) => i.kind === 'video' && i.status !== 'error')
        ) {
          push({ ...base, status: 'error', error: 'You can attach only one video.' });
          continue;
        }
        if (problem) {
          push({ ...base, status: 'error', error: problem });
          continue;
        }

        push({ ...base, preview: isVideo ? undefined : URL.createObjectURL(original) });
        try {
          const file = isVideo ? original : await compressImage(original);
          if (file.size > maxBytesFor(file.type)) {
            const mb = maxBytesFor(file.type) / (1024 * 1024);
            throw new Error(`That file is too large. The limit is ${mb} MB.`);
          }
          const pre = await api.post<PresignResult>(
            '/uploads/presign',
            { file_name: file.name, content_type: file.type, size_bytes: file.size },
            societyId,
          );
          let put: Response;
          try {
            put = await fetch(pre.upload_url, { method: 'PUT', headers: pre.headers, body: file });
          } catch {
            throw new Error('Upload failed. Check your connection and try again.');
          }
          if (!put.ok) {
            const j = (await put.json().catch(() => null)) as {
              error?: { message?: string };
            } | null;
            throw new Error(j?.error?.message ?? 'Upload failed. Please try again.');
          }
          patch(key, { status: 'done', attachmentId: pre.attachment_id });
        } catch (e) {
          patch(key, { status: 'error', error: e instanceof Error ? e.message : 'Upload failed.' });
        }
      }
    },
    [societyId],
  );

  const remove = (key: string) => setItems((c) => c.filter((i) => i.key !== key));
  const reset = () => setItems([]);
  return {
    items,
    add,
    remove,
    reset,
    busy: items.some((i) => i.status === 'uploading'),
    ids: items.filter((i) => i.status === 'done' && i.attachmentId).map((i) => i.attachmentId!),
  };
}

export function UploadPicker({ uploads }: { uploads: ReturnType<typeof useUploads> }) {
  const t = useT();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLInputElement>(null);
  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length) void uploads.add(files);
  };
  return (
    <div className="stack">
      <div className="row">
        <Button type="button" variant="secondary" small onClick={() => camera.current?.click()}>
          {t('Take photo')}
        </Button>
        <Button type="button" variant="secondary" small onClick={() => gallery.current?.click()}>
          {t('Choose photos')}
        </Button>
        <Button type="button" variant="secondary" small onClick={() => video.current?.click()}>
          {t('Add video')}
        </Button>
      </div>
      <input
        ref={camera}
        hidden
        type="file"
        accept="image/*"
        capture="environment"
        onChange={onPick}
      />
      <input
        ref={gallery}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        onChange={onPick}
      />
      <input
        ref={video}
        hidden
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        onChange={onPick}
      />
      {uploads.items.length > 0 && (
        <ul className="thumbs" aria-label={t('Attachments')}>
          {uploads.items.map((i) => (
            <li key={i.key} className={`thumb ${i.status}`}>
              {i.preview ? (
                <img src={i.preview} alt={i.name} />
              ) : (
                <span className="thumb-icon">{i.kind === 'video' ? 'Video' : 'File'}</span>
              )}
              {i.status === 'uploading' && (
                <span className="thumb-state">
                  <Spinner label={t('Uploading')} />
                </span>
              )}
              {i.status === 'error' && (
                <span className="thumb-state err" title={i.error}>
                  !
                </span>
              )}
              <button
                type="button"
                className="thumb-x"
                aria-label={`Remove ${i.name}`}
                onClick={() => uploads.remove(i.key)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {uploads.items
        .filter((i) => i.status === 'error')
        .map((i) => (
          <Notice key={i.key} tone="error">
            {i.name}: {i.error}
          </Notice>
        ))}
    </div>
  );
}

// ───────────────────────── detail pieces ─────────────────────────

/** Photos and videos of a complaint. Each is fetched through a short-lived signed link when first shown. */
export function AttachmentGallery({
  attachments,
  societyId,
  urlPath = (id) => `/attachments/${id}/url`,
}: {
  attachments: ComplaintDetail['attachments'];
  societyId: string;
  /** Where to ask for a signed link. Files on private cases are served only through their own case. */
  urlPath?: (attachmentId: string) => string;
}) {
  const t = useT();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, true>>({});
  useEffect(() => {
    let live = true;
    for (const a of attachments) {
      if (urls[a.id] || failed[a.id]) continue;
      api
        .get<{ url: string }>(urlPath(a.id), societyId)
        .then((r) => live && setUrls((u) => ({ ...u, [a.id]: r.url })))
        .catch(() => live && setFailed((f) => ({ ...f, [a.id]: true })));
    }
    return () => {
      live = false;
    };
  }, [attachments, societyId]);

  if (!attachments.length) return null;
  return (
    <ul className="gallery" aria-label={t('Photos and videos')}>
      {attachments.map((a) => (
        <li key={a.id}>
          {failed[a.id] ? (
            <span className="muted">{t('Could not load')}</span>
          ) : !urls[a.id] ? (
            <Spinner />
          ) : a.kind === 'video' ? (
            <video src={urls[a.id]} controls preload="metadata" playsInline />
          ) : (
            <a href={urls[a.id]} target="_blank" rel="noreferrer">
              <img src={urls[a.id]} alt={a.file_name} loading="lazy" />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Timeline({
  history,
  labels = COMPLAINT_STATUS_LABEL,
}: {
  history: {
    id: string;
    to_status: string;
    reason: string | null;
    by: string;
    created_at: string;
  }[];
  labels?: Record<string, string>;
}) {
  const t = useT();
  return (
    <ol className="timeline" aria-label={t('Progress')}>
      {[...history].reverse().map((h) => (
        <li key={h.id}>
          <div>
            <strong>{t(labels[h.to_status] ?? h.to_status)}</strong>{' '}
            <span className="muted">· {h.by}</span>
          </div>
          {h.reason && <div className="reason">&ldquo;{h.reason}&rdquo;</div>}
          <div className="muted">{formatDateTime(h.created_at)}</div>
        </li>
      ))}
    </ol>
  );
}

export function Comments({ comments }: { comments: ComplaintDetail['comments'] }) {
  const t = useT();
  if (!comments.length) return <p className="muted">{t('No messages yet.')}</p>;
  return (
    <ul className="comments" aria-label={t('Messages')}>
      {comments.map((c) => (
        <li
          key={c.id}
          className={`${c.mine ? 'mine' : ''} ${c.visibility === 'ADMIN_INTERNAL' ? 'internal' : ''}`}
        >
          <div className="muted">
            {c.author}
            {c.visibility === 'ADMIN_INTERNAL' && ' · internal note'} ·{' '}
            {formatDateTime(c.created_at)}
          </div>
          <div>{c.body}</div>
        </li>
      ))}
    </ul>
  );
}

export function CommentForm({
  societyId,
  complaintId,
  allowInternal,
  onSent,
  resource = 'complaints',
}: {
  societyId: string;
  /** Id of the complaint, or of whatever `resource` names. */
  complaintId: string;
  allowInternal: boolean;
  onSent: () => void;
  resource?: 'complaints' | 'parking-reports' | 'neighbour-complaints' | 'service-bookings';
}) {
  const t = useT();
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(
        `/${resource}/${complaintId}/comments`,
        { body: body.trim(), visibility: internal ? 'ADMIN_INTERNAL' : 'RESIDENT_VISIBLE' },
        societyId,
      );
      setBody('');
      onSent();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="stack" onSubmit={send}>
      <textarea
        className="input"
        rows={3}
        maxLength={2000}
        placeholder={internal ? 'Internal note (residents cannot see this)' : 'Write a message'}
        aria-label={t('Message')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      {allowInternal && (
        <label className="check">
          <input
            type="checkbox"
            checked={internal}
            onChange={(e) => setInternal(e.target.checked)}
          />{' '}
          {t('Internal note — hidden from the resident')}
        </label>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" small disabled={!body.trim() || busy}>
        {busy ? <Spinner /> : internal ? 'Add note' : 'Send'}
      </Button>
    </form>
  );
}

/** Adds evidence to a complaint that already exists. */
export function AddEvidence({
  societyId,
  complaintId,
  onAdded,
  resource = 'complaints',
}: {
  societyId: string;
  complaintId: string;
  onAdded: () => void;
  resource?: 'complaints' | 'parking-reports' | 'neighbour-complaints' | 'service-bookings';
}) {
  const uploads = useUploads(societyId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function attach() {
    setBusy(true);
    setError(null);
    try {
      await api.post(
        `/${resource}/${complaintId}/attachments`,
        { attachment_ids: uploads.ids },
        societyId,
      );
      uploads.reset();
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not attach. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <UploadPicker uploads={uploads} />
      {error && <Notice tone="error">{error}</Notice>}
      {uploads.ids.length > 0 && (
        <Button small onClick={attach} disabled={busy || uploads.busy}>
          {busy ? (
            <Spinner />
          ) : (
            `Attach ${uploads.ids.length} file${uploads.ids.length === 1 ? '' : 's'}`
          )}
        </Button>
      )}
    </div>
  );
}

// ───────────────────────── notifications ─────────────────────────

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  reference_type: string | null;
  reference_id: string | null;
  read_at: string | null;
  created_at: string;
}

/** Unread count, refreshed every 60 s and whenever the tab becomes visible again. */
export function useUnreadCount(societyId: string | undefined) {
  const [count, setCount] = useState(0);
  const load = useCallback(() => {
    if (!societyId) return;
    api
      .get<{ count: number }>('/notifications/unread-count', societyId)
      .then((r) => setCount(r.count))
      .catch(() => undefined);
  }, [societyId]);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);
  return { count, reload: load };
}

export function NotificationsList({
  societyId,
  hrefFor,
  navigate,
}: {
  societyId: string;
  hrefFor: (n: NotificationItem) => string | null;
  navigate: (href: string) => void;
}) {
  const t = useT();
  const list = useApi(
    () => api.page<NotificationItem>('/notifications?limit=50', societyId),
    [societyId],
  );
  const [busy, setBusy] = useState(false);
  if (list.loading) return <Spinner />;
  if (list.error) return <Notice tone="error">{list.error.message}</Notice>;
  const items = list.data!.items;
  const unread = items.filter((n) => !n.read_at).length;

  async function open(n: NotificationItem) {
    if (!n.read_at) await api.patch(`/notifications/${n.id}/read`, {}, societyId).catch(() => null);
    const href = hrefFor(n);
    if (href) navigate(href);
    else void list.reload();
  }
  return (
    <div className="stack">
      {unread > 0 && (
        <Button
          variant="secondary"
          small
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await api.post('/notifications/read-all', {}, societyId).catch(() => null);
            setBusy(false);
            void list.reload();
          }}
        >
          {t('Mark all as read')}
        </Button>
      )}
      {items.length === 0 && <p className="muted">{t('No notifications yet.')}</p>}
      <ul className="list">
        {items.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              className={`list-item ${n.read_at ? '' : 'unread'}`}
              onClick={() => open(n)}
            >
              <strong>{n.title}</strong>
              <span>{n.message}</span>
              <span className="muted">{formatDateTime(n.created_at)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
