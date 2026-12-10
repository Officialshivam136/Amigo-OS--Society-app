# Amigo OS — MVP Engineering Plan

Dec 6, 2026 · @SHIVAM SINGH

This plan turns product spec v1.0 into a buildable web MVP. The first release is a vertical slice: a resident joins a society, reports a complaint, an admin assigns and resolves it, and the resident confirms.

## Decisions

The pilot ships as one responsive web app for all four roles. The Android app waits until after the pilot.

| Decision | Choice | Reason |
| --- | --- | --- |
| Pilot platform | Responsive web app | The pilot runs on web; Android is deferred |
| Resident UI | Next.js + TypeScript, installable as a PWA | One language across the stack; works on Android Chrome |
| Admin and provider UI | Next.js + TypeScript | Tables, filters and forms need a mature component ecosystem |
| Backend | NestJS modular monolith | Clear module boundaries without microservice overhead |
| Database | PostgreSQL with Prisma | Spec-approved; reviewed migrations |
| Hosting | AWS Mumbai (ap-south-1) | Indian data residency and low latency |
| Build order | Vertical slice, then parking, neighbour complaints, services | Spec section 29 |

Flutter was considered and not chosen for the pilot. It would add a second frontend language and weaker admin tooling.

## Architecture

One NestJS backend serves three Next.js web apps. Everything runs in AWS Mumbai.

```text
amigo-os/
  apps/
    api/            NestJS modular monolith (REST, /api/v1)
    resident-web/   Next.js PWA for residents
    admin-web/      Next.js for society admins and security staff
    provider-web/   Next.js for service providers
  packages/
    db/             Prisma schema, migrations, seed data
    shared/         Enums, validation schemas, status transition tables
    api-client/     Typed client generated from OpenAPI
    ui/             Shared components and design tokens
  infra/            Docker, AWS definitions, GitHub Actions
```

Backend modules for the slice: auth, societies, memberships, complaints, attachments, notifications, audit, admin. Parking, neighbour complaints, services and providers are added later as separate modules.

Hosting plan:

- Compute: ECS Fargate for the API, the workers and the three web apps, with autoscaling on CPU and queue depth.
- Database: RDS PostgreSQL, Multi-AZ, behind RDS Proxy.
- Cache and queues: ElastiCache Redis, used by BullMQ and for rate limits.
- Files: a private S3 bucket with no public access, served through short-lived presigned URLs.
- Static assets: CloudFront.
- Push: FCM for web push.
- SMS OTP: a provider registered with DLT before launch.
- Monitoring: Sentry for errors, PostHog for product analytics.

## Scale plan

The planning target is 1 lakh registered residents in year one, with headroom to 10 lakh. These are estimates, not measured figures. At 2 complaints per resident per month, that is about 2 lakh complaints a month, roughly 70 an hour on average. Peaks in the morning and evening can reach about ten times the average.

| Area | Risk | Response |
| --- | --- | --- |
| OTP and SMS | Every login sends an SMS, so cost and carrier delivery matter | Rate limit per mobile number and per IP; longer refresh-token sessions reduce repeat logins |
| Photo and video upload | Largest share of bandwidth and storage cost | Compress photos on the phone; upload straight to S3 with presigned URLs; cap video length and size |
| Notifications | One announcement can fan out to thousands of pushes | Enqueue in BullMQ; workers send in batches; retry with backoff |
| Database connections | Many API instances can exhaust Postgres connections | RDS Proxy for connection pooling |
| Reports and dashboards | Aggregates slow as tables grow | Index by society and date; add a read replica once reports load the primary |
| Audit log | Fastest-growing table | Partition by month; move old partitions to cheaper storage |
| Permission checks | Repeated on every request | Cache membership and role in Redis; invalidate on change |
| Availability | Spec target of 99.5% is too low for this many users | Target 99.9% monthly; point-in-time recovery with an RPO of about one hour |

Before launch, load test at ten times the expected peak. EPIC 11 already includes load testing; this sets its target.

## Complaint lifecycle

The spec's transition table (section 18) is the source of truth. The server enforces it; the frontend only mirrors it for display. The actor column below is a proposal for review.

| From | To | Who can make it |
| --- | --- | --- |
| SUBMITTED | UNDER\_REVIEW | Society admin |
| SUBMITTED | REJECTED | Society admin, with a reason |
| UNDER\_REVIEW | ASSIGNED | Society admin |
| UNDER\_REVIEW | ON\_HOLD | Society admin |
| UNDER\_REVIEW | REJECTED | Society admin, with a reason |
| ASSIGNED | IN\_PROGRESS | Assigned staff |
| ASSIGNED | ON\_HOLD | Society admin |
| IN\_PROGRESS | RESOLVED | Assigned staff |
| IN\_PROGRESS | ON\_HOLD | Assigned staff |
| RESOLVED | CLOSED | Resident confirms resolution |
| RESOLVED | REOPENED | Resident, within the society's reopen window |
| REOPENED | UNDER\_REVIEW | Society admin |
| ON\_HOLD | UNDER\_REVIEW | Society admin |

Every transition does four things in one database transaction: it checks the actor's role and ownership, it writes a status history row, it writes an audit row, and it schedules notifications.

Residents see four tabs. Each tab maps to statuses:

| Resident tab | Statuses shown |
| --- | --- |
| Open | SUBMITTED, UNDER\_REVIEW, ASSIGNED, ON\_HOLD, REOPENED |
| In progress | IN\_PROGRESS |
| Resolved | RESOLVED, waiting for the resident to confirm |
| Closed | CLOSED, REJECTED |

## Data model

All tables use UUID keys, a `society_id` column where the data belongs to a society, and foreign keys. A composite foreign key on `(society_id, id)` stops a row from pointing at another society's data.

| Table | Purpose |
| --- | --- |
| Society | Tenant root: name, code, timezone, status |
| Building, Flat | Society structure |
| User | Person, identified by mobile in E.164 format, unique |
| Membership | A user's role and flat within one society |
| Invitation | Society code and flat that a new resident is invited to join |
| OtpChallenge | Hashed OTP, expiry, attempt count, resend time |
| RefreshToken | Hashed token, family ID for rotation, revoked flag |
| Complaint | Core record: number, category, priority, status, assignee, due date |
| ComplaintCategory | Per-society categories |
| ComplaintComment | Body and visibility: RESIDENT\_VISIBLE or ADMIN\_INTERNAL |
| ComplaintStatusHistory | Each transition: from, to, actor, reason, time |
| Attachment | File key, type, size, owner, complaint link; private bucket only |
| Notification | Recipient, type, reference, read time |
| DeviceToken | FCM token per device and user |
| AuditLog | Actor, action, entity, before and after values, time; partitioned by month |
| IdempotencyKey | Stored response for repeated create requests |

Changes from the spec:

- Add OtpChallenge and RefreshToken. The spec's auth requirements need them, but its table list omits them.
- Merge ServiceRequests into ServiceBookings, so one row owns the lifecycle from REQUESTED onward. Quotations hang off the booking.
- Use the section 19 booking states as the stored states. Section 5.16 gives the labels residents see.
- Store money as integer paise in a BIGINT column. Never use floats.
- Enforce a unique complaint number within each society.

## API

Base path `/api/v1`. Responses use the spec's success and error envelopes. Collection endpoints use cursor pagination. Creates accept an `Idempotency-Key` header. The server takes the user, society and flat from the access token and membership, never from the request body.

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | /auth/otp/request | Anyone | Send an OTP, rate limited |
| POST | /auth/otp/verify | Anyone | Exchange a valid OTP for tokens |
| POST | /auth/token/refresh | Signed-in user | Rotate the refresh token |
| POST | /auth/logout | Signed-in user | Revoke the token family |
| GET | /auth/me | Signed-in user | User and memberships |
| GET | /societies | Signed-in user | Societies the user belongs to |
| POST | /societies/:id/memberships | Resident with invite code | Request to join a society |
| PATCH | /memberships/:id | Society admin | Approve or reject a membership |
| GET | /societies/:id/flats | Society admin; resident sees own flat | Flats in the society |
| GET | /complaints | Resident (own), admin (society), staff (assigned) | List with filters and cursor |
| POST | /complaints | Resident | Create a complaint |
| GET | /complaints/:id | Authorized roles | Detail; comments filtered by role |
| POST | /complaints/:id/comments | Authorized roles | Add a comment; visibility set by role |
| POST | /complaints/:id/attachments | Resident, admin | Register an uploaded file |
| PATCH | /complaints/:id/status | Per transition table | Change status |
| PATCH | /complaints/:id/assign | Society admin | Assign to staff |
| POST | /complaints/:id/confirm | Resident | Confirm resolution |
| POST | /complaints/:id/reopen | Resident | Reopen within the window |
| GET | /complaints/:id/history | Authorized roles | Status timeline |
| POST | /uploads/presign | Signed-in user | Get a presigned upload URL |
| GET | /attachments/:id/url | Authorized roles | Short-lived download URL |
| GET | /notifications | Signed-in user | Own notifications |
| PATCH | /notifications/:id/read | Owner | Mark as read |
| POST | /devices/register | Signed-in user | Register an FCM token |
| GET | /admin/dashboard | Society admin | KPI summary for the society |
| GET | /admin/audit-logs | Society admin | Audit history for the society |
| POST | /admin/invitations | Society admin | Create resident invitations |

Changes from the spec: the spec's `/admin/residents/invitations` becomes `/admin/invitations`. Admin-only aggregates stay under `/admin`. Everything else is a plain resource whose visibility depends on role.

The spec's endpoint `/complaints/:id/status` stays as written. Its request body must name the target status, and the server checks it against the transition table.

## Security and tenant isolation

Every request passes three checks in order: the token is valid, the user holds an active membership in the target society, and the role allows the action on that specific resource. A society ID from the client is never trusted alone.

Rules for the build:

- OTPs are stored hashed, expire after a few minutes, and lock after a fixed number of wrong attempts.
- Refresh tokens rotate on every use. Reuse of an old token revokes the whole family.
- Confidential neighbour complaints get their own policy module and endpoints. They never share a code path with ordinary complaints.
- Internal admin comments never appear in any resident-facing response. The filter runs on the server, not in the UI.
- Attachments sit in a private bucket. Download URLs expire within minutes and are issued only after an authorization check.
- Logs never contain OTPs, tokens, or complaint text.
- Super Admin has no default access to complaint content. Any exceptional access needs a stated reason and an audit entry.

Tenant isolation tests. These run in CI and must pass before the pilot:

- A resident of society A requests a complaint from society B and gets not-found, not forbidden, so B's IDs are not revealed.
- An admin of society A reads or assigns a flat in society B.
- A provider reads a booking not assigned to them.
- A user changes `society_id` or `flat_id` in a request body.
- A user fetches an attachment from another society by guessing its ID.
- A resident of flat 101 reads a complaint from flat 102 in the same society.
- A security staff member opens a confidential neighbour case without authorization.

## Sprint 1–2 backlog

Each item lists its acceptance check. Sprint 1 sets up the foundation. Sprint 2 adds authentication and society membership. Sprints 3–4 cover complaints, admin assignment and notifications.

### Sprint 1 — Foundation (week 1)

- [ ] Monorepo with the API, three web apps and shared packages. Check: `pnpm install` then `pnpm dev` starts all four apps locally.
- [ ] Docker Compose for PostgreSQL and Redis. Check: a fresh clone runs with one command.
- [ ] Prisma schema for the MVP tables and the first migration. Check: the migration applies to an empty database.
- [ ] CI on GitHub Actions: lint, type check, unit tests and migration check. Check: a failing test blocks the merge.
- [ ] Staging environment in AWS Mumbai, separate from production. Check: main deploys to staging automatically.
- [ ] Sentry in the API and the web apps. Check: a test error appears in Sentry.
- [ ] Tenant isolation test harness with two seeded societies. Check: the harness fails when a cross-society read returns data.

### Sprint 2 — Authentication and membership (week 2)

- [ ] OTP request and verify, with hashing, expiry, attempt limits and resend cooldown. Check: every authentication scenario in spec section 25 passes.
- [ ] Access and refresh tokens with rotation and reuse detection. Check: reusing an old refresh token revokes the whole family.
- [ ] Society, building and flat setup in the admin app. Check: an admin creates buildings and flats for a society.
- [ ] Invitation codes and resident join requests. Check: a wrong code is refused; a valid code creates a pending membership.
- [ ] Admin approves or rejects memberships. Check: an approved resident enters the society; a rejected one cannot.
- [ ] Resident web shell: login, OTP screen, join flow, empty home. Check: usable at 375px width on Android Chrome and installable as a PWA.

## Open decisions

These need an answer before the sprint named. Spec status is still pending engineering review, so this plan is the proposal for that review.

| Decision | Options | Owner | Needed by |
| --- | --- | --- | --- |
| Hosting budget | Monthly AWS spend limit | Founder | Sprint 1 |
| SMS sender for OTP | Vendor, DLT registration, template IDs | Tech lead with operations | Sprint 2 |
| OTP cost budget | Monthly rupee limit for SMS | Founder | Sprint 2 |
| Reopen window | Number of days, set per society | Product owner | Sprint 3 |
| Auto-close | Close after N days without confirmation, or wait for admin | Product owner | Sprint 3 |
| Who may make each transition | Confirm or change the table in the complaint lifecycle section | Product owner | Sprint 3 |
| Emergency flag wording | Exact text that says Amigo OS does not provide emergency response | Product owner with legal | Sprint 3 |
| Anonymous reporting limits | What is hidden, and what admins can still see | Product owner with legal | Before neighbour complaints |
| Super Admin exceptional access | Who approves, and how the reason is recorded | Product owner | Before pilot |
| Data retention periods | Years per record type | Legal counsel | Before pilot |
| Breach response | Named owner and notification timelines | Legal with tech lead | Before pilot |
| Pilot society SLA | Response and resolution targets for the pilot society | Product owner with the society | Sprint 4 |

Legal items need a lawyer's review under the DPDP Act 2023 and related rules. This plan does not give legal advice.
