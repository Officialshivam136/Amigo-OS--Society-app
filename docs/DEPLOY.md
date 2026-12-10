# Deploying Amigo OS

This guide takes the code from this folder to five live addresses: the API, the resident app, the society office app,
the provider app (Amigo Jobs) and the Amigo staff console. It assumes Vercel for hosting, Supabase for Postgres and
Cloudflare R2 for photos, which all have free tiers. Every setting named here is also listed, with a comment, in
`.env.example`.

**Status (10 December 2026):** the code is deploy-ready but has **not** been deployed. What was checked locally and
what can only be checked on the first real deploy is listed at the end.

## What you need

- A GitHub account (Vercel deploys from a Git repository; this folder is not one yet).
- A Vercel account. The Hobby plan is for personal, non-commercial use; a paid pilot with a real society needs Pro.
- A Supabase account (database), and a Cloudflare account (R2, for photos).
- Optional, for real sign-in codes: an MSG91 account with DLT registration (sender ID and an OTP template approved
  for India). This takes days, so start early. Until then, use the demo mode in step 8.
- Node 22 or newer and pnpm 12 on your computer, to run migrations and set-up commands.

## 1. Make the secrets

Run each command once and keep the output in a password manager. Never commit them.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # run 5 times:
# JWT_ACCESS_SECRET, OTP_HMAC_SECRET, APP_DB_PASSWORD, BFF_SECRET, CRON_SECRET
pnpm --filter @amigo/api exec web-push generate-vapid-keys                   # VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
```

## 2. Database (Supabase)

1. Create a project in the **Mumbai (ap-south-1)** region, with a strong database password.
2. Open **Connect** and copy two connection strings:
   - **Session pooler** (port 5432, user `postgres.<project-ref>`): this is `MIGRATION_DATABASE_URL`, the table owner.
     The "direct connection" also works if your network has IPv6.
   - **Transaction pooler** (port 6543): take it and replace the user with `amigo_app.<project-ref>` and the password
     with your `APP_DB_PASSWORD`. This is the API's `DATABASE_URL`. The API connects as the restricted `amigo_app` role
     so row-level security applies to every query.
3. From this folder, create the tables and the `amigo_app` login. Values set in the shell take precedence over `.env`:

   ```powershell
   $env:MIGRATION_DATABASE_URL = "<session pooler URL>"
   $env:APP_DB_PASSWORD = "<APP_DB_PASSWORD>"
   pnpm db:migrate
   ```

   It ends with `amigo_app role ready`. Run the same command after every release that adds a migration.
4. Turn on backups that fit your plan, and before the pilot, restore one into a scratch project to prove it works
   (a launch-gate item).

## 3. Photo storage (Cloudflare R2)

1. In R2, create a bucket named `amigo-uploads`. Leave public access **off**: every photo is served through a link that
   expires within minutes, issued only after a permission check.
2. Create an R2 API token with **Object Read & Write** on that bucket. Note the Access Key ID, the Secret Access Key
   and the S3 endpoint `https://<account-id>.r2.cloudflarestorage.com`.
3. Add a CORS policy to the bucket, so phones can upload straight to it (use your real app addresses):

   ```json
   [
     {
       "AllowedOrigins": ["https://amigo.example.in", "https://office.amigo.example.in", "https://jobs.amigo.example.in"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

Supabase Storage works too: use its S3 endpoint `https://<project-ref>.supabase.co/storage/v1/s3`, the project's
region as `S3_REGION`, and S3 access keys from Storage settings.

## 4. Put the code on GitHub

```bash
git init
git add .
git commit -m "Amigo OS"
git remote add origin https://github.com/<you>/amigo-os.git   # a private repository
git push -u origin main
```

`.env` is ignored by `.gitignore`, so your local secrets stay on your computer. Check `git status` before the first
commit anyway.

## 5. The API on Vercel

1. **Add New Project**, import the repository and set **Root Directory** to `apps/api`. The `apps/api/vercel.json`
   file sets the install and build commands (it builds the shared packages first) and a daily cron.
2. Add the environment variables below, then deploy. After the first deploy, open **Settings, Functions** and set the
   function region to **Mumbai (bom1)**, next to the database, and redeploy.

| Variable | Value |
|---|---|
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` (Vercel then uses the pnpm version pinned in `package.json`) |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the transaction-pooler URL with the `amigo_app` user (step 2) |
| `JWT_ACCESS_SECRET`, `OTP_HMAC_SECRET` | from step 1 |
| `PUBLIC_API_URL` | the API's own address, such as `https://amigo-api.vercel.app` |
| `CORS_ORIGINS` | the four web addresses, comma-separated |
| `STORAGE_DRIVER` | `s3` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | from step 3 (`S3_REGION=auto` for R2) |
| `JOBS_ENABLED` | `false` |
| `CRON_SECRET` | from step 1 (Vercel's cron sends it automatically) |
| `BFF_SECRET` | from step 1 |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | from step 1; the subject is `mailto:` a monitored address |
| `SMS_PROVIDER` and its keys | `msg91` with `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID`, or leave `none` for now |
| `DEMO_ACCOUNTS`, `DEMO_OTP` | only for a public demo; see step 8 |

The API refuses to start with an unsafe production setup: development sign-in codes on, an example secret, local file
storage on Vercel, or no cron secret on Vercel. The deployment log shows which setting is wrong.

Check it: `https://<api>/api/v1/health` should answer `{"status":"ok","database":"up"}`.

## 6. The four web apps on Vercel

Create one Vercel project per app, each from the same repository:

| Project | Root Directory | Who uses it |
|---|---|---|
| resident | `apps/resident-web` | residents |
| office | `apps/admin-web` | the society office and committee |
| jobs | `apps/provider-web` | plumbers, electricians and other providers |
| platform | `apps/platform-web` | Amigo staff only |

Each folder's `vercel.json` sets the build. Give every project these variables, and set its function region to Mumbai:

| Variable | Value |
|---|---|
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` |
| `API_URL` | `https://<api>/api/v1` |
| `BFF_SECRET` | the same value as the API's |
| `STORAGE_ORIGIN` | the bucket origin, such as `https://<account-id>.r2.cloudflarestorage.com` (photos load under the security policy) |
| `RESIDENT_WEB_URL`, `ADMIN_WEB_URL`, `PROVIDER_WEB_URL` | the three app addresses (links between the install pages) |

The install pages are built ahead of time, so after changing `*_WEB_URL`, redeploy the web apps. When all four are up,
put their final addresses into the API's `CORS_ORIGINS` and redeploy the API.

## 7. Background jobs

The jobs deliver phone alerts, flag overdue complaints, send confirmation reminders, close resolved complaints nobody
confirmed, and clean up. On Vercel they run only when something calls `GET /api/v1/internal/jobs/run` with
`Authorization: Bearer <CRON_SECRET>`.

- `apps/api/vercel.json` schedules a call once a day at 02:30 UTC (08:00 in India), which Hobby allows.
- Phone alerts wait for the next run, so add a call every 5 minutes. On Vercel Pro, change the schedule in
  `apps/api/vercel.json` to `*/5 * * * *`. On Hobby, use a free external scheduler such as cron-job.org, with that
  address and header.

Check it: calling the address without the header returns 401; with it, a list of the five jobs and their timings.

## 8. First data: staff account and the demo society

Run these from your computer against the production database. Build once with `pnpm --filter @amigo/api build`.
In PowerShell, set the production values first; anything not set comes from your local `.env`:

```powershell
$env:DATABASE_URL = "<the API's DATABASE_URL>"
$env:JOBS_ENABLED = "false"
pnpm --filter @amigo/api platform create-platform-admin --mobile +91XXXXXXXXXX --name "Your Name"
```

The platform admin signs in to the staff console with a real SMS code. The demo code never works for a platform admin.

**A public demo.** Anyone can open the apps and try them with shared demo numbers that sign in with a code printed on
the sign-in page; no SMS is sent to them.

1. On the API, set `DEMO_ACCOUNTS=resident:+919822222222,admin:+919811111111,provider:+919833333333` and
   `DEMO_OTP=<any 6 digits>`, then redeploy the API. The sign-in pages show the demo pass on the next page load.
2. Create the demo society, with the demo office number as its admin:

   ```powershell
   pnpm --filter @amigo/api platform create-society --name "Amigo Demo Society" --code DEMO --admin-mobile +919811111111 --admin-name "Ravi Kumar" --city Pune --state Maharashtra
   ```

3. Fill it with towers, a resident, a verified provider, sample complaints, a parking report, notices and a booking:

   ```bash
   node scripts/seed-demo.mjs https://<api>/api/v1
   ```

   It is safe to run again; it adds only what is missing.

Anyone can post in the demo society, so keep real societies off a public demo. For the pilot, the safest setup is a
second deployment with its own database and no `DEMO_*` settings. To end the demo, remove `DEMO_ACCOUNTS` and
`DEMO_OTP` and redeploy the API. The web apps notice on their own.

**A real society.** Create it with `platform create-society` and the office's real admin number. The office then adds
towers and flats and shares invitation codes from the office app.

## 9. Check it on a phone

1. Open `https://<resident>/install` on an Android phone in Chrome. "Install the app" adds Amigo to the home screen.
   On an iPhone, use Safari: Share, then Add to Home Screen.
2. Open the installed app, sign in (demo pass or a real number) and report a problem with a photo.
3. In Profile, turn on phone alerts. From the office app on a computer, post a notice and check that the phone shows
   the alert within one job run.
4. Work through `docs/UAT.md`.

## 10. Custom domains (optional)

Add a domain in each Vercel project (for example `amigo.example.in`, `office.amigo.example.in`,
`jobs.amigo.example.in`, `api.amigo.example.in`). Then update `CORS_ORIGINS`, `PUBLIC_API_URL`, `API_URL`, the
`*_WEB_URL` settings and the bucket CORS policy, and redeploy.

## If the API cannot run on Vercel

`infra/api.Dockerfile` builds the API as an ordinary long-running server for Render, Railway, Fly.io or any VM (it has
not been built yet: no Docker on the development machine). On such a host, set `JOBS_ENABLED=true` and skip the cron;
local disk storage is acceptable only on a single server with a persistent disk. Set `TRUST_PROXY` to the number of
proxies in front of the API. Set `BFF_SECRET` only if the web apps run behind a proxy that sets `X-Real-IP` or
`X-Forwarded-For`, because the web server trusts those headers when it passes on the visitor's address.

## Checked locally, and not yet checked

Checked on the development machine on 9 and 10 December 2026:

- `pnpm --filter <app>... build`, the exact build each web project runs, succeeds for all four web apps.
- The API compiles for production and boots with `NODE_ENV=production` and Vercel-style settings on a spare port:
  health OK, API docs off, the jobs endpoint refuses without the secret and runs all five jobs with it, the demo is off
  by default, sign-in without an SMS vendor fails with a clear message, and HSTS is sent. With local storage and no
  cron secret it refuses to start, naming both problems.
- `scripts/seed-demo.mjs` against a fresh society, twice; the resident, office and provider apps show the seeded data.
- The S3 signing matches AWS's published test vectors; the R2 and Supabase URL shapes are covered by tests.

Only a real deploy can check:

- That Vercel's NestJS support builds this monorepo API correctly, including NestJS dependency injection, and that
  the build commands in `vercel.json` run as written.
- Supabase's transaction pooler with the custom `amigo_app` user.
- Uploads to and downloads from a real R2 or Supabase bucket, and the bucket CORS policy.
- MSG91 or Twilio delivering a real code, and phone alerts reaching a real phone.
- Installing the app on a physical Android phone and iPhone.
