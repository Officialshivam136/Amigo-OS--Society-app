// Fills the public demo society with a believable starting point, through the real API.
/**
 * Prerequisites (see docs/DEPLOY.md):
 *   1. The API runs with DEMO_ACCOUNTS and DEMO_OTP set (GET /api/v1/auth/demo reports enabled).
 *   2. The demo society exists, with the demo admin number as its office admin:
 *        pnpm --filter @amigo/api platform create-society --name "Amigo Demo Society" --code DEMO \
 *          --admin-mobile <admin demo number> --admin-name "Ravi Kumar" --city Pune --state Maharashtra
 *   3. node scripts/seed-demo.mjs https://<your-api-host>/api/v1
 *
 * It signs in with the public demo code, so it goes through the same checks as a person would.
 * Safe to run again: it only adds what is missing, and sample content only while there are no notices.
 */
const API = (process.argv[2] ?? process.env.API_URL ?? 'http://localhost:4000/api/v1').replace(
  /\/$/,
  '',
);

async function call(method, path, { token, societyId, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(societyId ? { 'x-society-id': societyId } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json?.error ?? json)}`);
  }
  return json?.data;
}

const demo = await call('GET', '/auth/demo');
if (!demo?.enabled) {
  console.error('This API is not in demo mode: set DEMO_ACCOUNTS and DEMO_OTP on the API first.');
  process.exit(1);
}
const mobileFor = (app) => {
  const a = demo.accounts.find((x) => x.app === app);
  if (!a) throw new Error(`DEMO_ACCOUNTS has no ${app} number`);
  return a.mobile;
};

async function signIn(mobile) {
  await call('POST', '/auth/otp/request', { body: { mobile } });
  const r = await call('POST', '/auth/otp/verify', { body: { mobile, otp: demo.code } });
  return r.access_token;
}

// ── The office ─────────────────────────────────────────────
const adminToken = await signIn(mobileFor('admin'));
const adminMe = await call('GET', '/auth/me', { token: adminToken });
const office = adminMe.memberships.find(
  (m) => m.membership.role === 'SOCIETY_ADMIN' && m.membership.status === 'ACTIVE',
);
if (!office) {
  console.error(
    'The demo admin number is not the office admin of any society. Create the demo society first (see the top of this file).',
  );
  process.exit(1);
}
const societyId = office.society.id;
const asAdmin = (method, path, body) => call(method, path, { token: adminToken, societyId, body });
if (!adminMe.user.name)
  await call('PATCH', '/auth/me', { token: adminToken, body: { name: 'Ravi Kumar' } });
console.log(`Demo society: ${office.society.name} (${office.society.code})`);

const buildings = await asAdmin('GET', '/admin/buildings');
if (buildings.length === 0) {
  for (const [name, code] of [
    ['Tower A', 'A'],
    ['Tower B', 'B'],
  ]) {
    const b = await asAdmin('POST', '/admin/buildings', { name, code });
    await asAdmin('POST', `/admin/buildings/${b.id}/flats/generate`, {
      from_floor: 1,
      to_floor: 6,
      flats_per_floor: 4,
    });
  }
  console.log('Added Tower A and Tower B, 24 flats each');
}

// ── The resident ───────────────────────────────────────────
const residentToken = await signIn(mobileFor('resident'));
const residentMe = await call('GET', '/auth/me', { token: residentToken });
const isMember = residentMe.memberships.some((m) => m.society.id === societyId);
if (!isMember) {
  const flats = await asAdmin('GET', '/admin/flats?limit=50');
  const flat =
    flats.find((f) => f.building.code === 'A' && f.flat_number.endsWith('202')) ?? flats[0];
  const inv = await asAdmin('POST', '/admin/invitations', {
    role: 'RESIDENT',
    max_uses: 1,
    expires_in_days: 1,
  });
  const joined = await call('POST', `/societies/${societyId}/memberships`, {
    token: residentToken,
    body: { code: inv.code, flat_id: flat.id, relationship: 'OWNER', name: 'Asha Mehta' },
  });
  if (joined.status !== 'ACTIVE')
    await asAdmin('PATCH', `/memberships/${joined.id}`, { status: 'ACTIVE' });
  console.log('Asha Mehta joined as a resident');
}
const asResident = (method, path, body) =>
  call(method, path, { token: residentToken, societyId, body });

// ── The service provider ───────────────────────────────────
const providerMobile = mobileFor('provider');
const providers = await asAdmin('GET', '/admin/service-providers');
let provider = providers.find((p) => p.mobile === providerMobile);
const serviceCats = await asResident('GET', '/services/categories');
const pick = (list, word) => list.find((c) => c.name.toLowerCase().includes(word)) ?? list[0];
if (!provider) {
  const plumbing = pick(serviceCats, 'plumb');
  const electrical = pick(serviceCats, 'electric');
  provider = await asAdmin('POST', '/admin/service-providers', {
    mobile: providerMobile,
    contact_name: 'Imran Shaikh',
    business_name: 'Shaikh Plumbing and Electricals',
    coverage_note: 'Leaks, fittings and wiring. 9 am to 7 pm, Monday to Saturday.',
    category_ids: [...new Set([plumbing.id, electrical.id])],
  });
  await asAdmin('POST', `/admin/service-providers/${provider.id}/verify`, {
    status: 'VERIFIED',
    note: 'ID and two references checked by the office.',
  });
  await asAdmin('POST', `/admin/service-providers/${provider.id}/active`, { active: true }).catch(
    () => undefined, // already active
  );
  console.log('Added Imran Shaikh as a verified provider');
}
await signIn(providerMobile); // the provider can sign in and sees the society

// ── Sample content, while the society has no notices yet ────
// Notices are posted last, so a run that fails part-way fills in the rest next time.
const notices = await asAdmin('GET', '/admin/announcements');
if (notices.length === 0) {
  const cats = await asResident('GET', '/complaint-categories');
  await asResident('POST', '/complaints', {
    category_id: pick(cats, 'plumb').id,
    title: 'Kitchen tap leaking',
    description:
      'The kitchen tap keeps dripping even when fully closed. Water is collecting under the sink.',
    location_type: 'INSIDE_FLAT',
    priority: 'NORMAL',
  });
  await asResident('POST', '/complaints', {
    category_id: pick(cats, 'lift').id,
    title: 'Lift stops between floors',
    description:
      'The Tower A lift stopped between the 3rd and 4th floor this morning for about a minute.',
    location_type: 'COMMON_AREA',
    location_reference: 'Tower A lift',
    priority: 'HIGH',
  });
  await asResident('POST', '/parking-reports', {
    category: 'SLOT_DISPUTE',
    location: 'Basement slot A-12',
    description: 'A white hatchback has been parked in my allotted slot since last night.',
  });
  await asResident('POST', '/service-bookings', {
    category_id: pick(serviceCats, 'plumb').id,
    description: 'Bathroom flush is not working properly and needs a look.',
    provider_id: provider.id,
  });
  await asAdmin('POST', '/admin/announcements', {
    title: 'Water supply off on Sunday morning',
    body: 'The overhead tanks will be cleaned this Sunday. There will be no water supply from 10 am to 2 pm. Please store water the night before.',
    important: true,
  });
  await asAdmin('POST', '/admin/announcements', {
    title: 'Diwali get-together in the clubhouse',
    body: 'All residents are invited to the clubhouse on Saturday at 7 pm for sweets, rangoli and music. Children are welcome.',
  });
  console.log('Added sample complaints, a parking report, two notices and a service booking');
}

console.log(
  `Done. Demo sign-in code ${demo.code}: resident ${mobileFor('resident')}, office ${mobileFor('admin')}, provider ${providerMobile}`,
);
