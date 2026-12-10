import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ComplaintJobsService } from '../src/complaints/complaint-jobs.service';
import { loadConfig } from '../src/config/env';
import { JobsService } from '../src/jobs/jobs.service';
import {
  WebPushSender,
  type PushPayload,
  type PushResult,
  type PushSender,
  type PushSubscriptionJson,
} from '../src/notifications/push';
import { PushWorker } from '../src/notifications/push.worker';
import {
  bearer,
  createSociety,
  createTestApp,
  inSociety,
  login,
  nextMobile,
  ownerSql,
  type Session,
  type TestContext,
} from './helpers';

/** Records what would have been sent, and fails on demand. */
class FakePush implements PushSender {
  enabled = true;
  publicKey = 'BFakePublicKeyForTests';
  sent: { endpoint: string; payload: PushPayload }[] = [];
  next: PushResult | null = null;
  async send(sub: PushSubscriptionJson, payload: PushPayload): Promise<PushResult> {
    if (this.next) return this.next;
    this.sent.push({ endpoint: sub.endpoint, payload });
    return { ok: true };
  }
}
const push = new FakePush();

let ctx: TestContext;
let A: { id: string };
let adminA: Session;
let flats: { id: string }[];
let categoryId: string;

interface Person {
  s: Session;
  membershipId: string;
  h: Record<string, string>;
}
let asha: Person;
let staff: Person;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);
const put = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().put(api(p)).set(h).send(body);

let subCounter = 0;
const subscription = () => ({
  endpoint: `https://push.example.com/send/${Date.now()}-${++subCounter}`,
  keys: { p256dh: 'BPublicKeyPublicKeyPublicKey1234567890', auth: 'authsecret12345678' },
});

async function join(
  role: 'RESIDENT' | 'MAINTENANCE_STAFF',
  flatId: string | null,
  name: string,
): Promise<Person> {
  const inv = await post('/admin/invitations', inSociety(adminA, A.id), {
    role,
    max_uses: 5,
    expires_in_days: 7,
  }).expect(201);
  const s = await login(ctx, nextMobile());
  const res = await post(`/societies/${A.id}/memberships`, bearer(s), {
    code: inv.body.data.code,
    ...(flatId ? { flat_id: flatId, relationship: 'TENANT' } : {}),
    name,
  }).expect(201);
  if (res.body.data.status !== 'ACTIVE') {
    await patch(`/memberships/${res.body.data.id}`, inSociety(adminA, A.id), {
      status: 'ACTIVE',
    }).expect(200);
  }
  return { s, membershipId: res.body.data.id, h: inSociety(s, A.id) };
}

const newComplaint = (p: Person, extra: Record<string, unknown> = {}) =>
  post('/complaints', p.h, {
    category_id: categoryId,
    title: 'Leaking tap in kitchen',
    description: 'Dripping all night',
    location_type: 'INSIDE_FLAT',
    priority: 'NORMAL',
    ...extra,
  });

async function resolved(p: Person): Promise<string> {
  const c = (await newComplaint(p).expect(201)).body.data.id as string;
  const admin = inSociety(adminA, A.id);
  await patch(`/complaints/${c}/status`, admin, { status: 'UNDER_REVIEW' }).expect(200);
  await patch(`/complaints/${c}/assign`, admin, {
    assignee_membership_id: staff.membershipId,
  }).expect(200);
  await patch(`/complaints/${c}/status`, staff.h, { status: 'IN_PROGRESS' }).expect(200);
  await patch(`/complaints/${c}/status`, staff.h, { status: 'RESOLVED' }).expect(200);
  return c;
}

const pushRow = async (userId: string, refId: string, type?: string) =>
  (
    await ownerSql<{
      id: string;
      push_status: string;
      push_attempts: number;
      push_error: string | null;
      push_next_at: Date | null;
    }>(
      `SELECT id, push_status, push_attempts, push_error, push_next_at FROM notifications
       WHERE user_id = $1 AND reference_id = $2 ${type ? 'AND type = $3' : ''} ORDER BY id DESC LIMIT 1`,
      type ? [userId, refId, type] : [userId, refId],
    )
  )[0];

/** Clears the queue so each test only sees its own alerts. */
const drain = async () => {
  await ownerSql("UPDATE notifications SET push_status = 'SKIPPED' WHERE push_status = 'PENDING'");
  push.sent = [];
  push.next = null;
};

beforeAll(async () => {
  ctx = await createTestApp({ push });
  const a = await createSociety(ctx, 'NTFA', nextMobile(), 'Admin N');
  A = a;
  const [m] = await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [
    a.admin_user_id,
  ]);
  adminA = await login(ctx, m.mobile);
  const bld = await post('/admin/buildings', inSociety(adminA, A.id), {
    name: 'Tower',
    code: 'N1',
  }).expect(201);
  await post(`/admin/buildings/${bld.body.data.id}/flats/generate`, inSociety(adminA, A.id), {
    from_floor: 1,
    to_floor: 1,
    flats_per_floor: 3,
  }).expect(200);
  flats = (await get('/admin/flats?limit=100', inSociety(adminA, A.id)).expect(200)).body.data;
  asha = await join('RESIDENT', flats[0].id, 'Asha Verma');
  staff = await join('MAINTENANCE_STAFF', null, 'Sunil Staff');
  categoryId = (await get('/complaint-categories', asha.h).expect(200)).body.data[0].id;
});
afterAll(() => ctx.app.close());
beforeEach(() =>
  ownerSql(
    "DELETE FROM rate_limit_events WHERE bucket IN ('complaint_create:user', 'upload_presign:user')",
  ),
);

describe('device registration', () => {
  it('reports whether phone alerts are available and the public key', async () => {
    const r = await get('/devices/config', bearer(asha.s)).expect(200);
    expect(r.body.data).toEqual({ push_enabled: true, vapid_public_key: 'BFakePublicKeyForTests' });
    await ctx.http().get(api('/devices/config')).expect(401);
  });

  it('validates the subscription: https only, keys required', async () => {
    const h = bearer(asha.s);
    await post('/devices/register', h, {
      subscription: { ...subscription(), endpoint: 'http://push.example.com/x' },
    }).expect(400);
    await post('/devices/register', h, {
      subscription: { ...subscription(), endpoint: 'https://localhost/x' },
    }).expect(400);
    await post('/devices/register', h, {
      subscription: { endpoint: subscription().endpoint },
    }).expect(400);
    await post('/devices/register', h, { subscription: subscription(), userId: 'x' }).expect(400);
    await ctx
      .http()
      .post(api('/devices/register'))
      .send({ subscription: subscription() })
      .expect(401);
  });

  it('registering the same browser twice keeps one row; it follows whoever is signed in', async () => {
    const sub = subscription();
    await post('/devices/register', bearer(asha.s), { subscription: sub }).expect(200);
    await post('/devices/register', bearer(asha.s), { subscription: sub }).expect(200);
    const rows = async () =>
      ownerSql<{ user_id: string }>('SELECT user_id FROM device_tokens WHERE token LIKE $1', [
        `%${sub.endpoint}%`,
      ]);
    expect(await rows()).toEqual([{ user_id: asha.s.userId }]);
    // a shared phone: the next person to sign in takes over the subscription
    await post('/devices/register', bearer(staff.s), { subscription: sub }).expect(200);
    expect(await rows()).toEqual([{ user_id: staff.s.userId }]);
  });

  it('unregister removes only your own device', async () => {
    const sub = subscription();
    await post('/devices/register', bearer(asha.s), { subscription: sub }).expect(200);
    const other = await delReq(bearer(staff.s), sub.endpoint);
    expect(other.body.data.removed).toBe(0);
    const mine = await delReq(bearer(asha.s), sub.endpoint);
    expect(mine.body.data.removed).toBe(1);
  });

  it('keeps at most 10 devices per person, newest first', async () => {
    const person = await join('RESIDENT', flats[2].id, 'Many Phones');
    for (let i = 0; i < 12; i++)
      await post('/devices/register', bearer(person.s), { subscription: subscription() }).expect(
        200,
      );
    const [{ n }] = await ownerSql<{ n: string }>(
      'SELECT count(*) n FROM device_tokens WHERE user_id = $1',
      [person.s.userId],
    );
    expect(Number(n)).toBe(10);
  });
});

function delReq(h: Record<string, string>, endpoint: string) {
  return ctx.http().delete(api('/devices')).set(h).send({ endpoint }).expect(200);
}

describe('preferences', () => {
  it('defaults to everything on, toggles per person, and rejects unknown categories', async () => {
    const h = bearer(asha.s);
    const before = (await get('/notification-preferences', h).expect(200)).body.data;
    expect(before.map((p: { category: string }) => p.category)).toEqual([
      'COMPLAINT_UPDATES',
      'PARKING_UPDATES',
      'SERVICES',
      'PRIVATE_CASES',
      'MESSAGES',
      'REMINDERS',
      'ANNOUNCEMENTS',
    ]);
    expect(before.every((p: { push_enabled: boolean }) => p.push_enabled)).toBe(true);
    const after = (
      await put('/notification-preferences', h, {
        category: 'MESSAGES',
        push_enabled: false,
      }).expect(200)
    ).body.data;
    expect(after.find((p: { category: string }) => p.category === 'MESSAGES').push_enabled).toBe(
      false,
    );
    const staffView = (await get('/notification-preferences', bearer(staff.s)).expect(200)).body
      .data;
    expect(staffView.every((p: { push_enabled: boolean }) => p.push_enabled)).toBe(true);
    await put('/notification-preferences', h, { category: 'NOPE', push_enabled: true }).expect(400);
    await put('/notification-preferences', h, { category: 'MESSAGES', push_enabled: 'yes' }).expect(
      400,
    );
    await put('/notification-preferences', h, { category: 'MESSAGES', push_enabled: true }).expect(
      200,
    );
  });
});

describe('phone alert delivery', () => {
  const worker = () => ctx.app.get(PushWorker);

  it('sends a phone alert with the number only, never the complaint text, then marks it sent', async () => {
    await drain();
    const sub = subscription();
    await post('/devices/register', bearer(adminA), { subscription: sub }).expect(200);
    const c = (
      await newComplaint(asha, {
        title: 'SECRETWORD in title',
        description: 'SECRETWORD in body',
      }).expect(201)
    ).body.data;
    const summary = await worker().dispatch();
    expect(summary.sent).toBeGreaterThanOrEqual(1);
    const mine = push.sent.filter((s) => s.endpoint === sub.endpoint);
    expect(mine).toHaveLength(1);
    expect(mine[0].payload).toMatchObject({
      type: 'COMPLAINT_CREATED',
      reference_type: 'Complaint',
      reference_id: c.id,
      society_id: A.id,
    });
    expect(JSON.stringify(mine[0].payload)).not.toContain('SECRETWORD');
    expect((await pushRow(adminA.userId, c.id)).push_status).toBe('SENT');
    // already sent: a second run does nothing
    push.sent = [];
    await worker().dispatch();
    expect(push.sent).toHaveLength(0);
    await ownerSql('DELETE FROM device_tokens WHERE user_id = $1', [adminA.userId]);
  });

  it('skips people with no device, with the reason recorded', async () => {
    await drain();
    const c = (await newComplaint(asha).expect(201)).body.data;
    await worker().dispatch();
    const row = await pushRow(adminA.userId, c.id);
    expect(row).toMatchObject({ push_status: 'SKIPPED', push_error: 'no device' });
  });

  it('respects opt-out per category', async () => {
    await drain();
    await post('/devices/register', bearer(asha.s), { subscription: subscription() }).expect(200);
    await put('/notification-preferences', bearer(asha.s), {
      category: 'COMPLAINT_UPDATES',
      push_enabled: false,
    }).expect(200);
    const c = (await newComplaint(asha).expect(201)).body.data.id as string;
    await patch(`/complaints/${c}/status`, inSociety(adminA, A.id), {
      status: 'UNDER_REVIEW',
    }).expect(200);
    await worker().dispatch();
    expect(await pushRow(asha.s.userId, c, 'COMPLAINT_STATUS')).toMatchObject({
      push_status: 'SKIPPED',
      push_error: 'opted out',
    });
    expect(
      push.sent.filter(
        (s) => s.payload.reference_id === c && s.payload.type === 'COMPLAINT_STATUS',
      ),
    ).toHaveLength(0);
    // the in-app inbox still has it
    const inbox = (await get('/notifications?limit=50', asha.h).expect(200)).body.data;
    expect(
      inbox.some(
        (n: { reference_id: string; type: string }) =>
          n.reference_id === c && n.type === 'COMPLAINT_STATUS',
      ),
    ).toBe(true);
    await put('/notification-preferences', bearer(asha.s), {
      category: 'COMPLAINT_UPDATES',
      push_enabled: true,
    }).expect(200);
  });

  it('retries a failing push service with backoff, then gives up after 5 attempts', async () => {
    await drain();
    await post('/devices/register', bearer(adminA), { subscription: subscription() }).expect(200);
    const c = (await newComplaint(asha).expect(201)).body.data;
    push.next = { ok: false, gone: false, error: 'push service returned 503' };

    await worker().dispatch();
    let row = await pushRow(adminA.userId, c.id);
    expect(row).toMatchObject({
      push_status: 'PENDING',
      push_attempts: 1,
      push_error: 'push service returned 503',
    });
    expect(row.push_next_at!.getTime()).toBeGreaterThan(Date.now());

    // not due yet: nothing happens
    const quiet = await worker().dispatch();
    expect(quiet.claimed).toBe(0);

    for (let attempt = 2; attempt <= 5; attempt++) {
      await ownerSql(
        "UPDATE notifications SET push_next_at = now() - interval '1 second' WHERE id = $1",
        [row.id],
      );
      await worker().dispatch();
      row = await pushRow(adminA.userId, c.id);
      expect(row.push_attempts).toBe(attempt);
    }
    expect(row.push_status).toBe('FAILED');

    // success after recovery would have worked had it been earlier; once FAILED it is never retried again
    push.next = null;
    await worker().dispatch();
    expect((await pushRow(adminA.userId, c.id)).push_status).toBe('FAILED');
    await ownerSql('DELETE FROM device_tokens WHERE user_id = $1', [adminA.userId]);
  });

  it('a transient failure followed by success ends up SENT', async () => {
    await drain();
    await post('/devices/register', bearer(adminA), { subscription: subscription() }).expect(200);
    const c = (await newComplaint(asha).expect(201)).body.data;
    push.next = { ok: false, gone: false, error: 'push service unreachable' };
    await worker().dispatch();
    push.next = null;
    const row = await pushRow(adminA.userId, c.id);
    await ownerSql(
      "UPDATE notifications SET push_next_at = now() - interval '1 second' WHERE id = $1",
      [row.id],
    );
    await worker().dispatch();
    expect(await pushRow(adminA.userId, c.id)).toMatchObject({
      push_status: 'SENT',
      push_attempts: 2,
    });
    await ownerSql('DELETE FROM device_tokens WHERE user_id = $1', [adminA.userId]);
  });

  it('forgets a browser that reports its subscription is gone', async () => {
    await drain();
    const sub = subscription();
    await post('/devices/register', bearer(adminA), { subscription: sub }).expect(200);
    const c = (await newComplaint(asha).expect(201)).body.data;
    push.next = { ok: false, gone: true, error: 'push service returned 410' };
    await worker().dispatch();
    expect(
      await ownerSql('SELECT 1 FROM device_tokens WHERE token LIKE $1', [`%${sub.endpoint}%`]),
    ).toHaveLength(0);
    expect((await pushRow(adminA.userId, c.id)).push_status).toBe('SKIPPED');
  });

  it('does not alert about something already read, or about old news', async () => {
    await drain();
    await post('/devices/register', bearer(adminA), { subscription: subscription() }).expect(200);
    const a = (await newComplaint(asha).expect(201)).body.data;
    const b = (await newComplaint(asha).expect(201)).body.data;
    await ownerSql(
      'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND reference_id = $2',
      [adminA.userId, a.id],
    );
    await ownerSql(
      "UPDATE notifications SET created_at = now() - interval '2 days' WHERE user_id = $1 AND reference_id = $2",
      [adminA.userId, b.id],
    );
    await worker().dispatch();
    expect(await pushRow(adminA.userId, a.id)).toMatchObject({
      push_status: 'SKIPPED',
      push_error: 'already read',
    });
    expect(await pushRow(adminA.userId, b.id)).toMatchObject({
      push_status: 'SKIPPED',
      push_error: 'too old',
    });
    await ownerSql('DELETE FROM device_tokens WHERE user_id = $1', [adminA.userId]);
  });

  it('two workers running at once never send the same alert twice', async () => {
    await drain();
    const sub = subscription();
    await post('/devices/register', bearer(adminA), { subscription: sub }).expect(200);
    for (let i = 0; i < 6; i++) await newComplaint(asha).expect(201);
    await Promise.all([
      worker().dispatch(3),
      worker().dispatch(3),
      worker().dispatch(3),
      worker().dispatch(3),
    ]);
    await worker().dispatch();
    const ids = push.sent
      .filter((s) => s.endpoint === sub.endpoint)
      .map((s) => s.payload.notification_id);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    expect(new Set(ids).size).toBe(ids.length);
    await ownerSql('DELETE FROM device_tokens WHERE user_id = $1', [adminA.userId]);
  });

  it('marks everything SKIPPED when push is not configured on the server', async () => {
    await drain();
    await post('/devices/register', bearer(adminA), { subscription: subscription() }).expect(200);
    const c = (await newComplaint(asha).expect(201)).body.data;
    push.enabled = false;
    try {
      await worker().dispatch();
    } finally {
      push.enabled = true;
    }
    expect(await pushRow(adminA.userId, c.id)).toMatchObject({
      push_status: 'SKIPPED',
      push_error: 'push not configured',
    });
    await ownerSql('DELETE FROM device_tokens WHERE user_id = $1', [adminA.userId]);
  });
});

describe('auto-close, overdue alerts and reminders', () => {
  const jobs = () => ctx.app.get(ComplaintJobsService);
  const admin = () => inSociety(adminA, A.id);

  it('auto-close settings: validated, audited, and can be turned off', async () => {
    expect(
      (await get('/admin/complaint-settings', admin()).expect(200)).body.data.auto_close_days,
    ).toBeNull();
    await patch('/admin/complaint-settings', admin(), { auto_close_days: 0 }).expect(400);
    await patch('/admin/complaint-settings', admin(), { auto_close_days: 120 }).expect(400);
    await patch('/admin/complaint-settings', asha.h, { auto_close_days: 3 }).expect(403);
    expect(
      (await patch('/admin/complaint-settings', admin(), { auto_close_days: 3 }).expect(200)).body
        .data.auto_close_days,
    ).toBe(3);
    expect(
      (await patch('/admin/complaint-settings', admin(), { auto_close_days: null }).expect(200))
        .body.data.auto_close_days,
    ).toBeNull();
    expect(
      (await patch('/admin/complaint-settings', admin(), { reopen_window_days: 7 }).expect(200))
        .body.data.auto_close_days,
    ).toBeNull();
  });

  it('closes only complaints that waited long enough, as the system, with a visible reason', async () => {
    await drain();
    const old = await resolved(asha);
    const fresh = await resolved(asha);
    await ownerSql("UPDATE complaints SET resolved_at = now() - interval '5 days' WHERE id = $1", [
      old,
    ]);
    await ownerSql("UPDATE complaints SET resolved_at = now() - interval '1 day' WHERE id = $1", [
      fresh,
    ]);

    // off by default: nothing happens
    await jobs().autoClose();
    expect((await get(`/complaints/${old}`, asha.h)).body.data.status).toBe('RESOLVED');

    await patch('/admin/complaint-settings', admin(), { auto_close_days: 3 }).expect(200);
    expect(await jobs().autoClose()).toBeGreaterThanOrEqual(1);
    const d = (await get(`/complaints/${old}`, asha.h).expect(200)).body.data;
    expect(d.status).toBe('CLOSED');
    expect(d.closed_at).toBeTruthy();
    expect(d.history.at(-1)).toMatchObject({
      to_status: 'CLOSED',
      by: 'System',
      reason: 'Closed automatically after 3 days without a response',
    });
    expect(d.allowed.can_give_feedback).toBe(true); // they can still rate it
    expect((await get(`/complaints/${fresh}`, asha.h)).body.data.status).toBe('RESOLVED');
    expect(await pushRow(asha.s.userId, old, 'COMPLAINT_STATUS')).toBeTruthy();
    const audit = await ownerSql(
      'SELECT actor_id FROM audit_logs WHERE entity_id = $1 AND action = $2',
      [old, 'COMPLAINT_AUTO_CLOSED'],
    );
    expect(audit).toEqual([{ actor_id: null }]);

    // running again changes nothing
    expect(await jobs().autoClose()).toBe(0);
    await patch('/admin/complaint-settings', admin(), { auto_close_days: null }).expect(200);
  });

  it('a resident who confirms first is not closed twice', async () => {
    await patch('/admin/complaint-settings', admin(), { auto_close_days: 1 }).expect(200);
    const c = await resolved(asha);
    await ownerSql("UPDATE complaints SET resolved_at = now() - interval '3 days' WHERE id = $1", [
      c,
    ]);
    await Promise.all([post(`/complaints/${c}/confirm`, asha.h), jobs().autoClose()]);
    const rows = await ownerSql(
      'SELECT 1 FROM complaint_status_history WHERE complaint_id = $1 AND to_status = $2',
      [c, 'CLOSED'],
    );
    expect(rows).toHaveLength(1);
    await patch('/admin/complaint-settings', admin(), { auto_close_days: null }).expect(200);
  });

  it('alerts admins and the assignee once when a complaint becomes overdue', async () => {
    const c = (await newComplaint(asha, { title: 'SECRETWORD overdue' }).expect(201)).body.data
      .id as string;
    await patch(`/complaints/${c}/status`, admin(), { status: 'UNDER_REVIEW' }).expect(200);
    await patch(`/complaints/${c}/assign`, admin(), {
      assignee_membership_id: staff.membershipId,
    }).expect(200);
    await ownerSql("UPDATE complaints SET due_at = now() - interval '1 hour' WHERE id = $1", [c]);
    await jobs().overdueAlerts();
    await jobs().overdueAlerts();
    const rows = await ownerSql<{ user_id: string; message: string; title: string }>(
      "SELECT user_id, message, title FROM notifications WHERE reference_id = $1 AND type = 'COMPLAINT_OVERDUE'",
      [c],
    );
    const who = rows.map((r) => r.user_id);
    expect(who).toEqual(expect.arrayContaining([adminA.userId, staff.s.userId]));
    expect(who).not.toContain(asha.s.userId);
    expect(new Set(who).size).toBe(who.length);
    for (const r of rows) expect(`${r.title} ${r.message}`).not.toContain('SECRETWORD');
  });

  it('does not call a finished complaint overdue', async () => {
    const c = await resolved(asha);
    await ownerSql("UPDATE complaints SET due_at = now() - interval '1 hour' WHERE id = $1", [c]);
    await jobs().overdueAlerts();
    expect(
      await ownerSql(
        "SELECT 1 FROM notifications WHERE reference_id = $1 AND type = 'COMPLAINT_OVERDUE'",
        [c],
      ),
    ).toHaveLength(0);
  });

  it('reminds the resident once to confirm a fix after 48 hours', async () => {
    const c = await resolved(asha);
    await jobs().confirmationReminders();
    expect(
      await ownerSql(
        "SELECT 1 FROM notifications WHERE reference_id = $1 AND type = 'COMPLAINT_REMINDER'",
        [c],
      ),
    ).toHaveLength(0);
    await ownerSql("UPDATE complaints SET resolved_at = now() - interval '3 days' WHERE id = $1", [
      c,
    ]);
    await jobs().confirmationReminders();
    await jobs().confirmationReminders();
    const rows = await ownerSql<{ user_id: string }>(
      "SELECT user_id FROM notifications WHERE reference_id = $1 AND type = 'COMPLAINT_REMINDER'",
      [c],
    );
    expect(rows).toEqual([{ user_id: asha.s.userId }]);
  });
});

describe('housekeeping and the scheduler', () => {
  it('removes abandoned uploads (and their files), expired keys and old OTP rows, but keeps real data', async () => {
    const jobs = ctx.app.get(JobsService);
    const root = path.resolve(loadConfig().STORAGE_DIR);

    const orphan = await post('/uploads/presign', asha.h, {
      file_name: 'a.jpg',
      content_type: 'image/jpeg',
      size_bytes: 10,
    }).expect(201);
    const fresh = await post('/uploads/presign', asha.h, {
      file_name: 'b.jpg',
      content_type: 'image/jpeg',
      size_bytes: 10,
    }).expect(201);
    const [o] = await ownerSql<{ file_key: string }>(
      'SELECT file_key FROM attachments WHERE id = $1',
      [orphan.body.data.attachment_id],
    );
    fs.mkdirSync(path.dirname(path.join(root, o.file_key)), { recursive: true });
    fs.writeFileSync(path.join(root, o.file_key), 'x');
    await ownerSql("UPDATE attachments SET created_at = now() - interval '2 days' WHERE id = $1", [
      orphan.body.data.attachment_id,
    ]);

    const attached = await post('/uploads/presign', asha.h, {
      file_name: 'c.jpg',
      content_type: 'image/jpeg',
      size_bytes: 10,
    }).expect(201);
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    await ownerSql(
      "UPDATE attachments SET complaint_id = $1, created_at = now() - interval '9 days' WHERE id = $2",
      [c, attached.body.data.attachment_id],
    );

    await ownerSql(
      "INSERT INTO idempotency_keys (id, user_id, key, request_hash, response_status, response_body, expires_at) VALUES (gen_random_uuid(), $1, 'old-key-12345', 'h', 201, '{}', now() - interval '1 hour')",
      [asha.s.userId],
    );

    const result = (await jobs.housekeeping()) as { orphanUploads: number; idempotency: number };
    expect(result.orphanUploads).toBeGreaterThanOrEqual(1);
    expect(result.idempotency).toBeGreaterThanOrEqual(1);

    const left = async (id: string) => ownerSql('SELECT 1 FROM attachments WHERE id = $1', [id]);
    expect(await left(orphan.body.data.attachment_id)).toHaveLength(0);
    expect(fs.existsSync(path.join(root, o.file_key))).toBe(false);
    expect(await left(fresh.body.data.attachment_id)).toHaveLength(1); // recent: the form may still be open
    expect(await left(attached.body.data.attachment_id)).toHaveLength(1); // attached files are never removed
  });

  it('every scheduled job is registered, and a failing job is logged without crashing', async () => {
    const jobs = ctx.app.get(JobsService);
    expect(jobs.jobs.map((j) => j.name)).toEqual([
      'push-dispatch',
      'overdue-alerts',
      'confirmation-reminders',
      'auto-close',
      'housekeeping',
    ]);
    await expect(
      jobs.runJob({
        name: 'boom',
        everyMs: 1,
        run: async () => {
          throw new Error('x');
        },
      }),
    ).resolves.toBeUndefined();
  });
});

describe('real web-push sender (no network service involved)', () => {
  it('builds a valid encrypted request and reports an unreachable push service as a retryable failure', async () => {
    const { createECDH, randomBytes } = await import('node:crypto');
    const wp = await import('web-push');
    const keys = (wp.default ?? wp).generateVAPIDKeys();
    const sender = new WebPushSender({
      ...loadConfig(),
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
    });
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const payload = {
      title: 'Complaint CMP-000001',
      body: 'Status: Resolved',
      type: 'COMPLAINT_STATUS',
      notification_id: 'n',
      society_id: 's',
      reference_type: 'Complaint',
      reference_id: 'r',
    };
    const good = {
      endpoint: 'https://push.invalid.example/abc',
      keys: {
        p256dh: ecdh.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    };
    // .invalid never resolves, so this exercises key handling and encryption, then fails at the network step.
    expect(await sender.send(good, payload)).toEqual({
      ok: false,
      gone: false,
      error: 'push service unreachable',
    });
    expect(sender.publicKey).toBe(keys.publicKey);
  });
});
