# Amigo OS

Residential community operating system. Pilot build: responsive web apps + NestJS API.
Specs: [engineering.md](engineering.md) (product/engineering spec) and
[Amigo OS — MVP Engineering Plan.md](<Amigo OS — MVP Engineering Plan.md>) (build plan, takes precedence where they differ).

## Who signs in where

Residents and the society office use **separate apps with separate sign-ins**. Each app keeps its own session, so
signing in to one never signs you in to another, and the API checks the person's role on every request.

| Who | App | Local address | How they get access |
| --- | --- | --- | --- |
| Residents (users) | `apps/resident-web`, "Amigo" | http://localhost:3000 | Join with an invitation code from their society office |
| Society office (admins) | `apps/admin-web`, "Amigo Society Office" | http://localhost:3001 | Made office admin by Amigo staff; a resident account gets "no office access" here |
| Service providers | `apps/provider-web`, "Amigo Jobs" | http://localhost:3002 | Added by the society office by mobile number |
| Amigo staff | `apps/platform-web` | http://localhost:3003 | `platform create-platform-admin` (never the demo code) |

Every app except the staff console has a public install page at `/install`, so people can add it to their phone's
home screen. With demo mode on (`DEMO_ACCOUNTS` and `DEMO_OTP`, see `docs/DEPLOY.md`), the sign-in page shows a demo
number and code for that app: resident +91 98222 22222, office +91 98111 11111, provider +91 98333 33333.

## Layout

| Path                 | What                                                              |
| -------------------- | ----------------------------------------------------------------- |
| `apps/api`           | NestJS modular monolith, REST at `/api/v1`, Swagger at `/api/docs` |
| `apps/resident-web`  | Next.js PWA for residents (port 3000)                             |
| `apps/admin-web`     | Next.js for society admins and security staff (port 3001)         |
| `apps/provider-web`  | Next.js for service providers (port 3002)                         |
| `apps/platform-web`  | Next.js console for Amigo staff: societies and their admins (port 3003) |
| `packages/db`        | Prisma schema, migrations (incl. row-level security), seed, tests |
| `packages/shared`    | Enums and the complaint state machine used by API and web apps    |
| `packages/ui`        | Shared components and styles                                      |
| `packages/web-core`  | Cookie session layer + API client + login form for the web apps   |
| `infra`              | Dockerfile; AWS definitions come later                            |

## Prerequisites

Node 22+ (developed on 24) and pnpm 12.

## Quick start

```bash
pnpm install
cp .env.example .env            # then edit secrets if you like

# Database - pick ONE:
pnpm db:up                      # Docker: Postgres 17 + Redis
pnpm db:embedded                # no Docker: real PostgreSQL in packages/db/.pgdata (leave running)

pnpm db:migrate                 # apply migrations + create the restricted amigo_app role
pnpm db:seed                    # two demo societies (optional)
pnpm dev                        # builds shared packages, then starts the API and the 4 web apps
```

API health: http://localhost:4000/api/v1/health - docs: http://localhost:4000/api/docs

### First society and first login

```bash
pnpm build
# Amigo staff onboard a society and its first administrator:
pnpm --filter @amigo/api platform create-society --name "Sunrise Heights" --code SUNRISE \n  --admin-mobile +919811111111 --admin-name "Ravi Kumar"
# Optional: a platform-admin login (for POST /platform/societies):
pnpm --filter @amigo/api platform create-platform-admin --mobile +919800000000
```

Once a platform admin exists, Amigo staff can do all of this (and add more admins to a society, suspend them, or
deactivate a society) from the platform console at http://localhost:3003 instead of the command line.

With `OTP_DEV_MODE=true` the one-time code is printed in the API console instead of sent by SMS. Then sign in at
admin-web (http://localhost:3001) with the admin mobile, create buildings and flats, make an invitation code, and sign in
at resident-web (http://localhost:3000) with another number to join.

## Commands

| Command          | Does                                                                      |
| ---------------- | ------------------------------------------------------------------------- |
| `pnpm test`      | Unit tests, API tests, and the tenant-isolation suite (needs Postgres up) |
| `pnpm typecheck` | TypeScript across every package                                           |
| `pnpm lint`      | ESLint                                                                    |
| `pnpm format`    | Prettier                                                                  |
| `pnpm build`     | Build everything                                                          |
| `pnpm db:check`  | Fails if `schema.prisma` has changes without a migration                  |
| `pnpm e2e:stack` | Full-stack smoke test of a running system (see header of `scripts/e2e-stack.mjs`) |

## Rules that matter on day one

1. **All database access goes through `DatabaseService`** (`inSociety`, `asUser`, `system`). The raw client is private so
   row-level security always has a context.
2. **`societyId` comes from a verified ACTIVE membership, never from a request body or URL alone.**
3. **`system()` bypasses tenant filters.** Only for login, refresh tokens and background jobs.
4. **A new society-scoped table needs RLS in its migration.** The isolation suite fails if one is missing.
5. Money is integer paise (`BIGINT`). Timestamps are UTC (`timestamptz`).

See [docs/architecture.md](docs/architecture.md).

## Going live

- [docs/DEPLOY.md](docs/DEPLOY.md): deploy to Vercel with Supabase and Cloudflare R2, step by step, including the
  public demo (`scripts/seed-demo.mjs`).
- [docs/UAT.md](docs/UAT.md): the pilot acceptance checklist and launch-gate status.
- [docs/security-review.md](docs/security-review.md): the pre-pilot security review.
- Each app has a public install page at `/install` (Android, iPhone and computer instructions).
