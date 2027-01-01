// End-to-end check of the running stack: Next BFF (cookies + proxy) -> API -> Postgres.
/**
 * Full-stack smoke test of a RUNNING system (not part of pnpm test; it needs everything started):
 *   1. pnpm db:embedded (or docker), pnpm db:migrate
 *   2. pnpm --filter @amigo/api platform create-society --name "Sunrise Heights" --code SUNRISE \n *        --admin-mobile +919811111111 --admin-name "Ravi Kumar"        (first run only)
 *   3. pnpm build, then start the API with its output in .api-dev.log (OTP_DEV_MODE=true prints codes there)
 *      and 'next start' for resident-web (3000), admin-web (3001) and provider-web (3002), platform-web (3003) ('next dev' works too);
 *      a platform admin with mobile +919800000000 must exist
 *   4. pnpm e2e:stack
 * Uses fresh building/mobile values every run, so it is safe to repeat.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const RESIDENT = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const LOG = fileURLToPath(new URL('../.api-dev.log', import.meta.url));
const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';
const DEMO = await fetch(`${API}/auth/demo`)
  .then((r) => r.json())
  .then((j) => j.data)
  .catch(() => null);
const demoCodeFor = (mobile) =>
  DEMO?.enabled && DEMO.accounts.some((a) => a.mobile === mobile) ? DEMO.code : null;
const results = [];
const RUN = Math.random().toString(36).slice(2, 7).toUpperCase();
const RES_MOBILE = '+9198' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  <-- ' + extra}`);
};

class Browser {
  constructor(base) {
    this.base = base;
    this.jar = new Map();
    this.raw = [];
  }
  cookieHeader() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  absorb(res) {
    for (const sc of res.headers.getSetCookie()) {
      this.raw.push(sc);
      const [pair] = sc.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      const val = pair.slice(i + 1);
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(sc) || val === '') this.jar.delete(name);
      else this.jar.set(name, val);
    }
  }
  async fetch(path, { method = 'GET', body, headers = {}, csrf = true, societyId } = {}) {
    const res = await fetch(this.base + path, {
      method,
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        cookie: this.cookieHeader(),
        ...(csrf && method !== 'GET' ? { 'x-amigo-csrf': '1' } : {}),
        ...(societyId ? { 'x-society-id': societyId } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.absorb(res);
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* html */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
}

function latestOtp(mobile) {
  const lines = fs
    .readFileSync(LOG, 'utf8')
    .split('\n')
    .filter((l) => l.includes(`OTP for ${mobile} is`));
  const m = lines.at(-1)?.match(/is (\d{6})/);
  return m?.[1];
}

async function signIn(b, mobile) {
  const r1 = await b.fetch('/api/auth/otp/request', { method: 'POST', body: { mobile } });
  if (r1.status !== 200) throw new Error(`otp request failed ${r1.status} ${r1.text}`);
  await new Promise((r) => setTimeout(r, 300));
  const otp = demoCodeFor(mobile) ?? latestOtp(mobile);
  const r2 = await b.fetch('/api/auth/otp/verify', { method: 'POST', body: { mobile, otp } });
  return { r1, r2 };
}

const api = (b, path, opts) => b.fetch(`/api/proxy${path}`, opts);

/** The app's own "page not found" screen, not Next's default one. */
async function notFoundShown(b) {
  const r = await b.fetch('/this-page-does-not-exist');
  const text = r.text.replaceAll('<!-- -->', '').replaceAll('&#x27;', "'");
  return { ok: r.status === 404 && text.includes("We couldn't find that page"), status: r.status };
}

// ---------------------------------------------------------------- pages
const anon = new Browser(ADMIN);
const home = await anon.fetch('/');
check(
  'admin: protected page redirects anonymous visitor to /login',
  home.status === 307 && home.headers.get('location')?.endsWith('/login'),
  `${home.status} ${home.headers.get('location')}`,
);
const loginPage = await anon.fetch('/login');
check(
  'admin: login page renders',
  loginPage.status === 200 && loginPage.text.includes('Send code'),
);
const resLogin = await new Browser(RESIDENT).fetch('/login');
check(
  'resident: login page renders, mobile-first viewport',
  resLogin.status === 200 && /viewport/.test(resLogin.text),
);
const manifest = await new Browser(RESIDENT).fetch('/manifest.webmanifest');
check(
  'resident: PWA manifest served',
  manifest.status === 200 && manifest.json?.display === 'standalone',
);

// ---------------------------------------------------------------- install, security headers, demo
const APPS = [
  { app: 'resident', base: RESIDENT, name: 'Amigo' },
  { app: 'admin', base: ADMIN, name: 'Amigo Society Office' },
  { app: 'provider', base: 'http://localhost:3002', name: 'Amigo Jobs' },
];
for (const { app, base, name } of APPS) {
  const b = new Browser(base);
  const page = await b.fetch('/install');
  check(
    `${app}: public install page renders without signing in`,
    page.status === 200 &&
      page.text.replaceAll('<!-- -->', '').includes(`Get ${name} on your phone`),
    `${page.status}`,
  );
  const m = await b.fetch('/manifest.webmanifest');
  const icons = m.json?.icons ?? [];
  check(
    `${app}: manifest is installable (standalone, 192 + 512 + maskable icons)`,
    m.status === 200 &&
      m.json.display === 'standalone' &&
      icons.some((i) => i.sizes === '192x192') &&
      icons.some((i) => i.sizes === '512x512') &&
      icons.some((i) => i.purpose === 'maskable'),
    m.text.slice(0, 200),
  );
  const files = await Promise.all(
    [...icons.map((i) => i.src), '/apple-touch-icon.png', '/icon.svg', '/offline.html'].map((p) =>
      fetch(base + p).then((r) => r.status),
    ),
  );
  check(
    `${app}: every icon and the offline page are served`,
    files.every((st) => st === 200),
    files.join(','),
  );
  const offline = await fetch(base + '/offline.html').then((r) => r.text());
  check(
    `${app}: offline page names the app`,
    offline.includes(`${name} needs an internet connection`),
  );
  // The privacy policy and terms are public (the sign-in line links to them) and carry the app's own text.
  for (const [path, title] of [
    ['/privacy', 'Privacy Policy'],
    ['/terms', 'Terms of Use'],
  ]) {
    const page = await new Browser(base).fetch(path);
    check(
      `${app}: ${path} is public and shows the ${title}`,
      page.status === 200 && page.text.includes(title) && page.text.includes('Amigo OS'),
      String(page.status),
    );
  }
  // Android shows a richer install sheet when the manifest has phone-shaped screenshots.
  const shots = m.json?.screenshots ?? [];
  const shotOk = await Promise.all(
    shots.map(async (shot) => {
      const r = await fetch(base + shot.src);
      const png = Buffer.from(await r.arrayBuffer());
      return (
        r.status === 200 &&
        png.length > 24 &&
        `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}` === shot.sizes
      );
    }),
  );
  check(
    `${app}: install sheet screenshots are served at their declared sizes`,
    shots.some((shot) => shot.form_factor === 'narrow') && shotOk.every(Boolean),
    JSON.stringify(shots.map((shot) => [shot.src, shot.sizes])),
  );
  const sw = await fetch(base + '/sw.js');
  const swText = await sw.text();
  check(
    `${app}: service worker is served uncached and caches only the offline page`,
    sw.status === 200 &&
      /no-cache/.test(sw.headers.get('cache-control') ?? '') &&
      swText.includes('caches.match(OFFLINE_URL)') &&
      !/cache.put|addAll/.test(swText),
  );
  const h = page.headers;
  const csp = h.get('content-security-policy') ?? '';
  check(
    `${app}: security headers (CSP, no framing, nosniff, referrer, permissions)`,
    /default-src 'self'/.test(csp) &&
      /frame-ancestors 'none'/.test(csp) &&
      /object-src 'none'/.test(csp) &&
      h.get('x-frame-options') === 'DENY' &&
      h.get('x-content-type-options') === 'nosniff' &&
      h.get('referrer-policy') === 'strict-origin-when-cross-origin' &&
      /microphone=()/.test(h.get('permissions-policy') ?? ''),
    csp,
  );
  const login = await b.fetch('/login');
  const demoMobile = DEMO?.enabled ? DEMO.accounts.find((a) => a.app === app)?.mobile : null;
  check(
    `${app}: login shows the demo pass only when the API is a demo`,
    demoMobile
      ? login.text.includes('Use the demo account') && login.text.includes(DEMO.code)
      : !login.text.includes('Use the demo account'),
  );
  const missing = await notFoundShown(b);
  check(
    `${app}: unknown page shows the app's not-found screen`,
    missing.ok,
    String(missing.status),
  );
}
const jobsApp = new Browser('http://localhost:3002');
const jobsManifest = (await jobsApp.fetch('/manifest.webmanifest')).json;
check(
  'provider: install shortcuts open jobs and alerts',
  (jobsManifest?.shortcuts ?? []).map((sc) => sc.url).join(',') === '/,/notifications',
);
const jobsLogin = await jobsApp.fetch('/login');
check(
  "provider: the phone's status bar takes the app bar's dark colour",
  jobsLogin.text.includes('<meta name="theme-color" content="#14201e"/>'),
  jobsLogin.text.match(/<meta name="theme-color"[^>]*>/)?.[0],
);
const platformLogin = await new Browser('http://localhost:3003').fetch('/login');
check(
  'platform: login never offers a demo account',
  platformLogin.status === 200 && !platformLogin.text.includes('Use the demo account'),
);
const platformIcon = await fetch('http://localhost:3003/icon.svg');
check(
  'platform: the staff console has an icon (no favicon 404)',
  platformIcon.status === 200 && (platformIcon.headers.get('content-type') ?? '').includes('svg'),
  String(platformIcon.status),
);
const platformMissing = await notFoundShown(new Browser('http://localhost:3003'));
check(
  "platform: unknown page shows the app's not-found screen",
  platformMissing.ok,
  String(platformMissing.status),
);
const cron = await fetch(`${API}/internal/jobs/run`);
check(
  'API: background-jobs endpoint refuses callers without the cron secret',
  cron.status === 401 || cron.status === 404,
  String(cron.status),
);
if (DEMO?.enabled) {
  // A wrong code must still fail for a demo number.
  const wrong = await new Browser(ADMIN).fetch('/api/auth/otp/verify', {
    method: 'POST',
    body: { mobile: DEMO.accounts[0].mobile, otp: DEMO.code === '000000' ? '111111' : '000000' },
  });
  check('demo: a wrong code is still rejected', wrong.status === 401, String(wrong.status));
}

// ---------------------------------------------------------------- admin session
const admin = new Browser(ADMIN);
const { r2: adminLogin } = await signIn(admin, '+919811111111');
const adminMissing = await notFoundShown(admin);
check(
  'admin (signed in): unknown page shows the not-found screen',
  adminMissing.ok,
  String(adminMissing.status),
);
check(
  'admin: OTP login succeeds',
  adminLogin.status === 200 && adminLogin.json?.success === true,
  adminLogin.text,
);
check(
  'admin: tokens are NOT in the response body',
  !/access_token|refresh_token/.test(adminLogin.text),
);
const flags = admin.raw.join('\n');
check(
  'admin: session cookies are httpOnly + SameSite=Lax',
  admin.raw.length === 2 && admin.raw.every((c) => /httponly/i.test(c) && /samesite=lax/i.test(c)),
  flags,
);

const noCsrf = await api(admin, '/admin/buildings', {
  method: 'POST',
  body: { name: 'X', code: 'X' },
  csrf: false,
});
check(
  'proxy: state-changing request without CSRF header is blocked (403)',
  noCsrf.status === 403,
  noCsrf.text,
);

const me = await api(admin, '/auth/me');
const adminMem = me.json?.data?.memberships?.[0];
const societyId = adminMem?.society?.id;
check(
  'admin: /auth/me via proxy shows ACTIVE SOCIETY_ADMIN of Sunrise Heights',
  adminMem?.membership?.role === 'SOCIETY_ADMIN' && adminMem?.society?.code === 'SUNRISE',
  me.text,
);

const bld = await api(admin, '/admin/buildings', {
  method: 'POST',
  body: { name: 'Tower ' + RUN, code: 'T' + RUN },
  societyId,
});
check('admin: create building', bld.status === 201, bld.text);
const gen = await api(admin, `/admin/buildings/${bld.json?.data?.id}/flats/generate`, {
  method: 'POST',
  body: { from_floor: 1, to_floor: 4, flats_per_floor: 3 },
  societyId,
});
check('admin: generate 12 flats', gen.json?.data?.created === 12, gen.text);
const flats = await api(admin, `/admin/flats?building_id=${bld.json?.data?.id}&limit=100`, {
  societyId,
});
const flat = flats.json?.data?.find((f) => f.flat_number === '203');
check('admin: flats listed (incl. 203)', flats.json?.data?.length === 12 && !!flat);

const inv = await api(admin, '/admin/invitations', {
  method: 'POST',
  body: { role: 'RESIDENT', max_uses: 20, expires_in_days: 14 },
  societyId,
});
const code = inv.json?.data?.code;
check(
  'admin: create invitation code (XXXX-XXXX)',
  /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code ?? ''),
  inv.text,
);

// ---------------------------------------------------------------- resident journey
const resident = new Browser(RESIDENT);
await signIn(resident, RES_MOBILE);
const residentMissing = await notFoundShown(resident);
check(
  'resident (signed in): unknown page shows the not-found screen',
  residentMissing.ok,
  String(residentMissing.status),
);
const meR0 = await api(resident, '/auth/me');
check('resident: new user has no societies yet', meR0.json?.data?.memberships?.length === 0);

const wrong = await api(resident, '/invitations/validate', {
  method: 'POST',
  body: { code: 'ZZZZ-ZZZZ' },
});
check(
  'resident: wrong code -> generic INVALID_INVITATION',
  wrong.status === 404 && wrong.json?.error?.code === 'INVALID_INVITATION',
);
const prev = await api(resident, '/invitations/validate', {
  method: 'POST',
  body: { code: code.toLowerCase() },
});
check(
  'resident: valid code previews society + flat picker',
  prev.json?.data?.society?.name === 'Sunrise Heights' &&
    prev.json?.data?.buildings?.[0]?.flats?.length === 12,
  prev.text,
);

const join = await api(resident, `/societies/${societyId}/memberships`, {
  method: 'POST',
  body: { code, flat_id: flat.id, relationship: 'TENANT', name: 'Asha Verma' },
});
check(
  'resident: join request creates PENDING membership',
  join.status === 201 && join.json?.data?.status === 'PENDING',
  join.text,
);
const meR1 = await api(resident, '/auth/me');
const pend = meR1.json?.data?.memberships?.[0];
check(
  'resident: sees "pending" with their flat (203) and name',
  pend?.membership?.status === 'PENDING' &&
    pend?.membership?.flat?.flat_number === '203' &&
    meR1.json?.data?.user?.name === 'Asha Verma',
  meR1.text,
);
const blocked = await api(resident, `/societies/${societyId}`);
check('resident: pending member cannot open the society yet (404)', blocked.status === 404);
const adminRoute = await api(resident, '/admin/buildings', { societyId });
check('resident: cannot use admin routes (404 while pending)', adminRoute.status === 404);

// ---------------------------------------------------------------- approval
const pending = await api(admin, '/memberships?status=PENDING', { societyId });
const target = pending.json?.data?.find((m) => m.user.mobile === RES_MOBILE);
check(
  'admin: sees the applicant in the pending list with mobile + flat',
  target?.flat?.flat_number === '203' && target?.user?.name === 'Asha Verma',
  pending.text,
);
const approve = await api(admin, `/memberships/${target?.id}`, {
  method: 'PATCH',
  body: { status: 'ACTIVE' },
  societyId,
});
check(
  'admin: approve',
  approve.status === 200 && approve.json?.data?.status === 'ACTIVE',
  approve.text,
);

const meR2 = await api(resident, '/auth/me');
check('resident: now ACTIVE', meR2.json?.data?.memberships?.[0]?.membership?.status === 'ACTIVE');
const ownFlats = await api(resident, `/societies/${societyId}/flats`);
check(
  'resident: sees only their own flat',
  ownFlats.json?.data?.length === 1 && ownFlats.json.data[0].flat_number === '203',
  ownFlats.text,
);
const stillNo = await api(resident, '/admin/buildings', { societyId });
check('resident: admin routes forbidden (403) once active', stillNo.status === 403, stillNo.text);
const otherSoc = await api(resident, '/societies/00000000-0000-4000-8000-000000000000');
check('resident: unknown society id -> 404', otherSoc.status === 404);

// ---------------------------------------------------------------- pages with a session
const homeR = await resident.fetch('/');
check('resident: home page renders for signed-in user', homeR.status === 200);
const joinPage = await resident.fetch('/join');
check(
  'resident: join page renders',
  joinPage.status === 200 && joinPage.text.includes('Join your society'),
);
const struct = await admin.fetch('/structure');
check('admin: structure page renders', struct.status === 200);

// ---------------------------------------------------------------- session refresh
admin.jar.delete('amigo_admin_at'); // simulate the access token expiring
const before = admin.jar.get('amigo_admin_rt');
const refreshed = await api(admin, '/admin/dashboard', { societyId });
check(
  'admin: expired access token is refreshed transparently',
  refreshed.status === 200 && refreshed.json?.data?.total_flats >= 12,
  refreshed.text,
);
check(
  'admin: refresh token was rotated',
  admin.jar.get('amigo_admin_rt') && admin.jar.get('amigo_admin_rt') !== before,
);

admin.jar.delete('amigo_admin_at');
const burst = await Promise.all(
  Array.from({ length: 6 }, () => api(admin, '/admin/dashboard', { societyId })),
);
check(
  'admin: 6 parallel requests with an expired token all succeed (single refresh)',
  burst.every((r) => r.status === 200),
  burst.map((r) => r.status).join(','),
);
const afterBurst = await api(admin, '/auth/me');
check(
  'admin: still signed in after the burst (not mistaken for token theft)',
  afterBurst.status === 200,
);

// ---------------------------------------------------------------- complaints (Sprint 3)
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 1)]);

for (const [app, path] of [
  [resident, '/report'],
  [resident, '/requests'],
  [resident, '/notifications'],
  [resident, '/profile'],
]) {
  // These screens render on the client after /auth/me loads, so the server HTML only has to be a valid 200 page shell.
  const r = await app.fetch(path);
  check(
    `resident: ${path} page renders`,
    r.status === 200 && r.text.includes('<html'),
    `${r.status}`,
  );
}
for (const path of ['/complaints', '/settings', '/notifications']) {
  const r = await admin.fetch(path);
  check(`admin: ${path} page renders`, r.status === 200, `${r.status}`);
}

const cats = await api(resident, '/complaint-categories', { societyId });
check('resident: sees the 9 default categories', cats.json?.data?.length === 9, cats.text);

// Staff member joins by invitation and is approved.
const staffInv = await api(admin, '/admin/invitations', {
  method: 'POST',
  body: { role: 'MAINTENANCE_STAFF', max_uses: 1, expires_in_days: 7 },
  societyId,
});
const STAFF_MOBILE = '+9197' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const staff = new Browser(ADMIN);
await signIn(staff, STAFF_MOBILE);
const staffJoin = await api(staff, `/societies/${societyId}/memberships`, {
  method: 'POST',
  body: { code: staffInv.json?.data?.code, name: 'Sunil ' + RUN },
});
if (staffJoin.json?.data?.status !== 'ACTIVE') {
  await api(admin, `/memberships/${staffJoin.json?.data?.id}`, {
    method: 'PATCH',
    body: { status: 'ACTIVE' },
    societyId,
  });
}
check('staff: joined and active', staffJoin.status === 201, staffJoin.text);

// Photo upload: the browser sends the bytes straight to the API's signed URL (cross-origin), so CORS must allow it.
const pre = await api(resident, '/uploads/presign', {
  method: 'POST',
  body: { file_name: 'leak.jpg', content_type: 'image/jpeg', size_bytes: JPEG.length },
  societyId,
});
check(
  'resident: presign returns a signed upload URL',
  pre.status === 201 && !!pre.json?.data?.upload_url,
  pre.text,
);
const preflight = await fetch(pre.json.data.upload_url, {
  method: 'OPTIONS',
  headers: {
    origin: RESIDENT,
    'access-control-request-method': 'PUT',
    'access-control-request-headers': 'content-type',
  },
});
check(
  'CORS: browser may PUT the photo from the resident origin',
  preflight.status < 300 && preflight.headers.get('access-control-allow-origin') === RESIDENT,
  `${preflight.status} ${preflight.headers.get('access-control-allow-origin')}`,
);
const put = await fetch(pre.json.data.upload_url, {
  method: 'PUT',
  headers: { 'content-type': 'image/jpeg', origin: RESIDENT },
  body: JPEG,
});
check('resident: photo uploaded to storage', put.status === 200, `${put.status}`);

const report = await api(resident, '/complaints', {
  method: 'POST',
  societyId,
  headers: { 'idempotency-key': 'e2e-' + RUN + '-1' },
  body: {
    category_id: cats.json.data[0].id,
    title: 'Leak ' + RUN,
    description: 'Water dripping from ceiling',
    location_type: 'INSIDE_FLAT',
    priority: 'HIGH',
    attachment_ids: [pre.json.data.attachment_id],
  },
});
const cid = report.json?.data?.id;
check(
  'resident: report a problem with a photo',
  report.status === 201 && /^CMP-\d{6}$/.test(report.json?.data?.complaint_number ?? ''),
  report.text,
);
const retry = await api(resident, '/complaints', {
  method: 'POST',
  societyId,
  headers: { 'idempotency-key': 'e2e-' + RUN + '-1' },
  body: {
    category_id: cats.json.data[0].id,
    title: 'Leak ' + RUN,
    description: 'Water dripping from ceiling',
    location_type: 'INSIDE_FLAT',
    priority: 'HIGH',
    attachment_ids: [pre.json.data.attachment_id],
  },
});
check(
  'resident: retrying the same submission returns the same complaint (Idempotency-Key through the proxy)',
  retry.json?.data?.id === cid,
  retry.text,
);

const mine = await api(resident, '/complaints?tab=open', { societyId });
check(
  'resident: complaint appears in My requests',
  mine.json?.data?.some((c) => c.id === cid),
);
const adminList = await api(admin, `/complaints?unassigned=true&q=${RUN}`, { societyId });
check(
  'admin: complaint arrives in the queue',
  adminList.json?.data?.some((c) => c.id === cid),
  adminList.text,
);
const adminAlerts = await api(admin, '/notifications?unread=true&limit=50', { societyId });
check(
  'admin: gets a "new complaint" alert without the complaint text',
  adminAlerts.json?.data?.some((n) => n.reference_id === cid && !n.message.includes('Leak')),
  adminAlerts.text,
);

const view = await api(resident, `/complaints/${cid}`, { societyId });
const att = view.json?.data?.attachments?.[0];
const link = await api(resident, `/attachments/${att?.id}/url`, { societyId });
const img = await fetch(link.json?.data?.url, { headers: { origin: RESIDENT } });
check(
  'resident: photo is viewable through a signed link',
  img.status === 200 &&
    img.headers.get('x-content-type-options') === 'nosniff' &&
    Buffer.from(await img.arrayBuffer()).equals(JPEG),
);

check(
  'admin: review -> assign to staff',
  (
    await api(admin, `/complaints/${cid}/status`, {
      method: 'PATCH',
      body: { status: 'UNDER_REVIEW' },
      societyId,
    })
  ).status === 200,
);
const assignees = await api(admin, '/admin/assignees', { societyId });
const sunil = assignees.json?.data?.find((a) => a.name === 'Sunil ' + RUN);
check('admin: staff appears in the assignee list', !!sunil, assignees.text);
check(
  'admin: assign',
  (
    await api(admin, `/complaints/${cid}/assign`, {
      method: 'PATCH',
      body: { assignee_membership_id: sunil.membership_id },
      societyId,
    })
  ).status === 200,
);

const staffList = await api(staff, '/complaints', { societyId });
check(
  'staff: sees only the complaint assigned to them',
  staffList.json?.data?.length === 1 && staffList.json.data[0].id === cid,
  staffList.text,
);
check(
  'staff: cannot read audit logs or settings (403)',
  (await api(staff, '/admin/audit-logs', { societyId })).status === 403 &&
    (await api(staff, '/admin/complaint-settings', { societyId })).status === 403,
);
check(
  'staff: starts work',
  (
    await api(staff, `/complaints/${cid}/status`, {
      method: 'PATCH',
      body: { status: 'IN_PROGRESS' },
      societyId,
    })
  ).status === 200,
);
await api(admin, `/complaints/${cid}/comments`, {
  method: 'POST',
  body: { body: 'INTERNAL: check with vendor', visibility: 'ADMIN_INTERNAL' },
  societyId,
});
check(
  'staff: resolves',
  (
    await api(staff, `/complaints/${cid}/status`, {
      method: 'PATCH',
      body: { status: 'RESOLVED' },
      societyId,
    })
  ).status === 200,
);

const resView = await api(resident, `/complaints/${cid}`, { societyId });
check(
  'resident: sees RESOLVED, can confirm, and never sees internal notes or staff mobile',
  resView.json?.data?.status === 'RESOLVED' &&
    resView.json.data.allowed.can_confirm &&
    !resView.text.includes('INTERNAL') &&
    !resView.text.includes(STAFF_MOBILE),
);
const alerts = await api(resident, '/notifications/unread-count', { societyId });
check('resident: has unread alerts for the updates', alerts.json?.data?.count >= 3, alerts.text);
check(
  'resident: confirms the fix -> CLOSED',
  (await api(resident, `/complaints/${cid}/confirm`, { method: 'POST', body: {}, societyId }))
    .status === 200,
);
check(
  'resident: rates the service',
  (
    await api(resident, `/complaints/${cid}/feedback`, {
      method: 'POST',
      body: { rating: 5, comment: 'Quick' },
      societyId,
    })
  ).status === 201,
);
const stats = await api(admin, '/admin/complaint-stats', { societyId });
check(
  'admin: dashboard KPIs include the closed complaint and rating',
  stats.json?.data?.closed >= 1 && stats.json.data.average_rating > 0,
  stats.text,
);
const audit = await api(admin, `/admin/audit-logs?entity_id=${cid}`, { societyId });
check('admin: audit log shows who did what', audit.json?.data?.length >= 5, audit.text);

// ---------------------------------------------------------------- phone alerts + jobs (Sprint 4)
const pushCfg = await api(resident, '/devices/config');
check(
  'resident: phone alerts are configured on the server (VAPID key published)',
  pushCfg.json?.data?.push_enabled === true && pushCfg.json.data.vapid_public_key?.length > 40,
  pushCfg.text,
);
const fakeSub = {
  endpoint: `https://push.invalid.example/${RUN}`,
  keys: { p256dh: 'BPublicKeyPublicKeyPublicKey1234567890', auth: 'authsecret12345678' },
};
const reg = await api(resident, '/devices/register', {
  method: 'POST',
  body: { subscription: fakeSub },
});
check(
  'resident: registers a device through the proxy',
  reg.status === 200 && reg.json?.data?.registered === true,
  reg.text,
);
check(
  'resident: a non-https push endpoint is refused',
  (
    await api(resident, '/devices/register', {
      method: 'POST',
      body: { subscription: { ...fakeSub, endpoint: 'http://x.example/y' } },
    })
  ).status === 400,
);
const prefs = await api(resident, '/notification-preferences');
check(
  'resident: sees seven alert categories (notices included), all on',
  prefs.json?.data?.length === 7 && prefs.json.data.every((p) => p.push_enabled),
  prefs.text,
);
const off = await api(resident, '/notification-preferences', {
  method: 'PUT',
  body: { category: 'MESSAGES', push_enabled: false },
});
check(
  'resident: can switch a category off',
  off.json?.data?.find((p) => p.category === 'MESSAGES')?.push_enabled === false,
  off.text,
);
await api(resident, '/notification-preferences', {
  method: 'PUT',
  body: { category: 'MESSAGES', push_enabled: true },
});
const settings = await api(admin, '/admin/complaint-settings', {
  method: 'PATCH',
  societyId,
  body: { auto_close_days: 14 },
});
check(
  'admin: sets auto-close to 14 days',
  settings.json?.data?.auto_close_days === 14,
  settings.text,
);
const settingsOff = await api(admin, '/admin/complaint-settings', {
  method: 'PATCH',
  societyId,
  body: { auto_close_days: null },
});
check(
  'admin: turns auto-close off again',
  settingsOff.json?.data?.auto_close_days === null,
  settingsOff.text,
);
const swR = await fetch(`${RESIDENT}/sw.js`);
const swA = await fetch(`${ADMIN}/sw.js`);
check(
  'both apps serve a service worker that handles push and notification clicks',
  [await swR.text(), await swA.text()].every(
    (t) => t.includes("'push'") && t.includes('notificationclick'),
  ),
);

// ---------------------------------------------------------------- parking (Sprint 5)
const guardInv = await api(admin, '/admin/invitations', {
  method: 'POST',
  body: { role: 'SECURITY', max_uses: 1, expires_in_days: 7 },
  societyId,
});
const GUARD_MOBILE = '+9196' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const guard = new Browser(ADMIN);
await signIn(guard, GUARD_MOBILE);
const guardJoin = await api(guard, `/societies/${societyId}/memberships`, {
  method: 'POST',
  body: { code: guardInv.json?.data?.code, name: 'Gopal ' + RUN },
});
if (guardJoin.json?.data?.status !== 'ACTIVE') {
  await api(admin, `/memberships/${guardJoin.json?.data?.id}`, {
    method: 'PATCH',
    body: { status: 'ACTIVE' },
    societyId,
  });
}
check('guard: joined as security and active', guardJoin.status === 201, guardJoin.text);

const plate =
  'MH12' +
  RUN.replace(/[^A-Z]/g, 'X').slice(0, 2) +
  String(1000 + Math.floor(Math.random() * 8999));
const veh = await api(resident, '/vehicles', {
  method: 'POST',
  societyId,
  body: {
    registration_number: plate.slice(0, 4) + ' ' + plate.slice(4),
    vehicle_type: 'CAR',
    make_model: 'Swift',
  },
});
check(
  'resident: registers a vehicle (plate normalised)',
  veh.status === 201 && veh.json?.data?.registration_number === plate,
  veh.text,
);
const vehDup = await api(resident, '/vehicles', {
  method: 'POST',
  societyId,
  body: { registration_number: plate, vehicle_type: 'CAR' },
});
check('resident: duplicate registration refused (409)', vehDup.status === 409, vehDup.text);

const bId = bld.json?.data?.id;
const slotNo = 'E' + RUN;
const slot = await api(admin, '/admin/parking-slots', {
  method: 'POST',
  societyId,
  body: { building_id: bId, slot_number: slotNo, assigned_flat_id: flat.id },
});
check('admin: creates a slot allocated to the resident’s flat', slot.status === 201, slot.text);
const mySlots = await api(resident, '/parking-slots/my', { societyId });
check(
  'resident: sees the slot allocated to their flat',
  mySlots.json?.data?.some((s) => s.slot_number === slotNo),
  mySlots.text,
);
const assignSlot = await api(admin, `/vehicles/${veh.json?.data?.id}`, {
  method: 'PATCH',
  societyId,
  body: { assigned_slot_id: slot.json?.data?.id },
});
check(
  'admin: assigns the vehicle to that slot',
  assignSlot.status === 200 && assignSlot.json?.data?.slot?.label?.includes(slotNo),
  assignSlot.text,
);
check(
  'resident: cannot assign a slot themselves (403)',
  (
    await api(resident, `/vehicles/${veh.json?.data?.id}`, {
      method: 'PATCH',
      societyId,
      body: { assigned_slot_id: null },
    })
  ).status === 403,
);

const pPhoto = await api(resident, '/uploads/presign', {
  method: 'POST',
  societyId,
  body: { file_name: 'plate.jpg', content_type: 'image/jpeg', size_bytes: 68 },
});
const pUrl = new URL(pPhoto.json?.data?.upload_url);
const pPut = await fetch(pUrl.href, {
  method: 'PUT',
  headers: { 'content-type': 'image/jpeg', origin: RESIDENT },
  body: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]),
});
const prk = await api(resident, '/parking-reports', {
  method: 'POST',
  societyId,
  headers: { 'idempotency-key': 'e2e-park-' + RUN + '-aaaa' },
  body: {
    category: 'UNAUTHORIZED_PARKING',
    location: 'Tower gate',
    description: 'Unknown vehicle parked in my slot',
    vehicle_registration: plate,
    attachment_ids: pPut.status === 200 ? [pPhoto.json?.data?.attachment_id] : [],
  },
});
check(
  'resident: reports a parking issue with a photo',
  prk.status === 201 && /^PRK-\d{6}$/.test(prk.json?.data?.report_number ?? ''),
  prk.text,
);
const prkId = prk.json?.data?.id;
const prkAgain = await api(resident, '/parking-reports', {
  method: 'POST',
  societyId,
  headers: { 'idempotency-key': 'e2e-park-' + RUN + '-aaaa' },
  body: {
    category: 'UNAUTHORIZED_PARKING',
    location: 'Tower gate',
    description: 'Unknown vehicle parked in my slot',
    vehicle_registration: plate,
    attachment_ids: pPut.status === 200 ? [pPhoto.json?.data?.attachment_id] : [],
  },
});
check(
  'resident: retrying the same report creates no duplicate',
  prkAgain.json?.data?.id === prkId,
  prkAgain.text,
);

await api(admin, `/parking-reports/${prkId}/status`, {
  method: 'PATCH',
  societyId,
  body: { status: 'UNDER_REVIEW' },
});
const guardMember = (await api(admin, '/admin/parking-assignees', { societyId })).json?.data?.find(
  (p) => p.name === 'Gopal ' + RUN,
);
check('admin: guard appears in the parking assignee list', !!guardMember);
const pAssign = await api(admin, `/parking-reports/${prkId}/assign`, {
  method: 'PATCH',
  societyId,
  body: { assignee_membership_id: guardMember?.membership_id },
});
check('admin: assigns the report to the guard', pAssign.status === 200, pAssign.text);

const tasks = await api(guard, '/parking-reports', { societyId });
check(
  'guard: sees only the report assigned to them',
  tasks.json?.data?.length === 1 && tasks.json.data[0].id === prkId,
  tasks.text,
);
const gDetail = await api(guard, `/parking-reports/${prkId}`, { societyId });
check(
  'guard: sees the vehicle owner’s flat and slot, but no resident mobile',
  gDetail.json?.data?.vehicle_details?.slot?.includes(slotNo) && !gDetail.text.includes(RES_MOBILE),
  gDetail.text,
);
check(
  'guard: cannot open the admin parking stats (403)',
  (await api(guard, '/admin/parking-stats', { societyId })).status === 403,
);
check(
  'guard: cannot see complaints (403)',
  (await api(guard, '/complaints', { societyId })).status === 403,
);
check(
  'guard: starts the investigation',
  (
    await api(guard, `/parking-reports/${prkId}/status`, {
      method: 'PATCH',
      societyId,
      body: { status: 'IN_PROGRESS' },
    })
  ).status === 200,
);
await api(guard, `/parking-reports/${prkId}/comments`, {
  method: 'POST',
  societyId,
  body: { body: 'GUARD-SECRET-NOTE', visibility: 'ADMIN_INTERNAL' },
});
check(
  'guard: cannot finish without recording findings (400)',
  (
    await api(guard, `/parking-reports/${prkId}/status`, {
      method: 'PATCH',
      societyId,
      body: { status: 'RESOLVED' },
    })
  ).status === 400,
);
check(
  'guard: resolves with findings',
  (
    await api(guard, `/parking-reports/${prkId}/status`, {
      method: 'PATCH',
      societyId,
      body: { status: 'RESOLVED', reason: 'Visitor car moved to the visitor bay' },
    })
  ).status === 200,
);
const rDetail = await api(resident, `/parking-reports/${prkId}`, { societyId });
check(
  'resident: sees the findings, never the internal note or the guard’s name',
  rDetail.json?.data?.status === 'RESOLVED' &&
    rDetail.json.data.findings?.includes('visitor bay') &&
    !rDetail.text.includes('GUARD-SECRET-NOTE') &&
    !rDetail.text.includes('Gopal'),
  rDetail.text,
);
check(
  'resident: closes the report',
  (
    await api(resident, `/parking-reports/${prkId}/status`, {
      method: 'PATCH',
      societyId,
      body: { status: 'CLOSED' },
    })
  ).status === 200,
);
const pHist = await api(admin, `/parking-reports/${prkId}/history`, { societyId });
check(
  'admin: history shows every step',
  pHist.json?.data?.map((h) => h.to_status).join(',') ===
    'SUBMITTED,UNDER_REVIEW,ASSIGNED,IN_PROGRESS,RESOLVED,CLOSED',
  pHist.text,
);
for (const path of ['/parking', `/parking/${prkId}`, '/parking/slots', '/parking/vehicles']) {
  const r = await admin.fetch(path);
  check(`admin: ${path} page renders`, r.status === 200 && r.text.includes('<html'), `${r.status}`);
}
for (const path of ['/parking', '/parking/report', `/parking/${prkId}`]) {
  const r = await resident.fetch(path);
  check(
    `resident: ${path} page renders`,
    r.status === 200 && r.text.includes('<html'),
    `${r.status}`,
  );
}

// ---------------------------------------------------------------- confidential neighbour complaints (Sprint 6)
const subjectFlat = flats.json?.data?.find((f) => f.flat_number === '101');
const nAccess = await api(admin, '/neighbour-complaints/access', { societyId });
check(
  'admin: the society’s first admin is an authorised case handler',
  nAccess.json?.data?.is_handler === true,
  nAccess.text,
);
check(
  'resident: can submit private cases; guard is shut out (403)',
  (await api(resident, '/neighbour-complaints/access', { societyId })).json?.data?.can_submit ===
    true && (await api(guard, '/neighbour-complaints', { societyId })).status === 403,
);
const NWORD = 'quillfeather' + RUN.toLowerCase();
const nbr = await api(resident, '/neighbour-complaints', {
  method: 'POST',
  societyId,
  headers: { 'idempotency-key': 'e2e-nbr-' + RUN + '-aaaa' },
  body: {
    category: 'NOISE',
    description: `Loud music every night from the flat above, ${NWORD}`,
    subject_flat_id: subjectFlat?.id,
    confidentiality: 'CONFIDENTIAL',
  },
});
check(
  'resident: raises a private case',
  nbr.status === 201 && /^NBR-\d{6}$/.test(nbr.json?.data?.case_number ?? ''),
  nbr.text,
);
const nbrId = nbr.json?.data?.id;
const nbrNo = nbr.json?.data?.case_number;
const nList = await api(admin, '/neighbour-complaints?limit=100', { societyId });
const nItem = nList.json?.data?.find((x) => x.id === nbrId);
check(
  'handler: sees it in the queue, with no case text in the list',
  !!nItem && !nList.text.includes(NWORD) && !nList.text.includes('Loud music'),
  nList.text,
);
check(
  'search matches case numbers only, never case text',
  (await api(admin, `/neighbour-complaints?q=${NWORD}`, { societyId })).json?.data?.length === 0 &&
    (await api(admin, `/neighbour-complaints?q=${nbrNo}`, { societyId })).json?.data?.length === 1,
);
check(
  'guard: cannot open the case (403)',
  (await api(guard, `/neighbour-complaints/${nbrId}`, { societyId })).status === 403,
);
check(
  'staff: cannot open the case (403)',
  (await api(staff, `/neighbour-complaints/${nbrId}`, { societyId })).status === 403,
);
const nDetail = await api(admin, `/neighbour-complaints/${nbrId}`, { societyId });
check(
  'handler: reads the case with the reporter’s name but not their mobile',
  nDetail.status === 200 &&
    nDetail.json?.data?.reporter?.name &&
    !nDetail.text.includes(RES_MOBILE),
  nDetail.text,
);
await api(admin, `/neighbour-complaints/${nbrId}/status`, {
  method: 'PATCH',
  societyId,
  body: { status: 'UNDER_REVIEW' },
});
const meMem = (await api(admin, '/admin/neighbour-handlers', { societyId })).json?.data?.find(
  (h) => h.is_me,
);
const nAssign = await api(admin, `/neighbour-complaints/${nbrId}/assign`, {
  method: 'PATCH',
  societyId,
  body: { assignee_membership_id: meMem?.membership_id },
});
check('handler: takes the case', nAssign.status === 200, nAssign.text);
await api(admin, `/neighbour-complaints/${nbrId}/status`, {
  method: 'PATCH',
  societyId,
  body: { status: 'IN_MEDIATION' },
});
await api(admin, `/neighbour-complaints/${nbrId}/comments`, {
  method: 'POST',
  societyId,
  body: { body: 'NBR-INTERNAL-NOTE', visibility: 'ADMIN_INTERNAL' },
});
const nRes = await api(admin, `/neighbour-complaints/${nbrId}/resolve`, {
  method: 'POST',
  societyId,
  body: { resolution: 'Both households agreed quiet hours after 10pm' },
});
check('handler: records the outcome', nRes.status === 200, nRes.text);
const nRep = await api(resident, `/neighbour-complaints/${nbrId}`, { societyId });
check(
  'resident: sees the outcome, no internal note and no handler name',
  nRep.json?.data?.resolution?.includes('quiet hours') &&
    !nRep.text.includes('NBR-INTERNAL-NOTE') &&
    nRep.json.data.reporter === null,
  nRep.text,
);
check(
  'resident: closes the case',
  (
    await api(resident, `/neighbour-complaints/${nbrId}/status`, {
      method: 'PATCH',
      societyId,
      body: { status: 'CLOSED' },
    })
  ).status === 200,
);
const nLog = await api(admin, `/neighbour-complaints/${nbrId}/access-log`, { societyId });
check(
  'handler: access history shows reads, and holds no case content',
  nLog.json?.data?.filter((e) => e.action === 'VIEW_CASE').length >= 2 &&
    !nLog.text.includes(NWORD),
  nLog.text,
);
const nInbox = await api(resident, '/notifications?limit=100', { societyId });
const nMine = (nInbox.json?.data ?? []).filter((n) => n.reference_id === nbrId);
check(
  'resident: private-case alerts are generic (no category, no text)',
  nMine.length > 0 &&
    nMine.every((n) => n.title === `Case ${nbrNo}` && !/noise|music|flat/i.test(n.message)),
  JSON.stringify(nMine),
);
for (const path of ['/neighbour', `/neighbour/${nbrId}`]) {
  const r = await admin.fetch(path);
  check(`admin: ${path} page renders`, r.status === 200 && r.text.includes('<html'), `${r.status}`);
}
for (const path of ['/neighbour', '/neighbour/new', `/neighbour/${nbrId}`]) {
  const r = await resident.fetch(path);
  check(
    `resident: ${path} page renders`,
    r.status === 200 && r.text.includes('<html'),
    `${r.status}`,
  );
}

// ---------------------------------------------------------------- home services (Sprint 7)
const svcCats = await api(resident, '/services/categories', { societyId });
const plumbing = svcCats.json?.data?.find((c) => c.name === 'Plumbing');
check(
  'resident: sees the 7 standard service categories',
  svcCats.json?.data?.length >= 7 && !!plumbing,
  svcCats.text,
);

// The office adds a provider, verifies and activates them; the provider signs in on their own portal.
const PROV_MOBILE = '+9195' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const provNew = await api(admin, '/admin/service-providers', {
  method: 'POST',
  body: {
    mobile: PROV_MOBILE,
    contact_name: 'Pooja ' + RUN,
    business_name: 'Pooja Plumbing ' + RUN,
    coverage_note: 'All towers',
    category_ids: [plumbing?.id],
  },
  societyId,
});
const provId = provNew.json?.data?.id;
check(
  'admin: adds a provider who starts unverified and inactive',
  provNew.status === 201 &&
    provNew.json?.data?.verification_status === 'PENDING' &&
    provNew.json?.data?.active_status === 'INACTIVE',
  provNew.text,
);
const provider = new Browser('http://localhost:3002');
await signIn(provider, PROV_MOBILE);
check(
  'provider: portal sign-in works and uses its own cookie',
  provider.jar.has('amigo_provider_at'),
);
const svcReq = await api(resident, '/service-bookings', {
  method: 'POST',
  body: { category_id: plumbing?.id, description: 'Bathroom tap dripping all night ' + RUN },
  societyId,
});
const svcId = svcReq.json?.data?.id;
const svcNo = svcReq.json?.data?.booking_number;
check(
  'resident: requests a home service',
  svcReq.status === 201 && /^SRV-\d{6}$/.test(svcNo ?? ''),
  svcReq.text,
);
const early = await api(admin, `/service-bookings/${svcId}/assign`, {
  method: 'PATCH',
  body: { provider_id: provId },
  societyId,
});
check(
  'admin: cannot assign a provider who is not verified and active',
  early.status === 400 && early.json?.error?.code === 'PROVIDER_NOT_APPROVED',
  early.text,
);
await api(admin, `/admin/service-providers/${provId}/verify`, {
  method: 'POST',
  body: { status: 'VERIFIED', note: 'ID and licence seen ' + RUN },
  societyId,
});
const act = await api(admin, `/admin/service-providers/${provId}/active`, {
  method: 'POST',
  body: { active: true },
  societyId,
});
check('admin: verifies and activates the provider', act.json?.data?.active_status === 'ACTIVE');
const dir = await api(resident, `/services/providers?category_id=${plumbing?.id}`, { societyId });
check(
  'resident: the approved provider is listed, without a phone number',
  dir.json?.data?.some((p) => p.id === provId) && !dir.text.includes(PROV_MOBILE),
);
const assigned = await api(admin, `/service-bookings/${svcId}/assign`, {
  method: 'PATCH',
  body: { provider_id: provId },
  societyId,
});
check('admin: assigns the approved provider', assigned.json?.data?.status === 'ASSIGNED');
const outsider = await api(provider, '/service-bookings?limit=50', { societyId });
check(
  'provider: sees only the job assigned to them',
  outsider.json?.data?.length === 1 && outsider.json.data[0].id === svcId,
  outsider.text,
);
check(
  'provider: cannot read a complaint, parking or neighbour case',
  (await api(provider, '/complaints', { societyId })).status === 403 &&
    (await api(provider, '/neighbour-complaints', { societyId })).status === 403,
);
check(
  'provider: accepts the job',
  (
    await api(provider, `/service-bookings/${svcId}/accept`, {
      method: 'POST',
      body: {},
      societyId,
    })
  ).status === 200,
);
const frac = await api(provider, `/service-bookings/${svcId}/quotations`, {
  method: 'POST',
  body: {
    labour_paise: 10.5,
    material_paise: 0,
    tax_paise: 0,
    valid_until: new Date(Date.now() + 86400000).toISOString(),
  },
  societyId,
});
check('provider: a fractional paise amount is refused', frac.status === 400, frac.text);
const quo = await api(provider, `/service-bookings/${svcId}/quotations`, {
  method: 'POST',
  body: {
    labour_paise: 45000,
    material_paise: 30000,
    tax_paise: 13500,
    notes: 'New washer and sealant',
    valid_until: new Date(Date.now() + 7 * 86400000).toISOString(),
  },
  societyId,
});
check(
  'provider: sends a quotation, total computed exactly',
  quo.status === 201 && quo.json?.data?.total_paise === 88500,
  quo.text,
);
const selfApprove = await api(
  provider,
  `/service-bookings/${svcId}/quotations/${quo.json?.data?.quotation_id}/approve`,
  {
    method: 'POST',
    body: {},
    societyId,
  },
);
check('provider: cannot approve their own quotation', selfApprove.status === 403);
const tooSoon = await api(provider, `/service-bookings/${svcId}/start`, {
  method: 'POST',
  body: {},
  societyId,
});
check('provider: cannot start before the resident approves', tooSoon.status === 409, tooSoon.text);
const svcRes = await api(resident, `/service-bookings/${svcId}`, { societyId });
check(
  'resident: sees the quotation awaiting approval, provider phone hidden',
  svcRes.json?.data?.status === 'AWAITING_APPROVAL' &&
    svcRes.json?.data?.quotations?.length === 1 &&
    svcRes.json?.data?.contact?.provider_mobile === null,
  svcRes.text,
);
const svcApprove = await api(
  resident,
  `/service-bookings/${svcId}/quotations/${quo.json?.data?.quotation_id}/approve`,
  {
    method: 'POST',
    body: {},
    societyId,
  },
);
check(
  'resident: approves the quotation',
  svcApprove.json?.data?.status === 'CONFIRMED',
  svcApprove.text,
);
const afterApprove = await api(provider, `/service-bookings/${svcId}`, { societyId });
check(
  'provider: sees the resident phone only after approval',
  afterApprove.json?.data?.contact?.resident_mobile === RES_MOBILE,
);
await api(provider, `/service-bookings/${svcId}/start`, { method: 'POST', body: {}, societyId });
const done = await api(provider, `/service-bookings/${svcId}/complete`, {
  method: 'POST',
  body: { completion_notes: 'Replaced the washer, no more drip' },
  societyId,
});
check(
  'provider: starts and completes the work',
  done.json?.data?.status === 'COMPLETED',
  done.text,
);
check(
  'resident: confirms the work is done',
  (await api(resident, `/service-bookings/${svcId}/close`, { method: 'POST', body: {}, societyId }))
    .json?.data?.status === 'CLOSED',
);
const rated = await api(resident, `/service-bookings/${svcId}/feedback`, {
  method: 'POST',
  body: { rating: 5, comment: 'Quick and tidy' },
  societyId,
});
check('resident: rates the service once', rated.status === 201, rated.text);
check(
  'resident: cannot rate twice',
  (
    await api(resident, `/service-bookings/${svcId}/feedback`, {
      method: 'POST',
      body: { rating: 1 },
      societyId,
    })
  ).status === 409,
);
const provStats = await api(admin, `/admin/service-providers/${provId}`, { societyId });
check(
  'admin: provider record shows the finished job and rating',
  provStats.json?.data?.jobs_completed === 1 && provStats.json?.data?.rating_average === 5,
  provStats.text,
);
const svcInbox = await api(resident, '/notifications?limit=100', { societyId });
const svcMine = (svcInbox.json?.data ?? []).filter((n) => n.reference_id === svcId);
check(
  'resident: service alerts carry only the number and an event',
  svcMine.length > 0 &&
    svcMine.every((n) => n.title === `Service ${svcNo}` && !/tap|washer|₹|88/i.test(n.message)),
  JSON.stringify(svcMine),
);
const otherProv = await api(provider, `/service-bookings/${randomUUID()}`, { societyId });
check('provider: an unknown job is simply not found', otherProv.status === 404);
for (const path of [
  '/services',
  '/services/providers',
  `/services/bookings/${svcId}`,
  `/services/providers/${provId}`,
  '/help',
  '/activity',
  '/reports',
  '/announcements',
]) {
  const r = await admin.fetch(path);
  check(`admin: ${path} page renders`, r.status === 200 && r.text.includes('<html'), `${r.status}`);
}
// Notices and reports through the browser path (BFF), as the office and a resident use them.
const posted = await api(admin, '/admin/announcements', {
  method: 'POST',
  societyId,
  body: { title: 'Stack check notice', body: 'Posted by the full-stack check.' },
});
check('admin: posts a notice through the BFF', posted.status === 201, `${posted.status}`);
const noticeId = posted.json?.data?.id;
const board = await api(resident, '/announcements', { societyId });
check(
  'resident: sees the new notice',
  (board.json?.data ?? []).some((n) => n.id === noticeId),
);
const noticeAlert = (
  (await api(resident, '/notifications?limit=100', { societyId })).json?.data ?? []
).find((n) => n.reference_id === noticeId);
check('resident: gets an alert for the notice', noticeAlert?.type === 'ANNOUNCEMENT');
const taken = await api(admin, `/admin/announcements/${noticeId}/withdraw`, {
  method: 'POST',
  societyId,
  body: {},
});
check('admin: takes the notice down', taken.status === 200 && taken.json?.data?.is_live === false);
const rep = await api(admin, '/admin/reports/complaints', { societyId });
check(
  'admin: complaint report loads through the BFF',
  rep.status === 200 && typeof rep.json?.data?.totals?.raised === 'number',
  `${rep.status}`,
);
const repDenied = await api(resident, '/admin/reports/complaints', { societyId });
check('resident: cannot open office reports', repDenied.status === 403, `${repDenied.status}`);
for (const path of [
  '/services',
  '/services/new',
  `/services/${svcId}`,
  '/help',
  '/notices',
  `/notices/${noticeId}`,
]) {
  const r = await resident.fetch(path);
  check(
    `resident: ${path} page renders`,
    r.status === 200 && r.text.includes('<html'),
    `${r.status}`,
  );
}
for (const path of ['/', `/jobs/${svcId}`, '/profile', '/notifications']) {
  const r = await provider.fetch(path);
  check(
    `provider: ${path} page renders`,
    r.status === 200 && r.text.includes('<html'),
    `${r.status}`,
  );
}

// ---------------------------------------------------------------- platform console
const platform = new Browser('http://localhost:3003');
await signIn(platform, '+919800000000');
check('platform: staff sign-in uses its own cookie', platform.jar.has('amigo_platform_at'));
const ov = await api(platform, '/platform/overview');
check(
  'platform: overview shows counts',
  ov.status === 200 && ov.json?.data?.societies_active >= 1,
  ov.text,
);
check(
  'platform: a society admin is refused',
  (await api(admin, '/platform/overview')).status === 403,
);
const PCODE = 'P' + RUN;
const PADMIN = '+9194' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const newSoc = await api(platform, '/platform/societies', {
  method: 'POST',
  body: {
    name: 'Console Test ' + RUN,
    code: PCODE,
    city: 'Pune',
    admin_mobile: PADMIN,
    admin_name: 'Console Admin',
  },
});
check('platform: onboards a society from the console', newSoc.status === 201, newSoc.text);
const pSid = newSoc.json?.data?.id;
const SECOND = '+9193' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const second = await api(platform, `/platform/societies/${pSid}/admins`, {
  method: 'POST',
  body: { mobile: SECOND, name: 'Second Admin' },
});
check('platform: adds a second administrator', second.status === 201, second.text);
const pDetail = await api(platform, `/platform/societies/${pSid}`);
check(
  'platform: society page lists both admins and the standard setup',
  pDetail.json?.data?.admins?.length === 2 && pDetail.json?.data?.code === PCODE,
  pDetail.text,
);
const officeB = new Browser(ADMIN);
await signIn(officeB, SECOND);
check(
  'platform: the new admin can sign in to the admin app',
  (await api(officeB, '/admin/dashboard', { societyId: pSid })).status === 200,
);
const firstId = pDetail.json?.data?.admins?.find((a) => a.mobile === PADMIN)?.membership_id;
const lastHandler = await api(platform, `/platform/societies/${pSid}/admins/${firstId}`, {
  method: 'PATCH',
  body: { status: 'SUSPENDED' },
});
check(
  'platform: cannot suspend the only case handler',
  lastHandler.status === 409,
  lastHandler.text,
);
await api(platform, `/platform/societies/${pSid}`, {
  method: 'PATCH',
  body: { status: 'INACTIVE' },
});
check(
  'platform: deactivating the society locks its admins out',
  (await api(officeB, '/admin/dashboard', { societyId: pSid })).status === 404,
);
for (const path of ['/', '/societies/new', `/societies/${pSid}`, '/staff']) {
  const r = await platform.fetch(path);
  check(
    `platform: ${path} page renders`,
    r.status === 200 && r.text.includes('<html'),
    `${r.status}`,
  );
}

// ---------------------------------------------------------------- my data and language
const anonExport = await api(new Browser(RESIDENT), '/auth/me/export');
check('my data: export needs sign-in', anonExport.status === 401, `${anonExport.status}`);
const myData = await api(resident, '/auth/me/export');
check(
  'my data: a resident downloads their own data through the app',
  myData.status === 200 &&
    Array.isArray(myData.json?.data?.memberships) &&
    !!myData.json?.data?.account,
  `${myData.status}`,
);
const badDelete = await api(resident, '/auth/me/delete', {
  method: 'POST',
  body: { confirm: 'yes' },
});
check('my data: deleting needs the word DELETE', badDelete.status === 400, `${badDelete.status}`);
const hindi = new Browser(RESIDENT);
hindi.jar.set('amigo_lang', 'hi');
const hiPage = await hindi.fetch('/login');
check(
  'language: the Hindi cookie makes the sign-in page open in Hindi',
  hiPage.status === 200 && hiPage.text.includes('lang="hi"') && hiPage.text.includes('मोबाइल नंबर'),
  `${hiPage.status}`,
);
const enPage = await new Browser(RESIDENT).fetch('/login');
check(
  'language: with no cookie the page stays in English',
  enPage.text.includes('lang="en"') && !enPage.text.includes('मोबाइल नंबर'),
);

// ---------------------------------------------------------------- logout & revocation
const staleRt = resident.jar.get('amigo_resident_rt');
const out = await resident.fetch('/api/auth/logout', { method: 'POST', body: {} });
check(
  'resident: logout clears both cookies',
  out.status === 200 &&
    !resident.jar.has('amigo_resident_at') &&
    !resident.jar.has('amigo_resident_rt'),
);
const replay = new Browser(RESIDENT);
replay.jar.set('amigo_resident_rt', staleRt);
const replayed = await api(replay, '/auth/me');
check(
  'resident: old refresh token no longer works after logout',
  replayed.status === 401,
  replayed.text,
);
const gated = await resident.fetch('/');
check('resident: home redirects to /login after logout', gated.status === 307);

// ---------------------------------------------------------------- tamper
const forged = new Browser(ADMIN);
forged.jar.set('amigo_admin_at', 'not.a.jwt');
const f = await api(forged, '/auth/me');
check('tampered access cookie is rejected', f.status === 401);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
