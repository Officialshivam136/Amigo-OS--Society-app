<div align="center">

<img src="apps/resident-web/public/icon-192.png" alt="Amigo app icon" width="88" height="88">

# Amigo OS

**Your society, on your phone.**

Amigo OS runs the day-to-day work of an Indian residential society: complaints, parking, private disputes between
neighbours, home services and notices. Residents, the society office and service providers each get their own app,
and each app installs on a phone straight from the browser.

[![CI](https://github.com/Officialshivam136/Amigo-OS--Society-app/actions/workflows/ci.yml/badge.svg)](https://github.com/Officialshivam136/Amigo-OS--Society-app/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![NestJS 12](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)

[Features](#features) | [Screenshots](#screenshots) | [Who signs in where](#who-signs-in-where) |
[Quick start](#quick-start) | [Architecture](#architecture) | [Deployment](#deployment) | [Documentation](#documentation)

</div>

---

## Project status

**Pilot build: deploy-ready, not deployed yet.** Every module in the MVP plan is built, and the test suite runs on every
push to `main`. Before a real society uses it, these still need a pass:

- SMS sign-in codes through a real MSG91 or Twilio account (the senders are tested against fake servers only)
- Phone alerts and home-screen install on physical Android and iPhone devices
- A first real deployment (Vercel, Supabase and Cloudflare R2, see [docs/DEPLOY.md](docs/DEPLOY.md))
- A database backup restore drill
- A privacy policy and terms of use (they need legal input)

The full list is in [docs/UAT.md](docs/UAT.md) and the "Not yet verified" section of
[docs/architecture.md](docs/architecture.md).

## Features

### For residents: **Amigo**

- **Report a problem** with photos, follow every step on a timeline, confirm the fix or reopen it, and rate the work.
- **Parking:** register vehicles and report a blocked car, a car in a no-parking area, a slot dispute or vehicle damage.
- **Private cases:** raise a complaint about a neighbour confidentially or anonymously. Only office members on the
  society's handler list can open it, and the neighbour is never told who raised it.
- **Home services:** book a society-approved plumber, electrician or other provider, approve the quotation, confirm
  the finished job and rate it.
- **Notices** from the office, an in-app alert inbox, and phone alerts you can switch on or off by category.
- A help page that lists every feature in plain words, and three text sizes for easier reading.

### For the society office: **Amigo Society Office**

- **Dashboard** with a "Needs your action" list and the last 30 days at a glance.
- **Complaints:** assign to maintenance staff, set priority, track target times and keep internal notes residents
  never see.
- **Parking:** slots by building, vehicles, reports, and a separate task view for security guards.
- **Private cases:** an intake queue, mediation, requests for more information, and an access log of who opened what.
- **Home services:** verify and activate providers, assign bookings and settle disputes.
- **Notice board, members and invitation codes, buildings and flats, society settings.**
- **Reports** on complaints, providers, parking and resident participation, with charts, table views and CSV download.
- **Society activity:** a readable feed of everything the office and residents did.

### For service providers: **Amigo Jobs**

- See the jobs assigned to you, send quotations and revised prices, mark work done with notes and photos.
- Alerts for new jobs and replies, and a switch to pause new work.

### For Amigo staff: **staff console**

- Onboard a society with its first admin, add or suspend admins, deactivate a society.
- The console shows counts and admin contacts only. It has no access to complaints, private cases or bookings.

## Screenshots

<table>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/resident-home.png" alt="Resident home screen with the flat number, a Report a problem button, open requests and the latest society notice" width="200"><br>
      <sub>Resident home</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/resident-requests.png" alt="Resident request list with complaint titles, categories, urgency and status" width="200"><br>
      <sub>Requests and their status</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/resident-sign-in.png" alt="Sign-in screen with a mobile number field and the demo account pass" width="200"><br>
      <sub>Sign in with a one-time code</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/resident-install.png" alt="Install page showing how to add Amigo to a phone home screen" width="200"><br>
      <sub>Install on a phone</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/office-dashboard.png" alt="Society office dashboard with the Needs your action list and last 30 days figures"><br>
      <sub>Society office: dashboard</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/office-reports.png" alt="Society office reports page with complaint figures and a raised and resolved chart"><br>
      <sub>Society office: reports</sub>
    </td>
  </tr>
</table>

## Who signs in where

Residents and the society office use **separate apps with separate sign-ins**. Each app keeps its own session, so
signing in to one never signs you in to another, and the API checks the person's role on every request. A resident
who signs in to the office app gets "no office access".

| Who | App | Local address | How they get access | Demo number |
| --- | --- | --- | --- | --- |
| Residents | `apps/resident-web`, "Amigo" | http://localhost:3000 | Join with an invitation code from their society office | +91 98222 22222 |
| Society office (admins, maintenance staff, security) | `apps/admin-web`, "Amigo Society Office" | http://localhost:3001 | Made office admin by Amigo staff; staff join by invitation | +91 98111 11111 |
| Service providers | `apps/provider-web`, "Amigo Jobs" | http://localhost:3002 | Added by the society office by mobile number | +91 98333 33333 |
| Amigo staff | `apps/platform-web` | http://localhost:3003 | `platform create-platform-admin` | Never the demo code |

Everyone signs in with their mobile number and a 6-digit code. With demo mode on, the sign-in page of each app shows
its demo number, and the code is **246810**. Every app except the staff console has a public install page at
`/install` with steps for Android, iPhone and computers.

## Quick start

**You need** Node 22 or later (developed on Node 24) and pnpm 12. Docker is optional: without it, the project runs a
real PostgreSQL server from `node_modules`.

```bash
git clone https://github.com/Officialshivam136/Amigo-OS--Society-app.git
cd Amigo-OS--Society-app
pnpm install
cp .env.example .env            # for the demo, also uncomment DEMO_ACCOUNTS and DEMO_OTP

# Database: leave this running in its own terminal
pnpm db:embedded                # no Docker: PostgreSQL in packages/db/.pgdata
# or, with Docker instead:  pnpm db:up

pnpm db:migrate                 # apply migrations and create the restricted amigo_app role
pnpm dev                        # the API on :4000 and the four web apps on :3000 to :3003
```

API health check: http://localhost:4000/api/v1/health. Interactive API docs (development only): http://localhost:4000/api/docs.

### Fill in a demo society

With `DEMO_ACCOUNTS` and `DEMO_OTP` set in `.env`, create the demo society once, then let the seed script add
buildings, a resident, a verified provider and sample requests through the real API:

```bash
pnpm build                      # the staff command-line tool runs from the built API
pnpm --filter @amigo/api platform create-society --name "Amigo Demo Society" --code DEMO \
  --admin-mobile +919811111111 --admin-name "Ravi Kumar" --city Pune --state Maharashtra
pnpm dev                        # if it is not already running
node scripts/seed-demo.mjs      # in a second terminal; safe to run again
```

Then open any app and tap **Use the demo account**.

### Or start with your own society

```bash
pnpm build
pnpm --filter @amigo/api platform create-society --name "Sunrise Heights" --code SUNRISE \
  --admin-mobile +919811111111 --admin-name "Ravi Kumar"
# optional: a sign-in for the staff console
pnpm --filter @amigo/api platform create-platform-admin --mobile +919800000000
```

With `OTP_DEV_MODE=true` (the default in `.env.example`) the one-time code is printed in the API console instead of
being sent by SMS. Sign in to the office app with the admin number, add buildings and flats, create an invitation code,
then sign in to the resident app with another number and join. `pnpm db:seed` adds two sample societies if you want
more data.

## Architecture

```mermaid
flowchart LR
  subgraph Browsers["Phones and computers"]
    R["Amigo<br/>residents"]
    O["Society Office"]
    J["Amigo Jobs<br/>providers"]
    C["Staff console"]
  end

  subgraph Web["Next.js apps, one per audience"]
    BFF["Server layer per app<br/>httpOnly cookie session<br/>/api/proxy"]
  end

  R & O & J & C --> BFF
  BFF -->|"Bearer token"| API["NestJS API<br/>REST /api/v1"]
  API -->|"amigo_app role<br/>row-level security"| DB[("PostgreSQL")]
  API --> FS[("Private files<br/>local disk or S3 / R2")]
  API --> WP["Web Push<br/>phone alerts"]
  API --> SMS["SMS<br/>MSG91 or Twilio"]
```

- **A modular monolith.** One NestJS API with a module per area (complaints, parking, private cases, services,
  notices, reports, activity, notifications, platform). Background jobs run inside the API, or through a protected
  `/internal/jobs/run` endpoint on hosts without timers.
- **Postgres does the heavy lifting.** It is the database, the rate limiter and the phone-alert queue
  (`FOR UPDATE SKIP LOCKED` with leases and retries), so the pilot needs no Redis.
- **Browsers never see a token.** Each web app has a small server layer that keeps the session in httpOnly cookies and
  proxies API calls. State-changing calls need a custom header, which blocks cross-site forgery.
- **One state machine per workflow**, shared by the API and the apps (`packages/shared`): complaints, parking reports,
  private cases and service bookings. The API applies every change as a compare-and-set, so two people acting at
  once cannot both win.
- **Installable web apps.** Each app has a web manifest, icons and a service worker that caches only an offline page,
  so no signed-in data is ever stored on the phone.

More detail, module by module: [docs/architecture.md](docs/architecture.md).

## Security and privacy

- **Tenant isolation in four layers:** the API derives the society from a verified membership; every query runs
  through `DatabaseService` with a transaction-local context; PostgreSQL row-level security and composite foreign keys
  filter every tenant table for a role that cannot bypass them; and an isolation test suite fails if any society table
  lacks a policy.
- **Hidden means not found.** Visibility is enforced inside the database query. Anything outside a person's scope,
  including another society's data, returns 404.
- **Sign-in:** one-time codes are hashed, expire in 5 minutes and are rate limited per number and per IP. Refresh
  tokens rotate on every use, and replaying a spent one ends the whole session.
- **Private cases** are visible only to the reporter and the society's authorised handlers, never to the neighbour
  concerned. Every open, link and change is written to an append-only access log, and the cases are excluded from
  reports and the activity feed.
- **Lock-screen safe alerts:** a phone alert shows a reference number and an event, never complaint text, prices or
  names.
- **Files** are private, served through links that expire in 5 minutes after the same visibility check, and their real
  type is checked from the file's bytes.
- **Evidence you can trust:** audit logs and status histories are insert-only for the application.
- **Hardened web apps:** Content Security Policy, no framing, HSTS in production, and an API that refuses to start with
  unsafe production settings.

Findings and fixes: [docs/security-review.md](docs/security-review.md).

## Tech stack

| Layer | Choice |
| --- | --- |
| Web apps | Next.js 16, React 19, TypeScript 5.9, installable PWAs |
| API | NestJS 12, zod-validated configuration, OpenAPI docs |
| Database | PostgreSQL 17 with row-level security, Prisma 7 |
| Jobs and queue | PostgreSQL (no separate queue service) |
| Files | Local disk in development, any S3-compatible bucket in production (R2, Supabase, AWS, MinIO) |
| Phone alerts | Web Push (VAPID) |
| SMS | MSG91 or Twilio |
| Tests | Vitest 5 against a real PostgreSQL, plus a full-stack smoke script |
| Tooling | pnpm 12 workspaces, ESLint, Prettier, GitHub Actions |
| Hosting (planned) | Vercel, Supabase and Cloudflare R2, or Docker for the API |

## Repository layout

```text
apps/
  api/            NestJS API: REST at /api/v1, OpenAPI docs at /api/docs in development
  resident-web/   Amigo, the resident app (port 3000)
  admin-web/      Amigo Society Office, for admins, maintenance staff and security (port 3001)
  provider-web/   Amigo Jobs, for service providers (port 3002)
  platform-web/   Staff console for onboarding societies (port 3003)
packages/
  db/             Prisma schema, migrations with row-level security, seed, tenant-isolation tests
  shared/         Enums and the workflow state machines used by the API and the apps
  ui/             Shared components and styles
  web-core/       Cookie sessions, API proxy, sign-in form, install pages, phone alerts
scripts/          Demo seed, icon rendering, full-stack smoke test
infra/            Dockerfile for the API
docs/             Architecture, deployment, security review, acceptance checklist
```

## Development

| Command | What it does |
| --- | --- |
| `pnpm dev` | Builds the shared packages, then starts the API and the four web apps |
| `pnpm dev:android` | Connects a USB-debuggable Android phone to the three phone apps and API/file storage; run after reconnecting |
| `pnpm test` | Unit tests, API tests and the tenant-isolation suite (needs PostgreSQL running) |
| `pnpm typecheck` | TypeScript across every package |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier |
| `pnpm build` | Builds everything |
| `pnpm db:check` | Fails if `schema.prisma` has changes without a migration |
| `pnpm e2e:stack` | Full-stack smoke test against a running system (see the header of `scripts/e2e-stack.mjs`) |

GitHub Actions runs install, migrations on a clean PostgreSQL 17, the schema check, format, lint, typecheck, tests and
a full build on every push to `main` and on every pull request.

### Rules that matter on day one

1. **All database access goes through `DatabaseService`** (`inSociety`, `asUser`, `system`). The raw client is private,
   so row-level security always has a context.
2. **`societyId` comes from a verified active membership,** never from a request body or URL alone.
3. **`system()` bypasses tenant filters.** Use it only for sign-in, refresh tokens and background jobs.
4. **A new society-scoped table needs row-level security in its migration.** The isolation suite fails if one is
   missing.
5. **Money is whole paise in `BIGINT`. Timestamps are UTC (`timestamptz`).**

## Deployment

[docs/DEPLOY.md](docs/DEPLOY.md) walks through going live step by step: secrets, Supabase for the database, a
Cloudflare R2 bucket for files, the API and the web apps on Vercel, scheduled jobs, the first staff admin, an optional
public demo, phone checks and custom domains. A Dockerfile for the API is in `infra/` as an alternative host.

## Documentation

| Document | What it covers |
| --- | --- |
| [engineering.md](engineering.md) | Product and engineering specification |
| [Amigo OS — MVP Engineering Plan.md](<Amigo OS — MVP Engineering Plan.md>) | Build plan; takes precedence where it differs from the specification |
| [docs/architecture.md](docs/architecture.md) | Decisions module by module, known limitations, what is not yet verified |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Deployment guide |
| [docs/security-review.md](docs/security-review.md) | Pre-pilot security review and launch-gate evidence |
| [docs/UAT.md](docs/UAT.md) | Pilot acceptance checklist and launch-gate status |

## License

No license has been chosen yet. Until one is added, all rights are reserved by the author.
