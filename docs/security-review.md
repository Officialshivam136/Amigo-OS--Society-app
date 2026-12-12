# Security review: integration, security and QA (Sprint 9)

Reviewed 9 and 10 December 2026, before the pilot deployment. It covers the changes made for going live (public demo,
SMS sign-in, cloud file storage, scheduled jobs, installable apps) and re-checks the launch-gate rules in
`Amigo OS — MVP Engineering Plan.md` (Security and tenant isolation) and `engineering.md` (section 25).

## Method

- Read the new code paths: demo sign-in, the SMS senders, the jobs endpoint, the S3 driver, the web security headers,
  the service workers, the install page, and how the visitor's IP reaches the per-IP limits.
- `pnpm audit`, for production dependencies and the full tree.
- Automated checks: the API test suite (unit and HTTP tests against a real Postgres with row-level security), the
  database tenant-isolation tests, and `scripts/e2e-stack.mjs` (206 checks through the real web servers, run with the
  demo switched on).
- A production-mode boot of the compiled API with Vercel-style settings, and a short load run on the development
  machine.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | High | **Per-IP sign-in limits would see one IP for everyone on Vercel.** Vercel replaces `X-Forwarded-For` at its edge, so an API behind it sees the web server's address, not the visitor's. All visitors would share one limit of 30 code requests an hour: sign-in jams for everyone, and an attacker is not slowed individually. | Fixed. The web server passes the visitor's IP in `x-amigo-client-ip`, together with a shared `BFF_SECRET`; the API uses it only when the secret matches, compared in constant time. Tested by unit tests and an HTTP test: 30 requests from one visitor, the 31st refused, another visitor unaffected. |
| 2 | Medium | **The web apps sent no security headers.** No content security policy; any site could frame the sign-in page (clickjacking). | Fixed. All four apps send a CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`), `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy, a permissions policy (camera for photos only) and HSTS in production. Checked on every app by `e2e-stack`. |
| 3 | Medium | **Notices had no rate limit.** Every notice alerts every resident. A shared demo office account, or a stolen office session, could flood a society's phones. | Fixed. 20 notices a day per person, far above normal office use. Tested. |
| 4 | Medium | **A misconfigured Vercel deploy would fail silently.** Uploads would be saved to the function's temporary disk and lost; background jobs (phone alerts, auto-close) would never run. | Fixed. In production on Vercel the API refuses to start without `STORAGE_DRIVER=s3` and `CRON_SECRET`, naming the problem. Tested, and seen on a real production-mode boot. |
| 5 | Low | **Build-tool advisories.** `effect` (high, ReDoS, GHSA-3924-r96c-gp9w) under the Prisma CLI, and `minimatch` (low) under the Nest CLI and ESLint. Neither runs in the deployed apps. | Fixed with pnpm overrides to the patched versions. `pnpm audit` now reports none; the Prisma CLI was re-checked (`validate`, `migrate status`). |
| 6 | Accepted | **The public demo is shared.** Everyone who uses a demo number is the same account, so a visitor can post notices, complaints or service requests that later visitors see. | Contained, not removed. The demo code works only for the listed numbers, never for a platform admin (a separate check after the code is accepted), and per-IP limits still apply. Shared per-account limits cap volume (complaints 30/hour, parking reports 20/hour, uploads 60/hour, notices 20/day). Row-level security keeps the demo society apart from others. Recommendation: run the public demo as a separate deployment with its own database, and never list real people's numbers in `DEMO_ACCOUNTS`. There is no automatic demo reset yet. |
| 7 | Accepted | **The CSP allows inline scripts** (`'unsafe-inline'`). Next.js uses inline bootstrap scripts, and so do the text-size and install scripts. A nonce-based policy would force every page to be rendered per request. | Accepted for the pilot. Sign-in tokens are in httpOnly cookies that page scripts cannot read, React escapes output, and the CSP still blocks scripts from other sites, plugins, framing and form posts elsewhere. Revisit with nonces later. |
| 8 | Low, accepted | **Upload size is checked after the upload when using a bucket.** A presigned PUT cannot cap size the way the local upload route does, so an oversized file can sit in the bucket briefly. | The API checks size and file type (magic bytes) before attaching a file, deletes files that fail, and the cleanup job removes unclaimed uploads. Upload links are limited to 60 an hour per person and expire after 15 minutes. |

## Checked and found sound

- **Jobs endpoint.** Not found (404) when `CRON_SECRET` is unset, so it does not exist on a normal server; otherwise
  401 without the exact `Bearer` secret (constant-time comparison). Hidden from the API docs. Runs each job once and
  returns only job names and timings.
- **SMS senders.** Failures are logged without the phone number or the code. A vendor failure returns a clear 503, and
  the code is not left half-issued. Sign-in codes are still stored hashed, expire, and lock after repeated wrong tries;
  this applies to demo numbers too, and a wrong code is refused (checked by `e2e-stack`).
- **Demo endpoint.** `GET /auth/demo` reveals only what the sign-in page shows anyway: the demo numbers and code. It
  says `enabled: false` on a normal deployment.
- **Service workers** cache only the offline page, never a signed-in page or API data (`e2e-stack` checks each app).
  `sw.js` is served with `no-cache`, so fixes reach phones immediately.
- **Install pages** are public and static, hold no user data, and load images only from the app's own address.
  The WhatsApp share link carries only the install page address.
- **Cloud storage.** Photos stay private: uploads use 15-minute signed links bound to the declared file type, and
  downloads use 5-minute signed links issued after the permission check, with the file name sanitised. The signing
  matches AWS's published test vectors.
- **Production configuration.** The API refuses to start with development sign-in codes, an example secret, or (on
  Vercel) local storage or no cron secret. Its API docs page is off in production.

## Launch-gate rules, re-checked

| Rule (MVP plan and engineering.md section 25) | Evidence |
|---|---|
| Tenant isolation: another society's records return not-found, flat and body identifiers cannot be swapped, attachments cannot be fetched across societies | `packages/db/test/tenant-isolation.test.ts`; `apps/api/test/{societies,complaints,parking,neighbour,services}.e2e.test.ts` |
| Authentication: correct, wrong, expired and over-limit codes; expired access token; reused refresh token revokes the family; deactivated account | `apps/api/test/auth.e2e.test.ts`, `demo-sms.e2e.test.ts` |
| Confidential cases: unrelated residents, unassigned admins and security staff are refused; no case text in alerts | `apps/api/test/neighbour.e2e.test.ts` |
| Internal comments never reach residents (filtered on the server) | `apps/api/test/complaints.e2e.test.ts` |
| Logs hold no codes, tokens or complaint text | Code review of the new senders and jobs endpoint; earlier sprints' logger configuration |
| No unresolved critical or high security defects | None open after this review (finding 1 fixed) |

## Load check (indicative only)

On the development machine (Windows, embedded Postgres, request logging on), one request at a time took 12 to 40 ms
(median) on the busiest reads: office dashboard, complaint lists, notices and the 30-day report. With 25 requests at
once, it served 40 to 95 requests a second with a median of 255 to 565 ms and no errors. A pilot society of a few
hundred homes is far below that. Production numbers depend on Vercel and Supabase and should be measured after
the first deploy.

## Still open before the pilot

- **Privacy policy and terms.** The sign-in page mentions them, but neither exists yet. They need legal input.
- **Backups.** A restore has not been tested.
- **Real SMS and real phones.** Code delivery by MSG91 or Twilio, and phone alerts on a physical Android phone and
  iPhone, have not been tested.
- **Super Admin exceptional access, data retention, breach response.** These remain open decisions in the MVP plan.

## Addendum: OWASP Top 10 pass on the phone apps (12 December 2026)

Run against the production builds and the API on localhost, after the phone-ready and motion work. Method: dependency
audit, secret scan of the tracked files and of git history, a search of the code for dangerous sinks, a live probe of
all four apps and the API (headers, CORS, sign-in, roles, society boundaries, CSRF, path tricks, rate limits), and
the existing test suites.

| OWASP | What was checked | Result |
|---|---|---|
| A01 Broken access control | Every API route refuses a visitor with no token; a resident and a provider are refused office actions (posting notices, listing members); neither resident nor society admin reaches the platform API; another society's id is refused; an unknown record id is "not found"; cross-site POSTs without the custom header get 403; `..` and encoded slashes in the proxy path never leave `/api/v1` | Pass. Row-level security and tenant tests (earlier sprints) cover the database side |
| A02 Cryptographic failures | Secrets only in `.env` (never tracked, never in history; the only key-shaped string is AWS's documented example in a test); JWT and OTP secrets need 32+ characters and the example values are refused in production; codes are stored hashed; session cookies are httpOnly, SameSite=Lax and Secure in production | Pass |
| A03 Injection | All raw SQL uses tagged templates (parameterised); no `eval`, `Function`, `innerHTML`, or shell calls in app code; the only `dangerouslySetInnerHTML` carries two constant boot scripts; malformed JSON and SQL-shaped query strings get a clean 400 with no stack trace | Pass |
| A04 Insecure design | Per-visitor limits on code requests (30 of 40 refused in the probe), per-number resend wait and attempt limits, create endpoints reject extra fields (no mass assignment) | Pass |
| A05 Security misconfiguration | CSP with `frame-ancestors 'none'`, `object-src 'none'`, `X-Frame-Options: DENY`, `nosniff`, referrer policy on all four apps; no `X-Powered-By`; API sends helmet headers; a foreign origin gets no CORS approval; API docs are switched off when `NODE_ENV=production` (they show on a development API by design) | Pass. The CSP still allows inline scripts (finding 7 above, accepted) |
| A06 Vulnerable components | `pnpm audit` for production and for the whole tree | 0 known advisories |
| A07 Identification and authentication failures | Known and unknown numbers get the same answer (no account enumeration); a wrong code is refused; cookies flagged correctly; refresh-token reuse tests (earlier sprints) | Pass |
| A08 Software and data integrity | Lockfile committed; service workers cache only the offline page; CI runs on GitHub | Pass |
| A09 Logging and monitoring | The only place a code is logged is the development sender, which production refuses to start with | Pass |
| A10 Server-side request forgery | The API makes no server-side requests to addresses supplied by users | Pass |

### Finding fixed in this pass

| Severity | Finding | Fix |
|---|---|---|
| Medium | **Open redirect after sign-in.** The sign-in page sent people to the `next` address in the link if it started with `/` and not `//`. A link such as `/login?next=/\evil.example` passed that test, and browsers read the backslash as a slash, so a crafted link could land a freshly signed-in person on another site (phishing). | `safeNextPath` (`packages/shared/src/safe-redirect.ts`) accepts only a path inside the same app: it refuses other origins, `//host`, backslashes, encoded slashes and backslashes, control characters and `javascript:`. Unit tests for each form (RED, then GREEN), and checked in a real browser with the sign-in form: four hostile `next` values all end on this site. |

### Still open (unchanged)

CSP `'unsafe-inline'`, shared public demo accounts, upload size checked after upload with a bucket, privacy policy and
terms, tested backups, real SMS and real-phone alert testing (see the lists above).
