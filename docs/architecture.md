# Architecture notes

Decisions made while building the foundation (Sprint 1). Product behaviour lives in the two spec documents.

## Tenant isolation (four layers)

1. **API**: every request resolves the caller's ACTIVE membership; `societyId` is derived server-side.
2. **Queries**: all access goes through `DatabaseService`, which runs each unit of work in one transaction with
   `set_config('app.society_id' | 'app.user_id' | 'app.system', ..., true)` (transaction-local, safe with pooling).
3. **Database**: the API connects as `amigo_app` (not owner, no BYPASSRLS). Row-level security filters every tenant table.
   Cross-table references use composite foreign keys `(society_id, id)`, so a row cannot point at another society's data
   even for trusted system code.
4. **Tests**: `packages/db/test/tenant-isolation.test.ts` runs against a real Postgres as the restricted role, and
   includes a guard that fails if any table with `society_id` lacks RLS.

Known boundary: the database trusts the context the app sets. `app.system` can be set by any SQL the app role runs, so
protection against SQL injection and misuse of `system()` rests on the application (parameterized queries via Prisma,
code review). RLS is the safety net, not the only control.

## Append-only evidence

`audit_logs` and `complaint_status_history` grant the app role INSERT and SELECT only. Rows cannot be edited or deleted
through the application.

## Deviations from the spec / plan

| Item                        | Decision                                                        | Why                                                                                    |
| --------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `MAINTENANCE_STAFF` role    | Added to `MembershipRole`                                       | Plan has "assigned staff" work complaints; spec has no role for it. **Approved.** |
| Complaint actors by membership | `resident_membership_id`, `assignee_membership_id` (not user ids) | Lets a composite FK guarantee resident and assignee belong to the same society. **Approved.** |
| Super Admin                 | `users.is_platform_admin` flag, not a membership                | Platform role is not tied to a society; grants no default access to complaint content |
| Counters                    | `societies.complaint_seq`                                       | Atomic `UPDATE ... RETURNING` for complaint numbers                                     |
| Reopen window               | `societies.reopen_window_days` (default 7)                      | Per-society; value is an open product decision                                          |
| `audit_logs` partitioning   | Not yet                                                         | Prisma cannot model partitioned tables; add by raw migration before the table is large  |
| Notification dedupe         | `notifications.dedupe_key`, unique per user                     | Spec requires duplicate prevention                                                      |

## Authentication and sessions (Sprint 2)

- **Login is OTP for every role**, admins included (**approved**). Password/MFA for privileged accounts can be added later.
- OTPs: 6 digits, HMAC-hashed with a server secret, 5-minute expiry, 5 attempts, 30-second resend cooldown, 5 codes per
  mobile and 30 per IP per hour. Only the newest code is valid. Verification is atomic and single-use, and every failure
  returns the same error, so registered numbers cannot be discovered.
- **Access token**: JWT (HS256, 15 min). The user record is re-checked on every request, so deactivating someone takes
  effect immediately.
- **Refresh token**: opaque, stored as a SHA-256 hash, rotated on every use. Replaying a spent token revokes the whole
  session family and writes an audit entry (theft detection).
- **Default deny**: every route requires a token unless marked `@Public()`. Guards run in order: authenticate, resolve
  society, check role. A society the caller does not belong to is reported as **404**, never 403.
- **Which society?** Path routes use `:societyId`; admin routes use the `X-Society-Id` header. Either is only a hint: it is
  accepted only if the caller holds an ACTIVE membership there.
- **Web apps never hold tokens in JavaScript.** Each Next app has a small server layer (`@amigo/web-core/server`) that
  keeps tokens in httpOnly, SameSite=Lax cookies and proxies `/api/proxy/*` to the API, refreshing transparently. State-changing
  proxy calls need a custom header, which blocks cross-site forgery.
- **Onboarding**: Amigo staff create a society and its first administrator (`pnpm --filter @amigo/api platform ...` or
  `POST /platform/societies`). Residents join with an invitation code and are approved by the society admin.

## Deviations in Sprint 2

| Item | Decision | Why |
| --- | --- | --- |
| `POST /invitations/validate` | Not `/societies/:id/invitations/validate` | The applicant only has a code; they cannot know the society id yet |
| `GET/PATCH /memberships` | Plain resource, society from `X-Society-Id` | Matches the plan table; the guard verifies the header |
| Rate limiting | Postgres table (`rate_limit_events`), not Redis | No Redis on the dev machine; works across API instances; swap behind `RateLimiterService` later |
| SMS | `OtpSender` interface; dev prints the code, production **fails closed** until a DLT vendor is wired | SMS vendor is an open decision |
| Flat/building read policy | Users may read the flat and building of their **own** membership without entering a society | Needed to show "my societies" while a request is pending; read-only |

## Bugs found by tests during Sprint 2

- **Timestamps shifted by the server timezone.** The Prisma pg adapter writes UTC clock values and Postgres reinterprets them
  in the session timezone (IST here: 5.5 hours of drift). Fixed by forcing `timezone=UTC` on every connection and on the
  `amigo_app` role; a regression test fails if either protection is removed.
- **Login page rendered blank before JavaScript loaded** (`useSearchParams`). Fixed; the form is now server-rendered.

## Complaints (Sprint 3)

- **One state machine, two places.** The transition table lives in `@amigo/shared` (`checkTransition`). The API enforces it with
  a compare-and-set `UPDATE ... WHERE status = <expected>`, so two simultaneous changes cannot both win. The UI only mirrors
  what the API returns in `allowed`.
- **Visibility is a query filter, not a UI choice.** `scopeFor(role)`: admins see the society, residents their own
  complaints, staff only complaints assigned to them. Anything outside the scope is "not found". Internal notes are excluded
  in the query itself, and staff identities are shown to residents as "Society office".
- **Uploads.** Browser asks for a presigned URL, sends bytes straight to storage, then names the attachment ids when it
  submits. The server re-checks at attach time: owner, unused, bytes exist, size, and real file type from magic bytes.
  Download links expire in 5 minutes and are issued only after the same visibility check. Local-disk driver now; the S3
  driver sits behind the same `StorageDriver` interface and is **not written yet**.
- **Idempotency.** `Idempotency-Key` on `POST /complaints`: same key and same body returns the original result; same key with a
  different body is 422.
- **Reopen window and SLA** are per society (`reopen_window_days`, `sla_policy`). Due dates are recalculated from creation
  time when priority changes. Due dates do not pause while a complaint is on hold.
- Assignable roles: `MAINTENANCE_STAFF` and `SOCIETY_ADMIN`. Plan path `/complaints/:id/confirm` is used for confirmation.

## Phone alerts and background jobs (Sprint 4)

- **Web Push (VAPID), not FCM, for the pilot.** The pilot is a PWA, and Web Push needs no Firebase project. It sits behind
  the `PushSender` interface, so FCM for a native app is a new implementation, not a rewrite. `device_tokens.token` holds the
  browser's subscription JSON. Keys are `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`; unset means phone alerts are off and
  everything else works.
- **Postgres is the queue (BullMQ deferred).** Notifications carry `push_status` / `push_attempts` / `push_next_at`. The worker
  claims rows with `FOR UPDATE SKIP LOCKED` and a 2-minute lease, so several API instances can run it and a crashed worker's
  claims expire. Failures retry after 30 s, 2 min, 8 min, 32 min, then are marked `FAILED` (logged with the push service's status
  code only). Alerts older than 24 h or already read are skipped. A browser that answers 404/410 is forgotten.
  Move to BullMQ/Redis when volume needs it; the worker's `dispatch()` is the unit that moves.
- **Alert text** is the complaint number and a status only, never complaint text (lock screens).
- **Preferences** are per person and per category (`COMPLAINT_UPDATES`, `MESSAGES`, `REMINDERS`). The in-app inbox always keeps
  everything. A shared phone follows whoever registered last.
- **Jobs** run in each API process (`JOBS_ENABLED`, off in tests): phone-alert dispatch every 5 s, overdue alerts every 5 min,
  confirmation reminders (48 h after RESOLVED), auto-close, housekeeping (expired idempotency keys, OTP rows, long-expired
  refresh tokens, rate-limit events, uploads never attached after 24 h). Every job is idempotent, so running on several
  instances is safe; no leader election yet.
- **Auto-close is off by default** (`auto_close_days` null = wait for the resident). When set (1-90 days), an unanswered
  RESOLVED complaint closes itself as "System", with the reason in the timeline; the resident can still rate it.

## Parking (Sprint 5)

Spec EPIC 06: vehicles, slots, parking reports, and the security guard's task flow. Built as its own module
(`apps/api/src/parking`), reusing the same patterns as complaints.

- **Reports are not complaints.** They have their own table, numbers (`PRK-000012`, per-society sequence), lifecycle and
  history. Lifecycle (in `@amigo/shared`, tested): Submitted → Under review → Assigned → In progress → Resolved → Closed,
  with Rejected (admin, reason) from the first two. Only the **assignee** starts and resolves, and must record
  **findings** to resolve; the reporter or admin closes, or sends it back (reason) which clears the findings. Every
  change is a compare-and-set, so two people acting at once cannot both win.
- **Who sees what.** Resident: their own reports only. Security: only reports **assigned to them** (anything else is 404,
  not 403). Admin: all. Security sees the reporter's flat but not their name or mobile. Residents never see staff names
  ("Security team") or anything about a vehicle that is not their own, even when the plate they typed matches a
  registered vehicle. Internal notes are filtered inside the SQL query, as for complaints.
- **Plate matching.** Plates are normalised (`MH 12-ab 1234` → `MH12AB1234`) and unique per society; a duplicate is a 409,
  a deactivated vehicle's plate can be re-registered by someone else. A plate typed into a report is matched to a
  registered active vehicle so staff can see the owner's flat and slot. Unregistered plates (visitors) are kept as typed.
- **Slots belong to a building and are allocated to a flat; vehicles are put in a slot by the admin.** A vehicle can only
  take a slot allocated to **its own flat** and not used by another vehicle. The rules are enforced by database
  triggers as well as the API (`check_vehicle_slot`, `check_slot_change`): a slot holding a vehicle cannot be reallocated
  or switched off, and deactivating a vehicle frees its slot. Bulk generation (P-1 … P-20) is idempotent.
- **Evidence** reuses the private-storage upload flow; an attachment belongs to exactly one complaint or one report
  (DB check constraint), and download access follows whichever parent it belongs to.
- **New role in the admin app: SECURITY.** Sees only "My parking tasks" and "Vehicle lookup" (registration, owner name,
  flat, slot; no mobile numbers). Join by invitation like other staff.
- **Phone alerts** gained a fourth category, "Updates on parking reports"; parking comments use the shared "Messages" one.

Open product decisions: no parking SLA or auto-close is defined yet (reports stay Resolved until someone closes them);
the spec's fine/penalty and recurring-offender ideas are not built.

## Confidential neighbour complaints (Sprint 6)

Spec EPIC 07. A separate module (`apps/api/src/neighbour`), separate tables and separate rules; nothing is shared with
ordinary complaints except the storage plumbing for uploads.

- **Who can open a case.** The reporter (a resident) and **authorised case handlers**. A handler is a society admin who
  has been put on the handler list (`memberships.can_handle_confidential`, a database CHECK keeps it to admins). Being an
  admin is not enough. The society's first admin is the first handler; only an existing handler can add or remove others,
  the last one cannot be removed, and someone with open cases must hand them over first. Security, maintenance staff,
  providers and the platform admin have no route in. Non-handler admins get 403 on the list and 404 on any case.
- **Scope, enforced in the query.** A handler sees the intake queue (unassigned) plus the cases assigned to them. Once a
  case is assigned, other handlers lose sight of it (the mediator can hand it over). A handler never sees, and cannot be
  assigned, a case about the flat they live in. A case that is hidden and a case that does not exist give the same 404.
- **No inference.** Lists carry number, category, status and dates, never text or reporter. Search matches the case number
  only. Subject-flat residents see nothing, in lists, search or alerts.
- **Confidential vs anonymous.** Confidential: handlers see the reporter's name and flat (never the mobile); the neighbour
  is never told. Anonymous: nobody is shown who raised it, handlers included, and the access log records "Reporter", not a
  name; replies and information requests still reach the reporter. The identity is still stored (needed to route replies
  and to stop abuse), so a determined operator with database access could find it; the description itself may also
  give it away, and the form says so.
- **Lifecycle** (`@amigo/shared`, tested): Received → Under review → Assigned → In mediation ⇄ Awaiting information →
  Resolved → Closed, with Rejected (handler, reason) from the first two. The reporter answering an information request
  moves it back to In mediation by itself. Resolving needs the outcome text; the reporter can close it or send it back.
- **Access audit.** `confidential_access_log` is append-only (INSERT/SELECT only, RLS). Every open of a case, every
  attachment link, every comment, assignment and status change by anyone is logged with actor and action, never content.
  Handlers can read the history of a case they hold. The general audit log gets ids and statuses only.
- **Files** are served only through `/neighbour-complaints/:id/attachments/:attId/url` after the case-visibility check
  (and logged). The generic attachment endpoint never serves them.
- **Alerts for a lock screen.** Title "Case NBR-000012", body "There is an update on your case": no category, text or
  names. They have their own phone-alert category ("Updates on private cases") so people can turn them off.

Open product decisions (from the plan, still to confirm): how anonymous reporting should work legally; who the
authorised handlers should be in a real society (a committee member rather than every admin?); how long cases and
their files are kept, and deletion on request. There is no retention or deletion job yet.

## Provider management and home-service bookings (Sprint 7)

Spec EPIC 08. A separate module (`apps/api/src/services`), a provider portal (`apps/provider-web`, port 3002), and a
Services section in the resident and admin apps. The acceptance case is: a resident completes a booking end to end with a
society-approved provider.

- **One row owns the whole job.** As the plan says, service requests are merged into `service_bookings`
  (`SRV-000123`). The stored states are the section 19 ones. The spec's separate "quotation submitted" state is not
  stored: sending a quotation moves the booking to **Awaiting approval**, because the quotation row itself already
  says what was sent. `checkBookingTransition` in `@amigo/shared` is the single table of who may move what.
- **Who is a provider.** A person with a `PROVIDER` membership in one society plus a `service_providers` record. Only the
  office creates them (name, number, trades). A new provider is **Pending / Inactive** and can be given no work until the
  office **verifies** and then **activates** them. Rejecting or withdrawing verification also makes them inactive.
  Verification is an attestation with a note ("ID and licence seen"): **no document is uploaded or stored.**
- **Assignment rules** are checked in the API and again in the database: a trigger refuses a provider who is not
  verified, not active or does not cover the job's trade (ERRCODE 23514), and another trigger refuses a provider record
  for a membership that is not a PROVIDER of the same society. A provider can also pause new work (a simple on/off, not a
  schedule); a paused provider cannot be given jobs, but keeps those they already hold.
- **Two ways in.** A resident can pick a provider from the approved directory (the booking starts as *Provider
  assigned*), or leave it to the office (*Requested*, then assigned). A provider who declines (reason required) returns it
  to the office with the provider cleared, and loses sight of it.
- **Quotations.** Money is **whole paise in `BIGINT`**, never floats. The provider types rupees; the page converts the
  text to paise without floating-point arithmetic; the server recomputes the total, bounds every part (0 to ₹1 crore,
  total above zero) and rejects fractions. A quotation is **immutable**: a trigger forbids changing figures, notes,
  validity, booking or provider, and forbids changing an approved one at all; the app's database role has no UPDATE
  right on the figures, only on the decision columns. Sending another quotation supersedes the pending one. Approval
  checks the validity date (expiry is checked when the resident approves, there is no job that expires them).
- **Revisions after approval.** A provider can send a revised price from *Confirmed* or *In progress*. The booking goes
  back to *Awaiting approval*; the earlier approved price still stands on record. If the resident declines the revision
  it returns to *Confirmed*; if they approve it, the new quotation becomes the agreed price (the old one stays marked
  approved in history). Work is paused in between: a job that was *In progress* returns to *Confirmed*, so the provider
  starts it again after approval. A CHECK refuses *Confirmed* or later without an approved quotation.
- **Finishing.** The provider marks it done (notes and photos); the resident confirms (*Closed*) or reports a problem
  (*Disputed*, reason required). The office decides a dispute and **must record why**: close it, or send it back to the
  provider (*In progress*). The office can also close a completed job the resident has not answered. The resident can
  cancel until work starts; the office until it is finished; every cancellation needs a reason.
- **Feedback.** One rating (1 to 5) and an optional comment, only after *Closed*, protected against a double tap by a
  compare-and-set. Provider performance (jobs open and done, rating average and count) is on the office's provider page.
- **Privacy.** Visibility is enforced in the query: a resident sees their own bookings, a provider only the jobs
  currently assigned to them, the office all of them; anything else is "not found", including another society's. The
  provider sees the resident's name and flat from the moment they are assigned (they need it to quote) but the
  **phone numbers open only once the job is confirmed**. Photos are served through the booking's own check.
  Alerts say "Service SRV-000123" and an event, never the description, price or names; they have their own phone-alert
  category ("Updates on home services").
- **Idempotency and limits.** Creating a booking takes an `Idempotency-Key` and is limited to 10 a day per resident;
  messages are limited to 60 an hour.

Deviations and things not built: providers have no document storage or expiry tracking; availability is an on/off
switch with a note, not a calendar; no payments (approval of a quotation is a record of agreement, not a charge);
no quotation-expiry job (checked at approval); the provider portal has an in-app alert list but **no phone alerts or
service worker**; there are no provider-side reports beyond the office's performance block; the resident's bottom
navigation became Home, Requests, Parking, Services, Alerts with Profile moved into the top bar.

Open product decisions: whether residents should be allowed to pick a provider at all (or only the office); how long
quotations should stay valid at most (30 days now); what the office does when a provider is deactivated mid-job (the job
stays with them today); whether ratings should be visible to other residents (they are, as an average, in the directory).

## Platform console (apps/platform-web)

A separate web app on port 3003 for Amigo staff (users with `is_platform_admin`), with its own session cookies. It
replaces the command-line script for day-to-day onboarding.

- **Societies:** list with counts and search, onboard a society with its first admin, edit details (the code is fixed),
  deactivate or reactivate (members lose access immediately; nothing is deleted).
- **Society admins:** add more admins by mobile number; suspend or restore them. Suspending ends their sessions at once.
  A society is never left without an active admin, nor without an active private-case handler. New admins are not
  case handlers until the society's own handlers add them, so Amigo staff cannot hand themselves or anyone else access
  to private cases.
- **Amigo staff:** grant or remove platform access; nobody can remove their own.
- **What it cannot see:** only counts and admin contact details. There is no endpoint for complaint, private-case or
  booking content, and a platform admin still gets "not found" inside a society they do not belong to.

## Resident app look

The resident app has its own stylesheet, `apps/resident-web/app/resident.css`, loaded after the shared
`@amigo/ui/styles.css`. It restyles the shared classes for the resident app only, so the admin, provider and platform
apps keep the plain shared look. Icons are inline SVGs in `apps/resident-web/components/icons.tsx` (no icon font or
network fetch), always paired with a text label.

- **Home:** a teal band with the flat shown as a brass door nameplate, a "Report a problem" button, live counts
  (requests being handled, open parking reports, active bookings, unread alerts), shortcut circles and the latest
  three requests. Counts come from the first page of each list (up to 20 items), so they read "20+" beyond that;
  there is no count endpoint.
- **Bottom bar:** icon and label for each section, with a pill behind the current one and a brass unread badge.
- **Lists:** title and status on one line, then category or location, then date and reference number.
- **Joining:** before approval, home shows the three joining steps and where the person is in them.

## Admin app look

`apps/admin-web/app/admin.css` does the same for the society office app: same teal and brass, denser type.

- **Shell:** a dark green sidebar with icons, grouped into "Daily work" and "Your society", the alert count, and the
  signed-in person with log out. Under 900px it becomes a top bar with a menu drawer (closes on Escape, on the backdrop
  and after navigating). Maintenance and security staff still see only their own items.
- **Dashboard:** "Needs your action" lists only what is waiting (join requests, complaints to assign or past target,
  parking reports to assign, bookings without a provider or disputed, private cases without a handler, the last only
  for case handlers), then complaint, parking and society figures. Booking and private-case counts come from the first
  page of the list (up to 50).
- **Section tabs** (parking, home services) are links with `aria-current`, styled as underline tabs.
- Icons live in `@amigo/ui` (`Icon`, `categoryIcon`) and are shared by both apps.

## Parking disputes and society activity (December 2026)

- **New parking report kinds** (migration `20261208120000_parking_disputes`, values added to the `ParkingCategory`
  enum): `NO_PARKING_ZONE` (parked in a no-parking area), `SLOT_DISPUTE` (residents disagree over a slot),
  `VEHICLE_DAMAGE` (a vehicle damaged on society premises). Residents choose them in the parking report form.
  `GET /admin/parking-stats` adds `open_by_category`. The admin Parking page has quick filters with open counts for
  no-parking, slot disputes, vehicle damage and blocked cars. The dashboard lists open disputes (slot + damage) and
  no-parking reports under "Needs your action".
- **Society activity** (`GET /admin/activity`, society admins only, `area` = complaints | parking | services | members
  | society, cursor-paged): the audit log turned into a feed. Each item carries the actor's name, something people
  recognise (complaint/report/booking number, building, slot, number plate, provider or member name), a short detail
  and the admin page that shows it. The admin app renders it as sentences grouped by day at `/activity`, and the
  dashboard shows the latest eight.
- **Private cases stay out:** the feed and the older `GET /admin/audit-logs` both exclude neighbour-case rows and
  sign-in events (`HIDDEN` in `activity.service.ts`). Before this change `audit-logs` returned neighbour-case rows to
  every admin, and the actor of `NEIGHBOUR_CASE_CREATED` is the person who complained, even for anonymous cases.
  Tested in `activity.e2e.test.ts`.

## Finding features and help

- **Help pages:** `/help` in both apps lists every feature in plain words, grouped by what the person wants to do, and
  links straight to it. The resident page adds answers to common questions; the admin page gives the steps for each
  task and shows each role only the tasks it can do. Help is in the resident app bar, the admin sidebar and the admin
  phone bar. The resident home links to it ("See everything you can do"); the admin dashboard has a "Common tasks"
  panel.
- **Text size:** Normal, Larger (119%) or Largest (138%), saved on the device (`localStorage`, key
  `amigo_text_size`). Resident: Profile and Help. Admin: Help. A small inline script in each root layout
  (`@amigo/web-core/boot`) applies it before the page paints. App styles size text in `rem`, so everything scales.
- The help text quotes button labels ("No, reopen it", "Assign"). Update it when those screens change.

## Notices and reports (December 2026)

- **Notices (announcements):** table `announcements` (migration `20261208150000_announcements`, society RLS; the app
  role may select, insert and update, never delete). `POST /admin/announcements` publishes and sends one in-app alert
  per active resident (type `ANNOUNCEMENT`, alert category `ANNOUNCEMENTS`, dedupe key per notice). The alert preview
  is the title plus a fixed line, never the body. `PATCH` edits without a second alert; `POST .../withdraw` takes a
  notice down (it stays on the office list, residents get 404). Optional `expires_at` ends it automatically.
  Important notices are listed first. `GET /announcements` is open to any active member. Resident app: home section
  (up to 3), `/notices`, `/notices/:id`; alerts and phone alerts deep-link there. Admin: `/announcements`
  ("Notice board"). Each change is audited and shows in Society activity.
- **Reports:** `GET /admin/reports/{complaints,providers,parking,participation}?from=YYYY-MM-DD&to=YYYY-MM-DD`
  (admins only). Days are calendar days in the society's time zone (`societies.timezone`); default is the last 30
  days, maximum 366. Trends are daily up to 31 days, weekly (counted from the first day) up to 183, then monthly.
  Computed in the API from row-level-secured queries, which is fine at society scale; move to SQL aggregation if a
  society grows to tens of thousands of complaints a year.
  - Complaints: raised, resolved (by `resolved_at` in range), closed, reopened, rejected, open now, past target now,
    average and median time to fix, share fixed within target, rating, by category, status, urgency and building
    (the building the resident lives in), and the 50 most-late open complaints.
  - Providers: per provider, jobs requested in the period that they hold now, completed, cancelled, disputed,
    average time to complete, rating. Also requests by service and providers waiting for approval. A job reassigned
    to another provider counts for the current one only.
  - Parking: by kind, including disputes; trend. Participation: residents, flats with a resident, share of residents
    who raised anything in the period, by building.
  - **Private neighbour cases are never counted** in any report, not even as totals.
  - The admin app draws the charts itself (SVG, no chart library). Raised is amber `#d97706` and resolved is teal
    `#0d9488`; the pair was checked for colour-blind separation. Every chart has a table view, and every table has a
    Download CSV button. The CSV is built in the browser, with a BOM so Excel reads UTF-8, and spreadsheet-formula
    guarding.
- **Dashboard:** a "Last 30 days" panel (complaints raised and resolved, average fix time, share within target,
  service jobs in progress, providers to approve, and a trend chart). A to-do item appears when providers are waiting
  for approval.

## Going live: install, demo sign-in and deployment (December 2026)

Sprint 9 (integration, security, QA) and the deploy-ready half of Sprint 10. Nothing is deployed yet; the step-by-step
guide is `docs/DEPLOY.md`, the security review `docs/security-review.md`, and the pilot checklist `docs/UAT.md`.

- **Installable apps.** Resident, office and provider apps each have a web manifest (192, 512 and maskable icons;
  shortcuts on resident and office), Apple home-screen metadata, and a service worker that caches only the offline
  page and shows phone alerts. The provider app gained its service worker and phone alerts (Alerts page). Icons come
  from `scripts/render-icons.mjs`, which also copies each app's icon into the others' `/apps/` so install pages can
  show sibling apps without cross-origin images.
- **Install pages.** A phone installs the site it is looking at, so each app has its own public `/install`
  (`InstallPage` in `@amigo/web-core/install`): a one-tap button where the browser offers one (Android Chrome,
  desktop Chrome/Edge), Share-menu steps on iPhone, menu steps elsewhere, "send the link on WhatsApp" on a computer,
  and links to the other apps. An inline boot script (`INSTALL_BOOT`) catches `beforeinstallprompt` before React
  loads. Inside the apps, `InstallPanel` (resident Profile, office Help, provider Profile) hides itself once installed.
- **Sign-in page.** The shared `LoginForm` shows the app icon, an optional "what you can do" panel (beside the form on
  wide screens, below it on phones), a link to `/install`, and the demo pass when the API is a demo. The page reads
  `GET /auth/demo` per request (`getDemoLogin`), so switching the demo on or off needs only an API redeploy.
- **Demo mode** (`DEMO_ACCOUNTS`, `DEMO_OTP`): listed resident, office and provider numbers sign in with a public
  code and get no SMS. They skip the per-number cooldown and limit; the per-IP limits still apply, and the code is
  refused for platform admins (`DEMO_NOT_ALLOWED`). `scripts/seed-demo.mjs` fills a demo society through the API.
- **SMS** (`SMS_PROVIDER`): MSG91 and Twilio senders. Without one, sign-in answers `SMS_NOT_CONFIGURED` instead of
  pretending; a failed send voids the code.
- **Cloud storage** (`STORAGE_DRIVER=s3`): any S3-compatible bucket (R2, Supabase, AWS, MinIO) with hand-written
  SigV4 signing, because presigning must be synchronous. Uploads are checked afterwards (size by HEAD, type by a ranged
  GET). The local upload and download routes answer 404 while a bucket is in use.
- **Jobs without timers** (`CRON_SECRET`): `GET|POST /api/v1/internal/jobs/run` runs every job once, in order, for
  hosts that cannot keep timers (Vercel cron or an external scheduler). 404 when unset, 401 without the secret.
- **Visitor IP** (`BFF_SECRET`): the web server passes the visitor's IP in `x-amigo-client-ip` with the shared
  secret, because Vercel rewrites `X-Forwarded-For` in front of the API (`apps/api/src/common/client-ip.ts`).
- **Security headers** for all four web apps (`@amigo/web-core/security-headers`): CSP, no framing, nosniff,
  referrer and permissions policies, HSTS in production. Photos load from `STORAGE_ORIGIN` (or the API origin).
- **Production guards.** The API also refuses to start on Vercel with local storage or without `CRON_SECRET`.
  Notices are limited to 20 a day per person. Build-tool advisories (`effect`, `minimatch`) are pinned to patched
  versions in `pnpm-workspace.yaml`.
- **Vercel config.** `vercel.json` in each app folder: install at the workspace root, build with
  `pnpm --filter <app>... build` (the app plus the workspace packages it needs), and a daily cron for the API.

## Phone-ready apps (December 2026)

Checked at Android phone size (412 x 915) in Chrome on production builds. Design note:
`docs/superpowers/specs/2026-12-10-phone-ready-apps-design.md`.

- **App states** (`@amigo/web-core/screens`): `PageLoading` (grey placeholder cards, in each app's
  `app/(app)/loading.tsx`, so a tap on the bottom bar answers at once while the bar stays on screen; Next shows it
  instantly only in production builds, where links are prefetched), `ErrorScreen` (`error.tsx` and
  `global-error.tsx`, with "Try again"; it says "You're offline" when the phone has no connection), `NotFoundScreen`
  (`app/not-found.tsx`, also in the staff console), `OfflineBanner` (root layout of the three phone apps) and
  `BackLink` (every inner screen; replaces the old "← Back" text links, 44px tall).
- **Touch sizing:** one `@media (pointer: coarse)` block in `packages/ui/src/styles.css` gives buttons, chips, fields
  and checkbox labels a 44px minimum on touch screens. Mouse users keep the compact office sizes.
- **Amigo Jobs** got its own stylesheet (`apps/provider-web/app/provider.css`): the resident app's palette and cards
  with a dark app bar (`#14201e`, also the phone's status-bar colour), icons in the bottom bar, an icon empty state,
  and sign-out moved to Profile as in the resident app. A job waiting for the provider's answer reads "New job,
  please reply" (`BookingStatusBadge provider`), with a brass edge on its card.
- **Install sheet:** each phone app's manifest lists phone screenshots (`public/screenshots/`, 824 x 1830) so Android
  shows the richer install sheet; the office also has a wide one. Amigo Jobs gained shortcuts (Jobs, Alerts). Each
  offline page now names its own app.
- **Motion and graphics (resident app and Amigo Jobs):** `@amigo/web-core/splash` shows a short branded opening once per app launch (house mark drawn line by line; a swinging wrench on the dark Jobs theme), kept in `sessionStorage` so reloads in the same session skip it; the fade-out is pure CSS so it ends even if scripts are slow. `@amigo/web-core/graphics` holds the animated empty-state illustrations (`Illustration`: requests, notices, jobs) and the drawn tick with a small burst (`SuccessMark`) on the four "sent" screens. Screens and list rows ease in, the active bottom-bar icon pops, and buttons, chips and cards give under a finger (touch screens only). The office app is left alone: motion rules are scoped to pages that have a bottom bar. All of it stops under `prefers-reduced-motion`.
- **Charts on phones:** the office trend chart scrolls sideways on narrow screens and now opens at the newest days.
- **Checks:** `e2e-stack` covers the not-found screens, manifest screenshots (served at their declared pixel size),
  provider shortcuts and status-bar colour, and offline page names. The phone-size pass (overflow, tap targets, page
  errors, loading and offline behaviour) was run with headless Chrome against the demo data; it is not part of CI.
- Production builds over `http://localhost` work: Chrome treats localhost as secure, so the production CSP's
  `upgrade-insecure-requests` and the `Secure` cookies do not get in the way. A phone on the same Wi-Fi reaching the
  PC by IP address would need https.

## Privacy policy and terms pages (December 2026)

The legal text lives in `docs/legal/*.md` so a lawyer can read and edit it. `pnpm legal:build` copies it into
`packages/web-core/src/legal-content.ts` (generated; CI runs `pnpm legal:check` so the two cannot drift).
`@amigo/web-core/legal` renders it with a small Markdown reader (`@amigo/shared` `markdown-lite`, tested) at
`/privacy` and `/terms` in the resident, office and provider apps. The pages are public (outside the signed-in
group) and the sign-in line links to them. While the text still has `[FILL IN]` gaps, the page shows a draft banner and
highlights each gap; both disappear on their own once the gaps are filled.

## Hindi and "your data" (December 2026)

- **Language.** English text is the key: `t('Report a problem')` looks it up in `packages/web-core/src/hi-*.ts` and falls back to the English when a translation is missing, so a half-translated screen still works. `{name}` marks a value filled in at run time; `t.rich` puts a link or bold part into a sentence.
- **Choosing it.** A small cookie `amigo_lang` (`hi` or `en`). The root layout reads it on the server (`getLang`), sets `<html lang>` and wraps the app in `I18nProvider`, so the first paint is already in the right language. `LanguageSwitch` (sign-in page and Profile) sets the cookie and refreshes.
- **Covered:** resident app and Amigo Jobs, including the shared screens, sign-in, install help and status labels. **English on purpose:** the office app and staff console, the legal pages, messages from the API (errors), and text that people typed (complaints, notices, names).
- **Your data.** `GET /auth/me/export` returns everything held about the signed-in person. `POST /auth/me/delete` (body `{"confirm":"DELETE"}`) anonymises the account: name, mobile number, email, vehicles, alerts, devices and sessions are removed; reports, bookings, notices and comments stay with the society as "Deleted user". Refused for the shared demo accounts (403), platform staff (403), the only active admin of a society (409) and a provider with unfinished jobs (409). Rate limited (delete 5/h, export 10/h per person). The ruling on how long society records are kept is a lawyer's decision and is still open.

## Known limitations (deliberate, to revisit)

- The web refresh is de-duplicated **per web-server process**. With several web instances, two near-simultaneous refreshes of
  one token could land on different instances and look like theft, signing the user out. Fix before scaling out: a short
  server-side grace window for a just-rotated token, or sticky sessions.
- Background jobs run inside each API process with no leader election. Fine for the pilot; revisit before running many instances.
  On Vercel they run only when the cron calls `/internal/jobs/run`, so phone alerts wait for the next call (daily on Hobby unless an
  external scheduler calls every few minutes).
- Phone alerts carry the society into the destination URL in the resident, office and provider apps. Selection is validated against active memberships before fetching the record; the login redirect preserves this context. Service-worker regression tests cover new and existing windows, older payloads and inbox fallback. Physical-device delivery and navigation still need UAT.
- Screens were checked in headless Chrome at 390px and 1280px, and through server-rendered HTML and the end-to-end script, but
  **not on a physical phone**. Installing to the home screen still needs a manual pass on Android and iPhone (`docs/UAT.md`).
- The service workers cache only the offline page, by design: no signed-in page or API data is ever stored on the phone.
- The public demo is one shared account per role, with no automatic reset. Run it as its own deployment (see `docs/DEPLOY.md`).
- The CSP allows inline scripts (Next bootstrap and our boot scripts); nonces would force per-request rendering of every page.

## Tooling versions (December 2026)

Prisma 7 (driver adapter, config in `prisma.config.ts`), NestJS 12 (ESM packages loaded from CommonJS output via
`require(esm)`, as in the official template), TypeScript 5.9 (6/7 not yet supported by the whole toolchain), Next 16,
Vitest 5. Local dev can use the embedded PostgreSQL (v19 pre-release); CI and production target Postgres 17. Nothing in
the schema depends on a version-specific feature.

## Not yet verified

- `infra/api.Dockerfile` has not been built (no Docker on the dev machine).
- (Resolved 10 December 2026: CI now runs on GitHub on every push to main and passed in full: install, migrations, format, lint, typecheck, tests and build.)
- Real SMS delivery: the MSG91 and Twilio senders are tested against fake servers only (no account yet). Installing the PWA on a physical phone.
- Any real deployment: Vercel building the monorepo API (NestJS dependency injection included), Supabase's transaction pooler with the
  `amigo_app` user, and a real R2 or Supabase bucket with its CORS policy. Locally, the four web builds and a production-mode boot of
  the compiled API were checked (`docs/DEPLOY.md`, last section).
- Redis is provisioned in Compose but still unused (Postgres handles rate limits and the alert queue).
- **Android phone alerts verified locally on 1 January 2027:** a real Chrome subscription registered, a local demo complaint alert arrived through Google?s push service, and tapping it opened the correct complaint with society context. The device test also found and fixed rejection of Chrome?s `expirationTime` field. See `docs/android-device-test-2027-01-01.md`. iPhone delivery and deployed-production behaviour remain unverified.
- Concurrent auto-close vs. resident confirmation relies on the compare-and-set; the test for that race does not force the interleaving.
- The parking screens (resident and admin) were checked only through server-rendered HTML and the end-to-end script, not visually; the 5-item bottom navigation on a 360px phone is untested by eye.
- Two simultaneous parking assigns are tested for clean outcome (one winner or a clean reassign), but the test does not force the exact interleaving.
- Private-case screens were checked only through server-rendered HTML and the end-to-end script, not visually.
- Extra admins are added by Amigo staff in the platform console; a society cannot yet promote its own members to admin.
- The platform console was checked only through server-rendered HTML and the end-to-end script, not visually.
- Private-case retention and deletion rules are not implemented (see the open decisions above).
- Home-service screens (resident, admin and the provider portal) were checked only through server-rendered HTML and the end-to-end script, not visually. The provider portal's quotation form and the photo upload from a phone camera are untested by hand.
- Quotation expiry and the 30-day cap are tested with real waiting (1.5 s) and clock arithmetic, not a mocked clock.
- No provider documents are stored; "verified" means only that the office says so.
- Two simultaneous quotations from one provider are serialised by a compare-and-set on the booking, but the test does not force the exact interleaving (it does for two simultaneous approvals and two simultaneous ratings).
- Reports: the default range and presets use the browser's calendar day; the API uses the society's time zone. They
  agree for Indian societies used from India. Report figures were checked by e2e tests and against the demo society by
  eye, not against a hand-counted real dataset.
- Notice alerts go only to residents, not to staff, security or providers.
- The full-stack check (`scripts/e2e-stack.mjs`) posts and then takes down a notice in the society it runs against, so
  that society's residents get one alert per run.
