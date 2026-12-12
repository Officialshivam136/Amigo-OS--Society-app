# Phone-ready apps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the resident, office and provider apps feel like complete Android apps on localhost, running as
production builds on a fresh demo database, ready for the owner to check in Chrome's phone mode.

**Architecture:** Shared app-state screens (loading, error, not found, offline, back link) go into
`@amigo/web-core/screens` and are wired into each Next app through the App Router's special files. Touch sizing is
one `pointer: coarse` block in the shared stylesheet. Amigo Jobs gets its own stylesheet and icon navigation, reusing
the resident app's patterns. Verification is the existing full-stack script (`scripts/e2e-stack.mjs`, extended) plus a
phone-size audit with headless Chrome (412 x 915, Android user agent).

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, shared CSS in `packages/ui/src/styles.css`.

**Spec:** `docs/superpowers/specs/2026-12-10-phone-ready-apps-design.md`

## Global Constraints

- Test target: Chrome on localhost, Android phone size 412 x 915.
- Production builds (`next build` / `next start`, compiled API) on API 4000 and apps 3000 to 3003.
- The demo runs on a new database `amigo_demo`; the existing local database is not changed or deleted.
- Demo sign-in on: `DEMO_ACCOUNTS=resident:+919822222222,admin:+919811111111,provider:+919833333333`, `DEMO_OTP=246810`.
- Touch targets at least 44px tall on touch screens.
- Copy is plain, sentence case, no apologies in errors.
- Do not commit or push unless the owner asks (harness rule).
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck` stay green; the end-to-end script ends with every check passed.

## Review Focus

1. Going offline in an installed app, then tapping a link: expect the offline notice and, on failure, the error screen with "Try again", never a blank page. (Task 1 checks the banner and the error screen in the phone audit with the network turned off.)
2. A mistyped or stale link, signed in: expect the branded "page not found" screen with a way home. (Task 1, e2e check per app.)
3. A slow page load after tapping the bottom bar: expect the loading screen inside the app frame, bottom bar still visible. (Task 1, phone audit with a throttled network.)
4. A long chart period on the office dashboard on a phone: expect the most recent days visible without swiping. (Task 4, audit screenshot.)
5. Chrome's install flow from the sign-in page: the manifest screenshots must load and match their declared sizes, or Chrome falls back to the plain install sheet. (Task 5, e2e check reads PNG sizes.)

---

### Task 1: App-state screens in every app

**Files:**
- Create: `packages/web-core/src/screens.tsx`
- Modify: `packages/web-core/package.json` (export `./screens`)
- Modify: `packages/ui/src/styles.css` (append `.app-state`, `.skeleton`, `.offline-banner`, `.back-link`)
- Create per app (`resident-web`, `admin-web`, `provider-web`): `app/(app)/loading.tsx`, `app/(app)/error.tsx`, `app/not-found.tsx`, `app/global-error.tsx`
- Create for `platform-web`: `app/not-found.tsx`, `app/(app)/error.tsx`, `app/global-error.tsx`
- Modify: the shells that render the bottom bar or sidebar (resident `app/(app)/layout.tsx`, admin `components/admin-shell.tsx`, provider `app/(app)/layout.tsx`) to render `<OfflineBanner />`
- Test: `scripts/e2e-stack.mjs`

**Interfaces:**
- Produces (from `@amigo/web-core/screens`):
  - `PageLoading(): JSX.Element` with `role="status"` and visible text "Loading"
  - `ErrorScreen(props: { reset?: () => void }): JSX.Element` (client) — heading "Something went wrong"; when `navigator.onLine` is false the text says "You're offline. Check your internet connection, then try again."; buttons "Try again" (calls `reset`) and "Go to home" (`/`)
  - `NotFoundScreen(): JSX.Element` — heading "We couldn't find that page", text "The link may be old or mistyped.", link "Go to home"
  - `OfflineBanner(): JSX.Element | null` (client) — shown only while offline: "You're offline. Changes won't be saved until you reconnect."
  - `BackLink(props: { href: string; children: ReactNode }): JSX.Element` — `next/link` with the `chevron` icon turned to point left, class `back-link`, at least 44px tall

- [ ] **Step 1: Add the failing e2e check.** In the per-app loop of `scripts/e2e-stack.mjs`, and once for the signed-in resident and admin browsers, fetch `/this-page-does-not-exist` and check status 404 and text (after stripping `<!-- -->`) contains "We couldn't find that page". Name: `${app}: unknown page shows the app's not-found screen`.
- [ ] **Step 2: Run `pnpm e2e:stack` against the running dev stack; expect those checks to FAIL** (Next's default "This page could not be found").
- [ ] **Step 3: Implement `screens.tsx` and the styles.** `global-error.tsx` must render its own `<html><body>` and import the app's CSS. The skeleton is a title bar plus three card placeholders with a shimmer that stops under `prefers-reduced-motion`.
- [ ] **Step 4: Add the per-app special files** (each a one-line wrapper around the shared screen; `error.tsx` files start with `'use client'`).
- [ ] **Step 5: Run `pnpm e2e:stack`; expect all checks PASS.** Run the phone audit with the browser context set offline after the first load (`context.setOffline(true)`) and tap a bottom-bar link: expect the banner, then the error screen. Throttle to slow 3G and tap a bottom-bar link: expect the skeleton with the bottom bar still on screen.
- [ ] **Step 6: `pnpm typecheck && pnpm lint && pnpm format:check` → no errors.**

### Task 2: Easy back links on inner screens

**Files:**
- Modify: resident `components/{booking-detail,neighbour-detail,notices,parking-report-detail,request-detail}.tsx`
- Modify: admin `components/{complaint-detail,neighbour-case,parking-report-detail,service-booking,service-provider}.tsx`
- Modify: provider `components/job-detail.tsx`
- Modify: platform `components/{new-society,society}.tsx`

**Interfaces:**
- Consumes: `BackLink` from Task 1.

- [ ] **Step 1: Check that fails now:** `grep -rn "← " apps/*/components` lists 19 lines.
- [ ] **Step 2: Replace each `← Label` link with `<BackLink href="…">Label</BackLink>`, keeping its target and label.**
- [ ] **Step 3: `grep -rn "← " apps/*/components` → no output.** The phone audit reports `back=true` on every detail screen.

### Task 3: Touch targets on touch screens

**Files:**
- Modify: `packages/ui/src/styles.css`

- [ ] **Step 1: Baseline:** the phone audit lists small targets (filter chips at 34px, "Show flats" at 23px, iPhone link at 31px).
- [ ] **Step 2: Add a `@media (pointer: coarse)` block giving `.btn`, `.chip`, `button`, `select`, text inputs and `textarea` a 44px minimum height** (checkboxes and radios keep their size; give them a 44px label hit area instead).
- [ ] **Step 3: Re-run the audit: no target under 40px except the brand link and inline text links.** Look at the office Complaints, Parking and Buildings screenshots to confirm nothing overlaps.

### Task 4: Office dashboard chart shows recent days on a phone

**Files:**
- Modify: `apps/admin-web/components/charts.tsx` (`TrendChart`)

- [ ] **Step 1: Baseline screenshot:** at 412px the dashboard chart ends at 27 Nov while the data is in December.
- [ ] **Step 2: In `TrendChart`, keep a ref on `.chart-scroll` and scroll it fully right after mount and whenever `points` changes.**
- [ ] **Step 3: Audit screenshot of `/` and `/reports` at 412px shows the latest days and their bars;** the desktop view is unchanged.

### Task 5: Amigo Jobs matches the other apps, plus install polish

**Files:**
- Create: `apps/provider-web/app/provider.css` (imported in `app/layout.tsx`)
- Modify: `apps/provider-web/components/header.tsx`, `provider-nav.tsx`, `jobs-list.tsx`, `profile-view.tsx`
- Modify: `apps/provider-web/app/layout.tsx` (viewport `themeColor: '#14201e'`), `app/manifest.ts`
- Modify: `apps/{resident,admin,provider}-web/app/manifest.ts` (add `screenshots`)
- Create: `apps/{resident,admin,provider}-web/public/screenshots/*.png`
- Test: `scripts/e2e-stack.mjs`

**Interfaces:**
- Consumes: icons `wrench`, `bell`, `user`, `logout`, `inbox` from `@amigo/ui`.

- [ ] **Step 1: Add failing e2e checks:** provider manifest has 2 shortcuts (`/`, `/notifications`) and `theme_color` `#14201e`; every phone app's manifest has at least one screenshot with `form_factor: 'narrow'`, each served with status 200, and each PNG's width and height (bytes 16 to 23 of the file) equal its declared `sizes`. Run `pnpm e2e:stack`: those checks FAIL.
- [ ] **Step 2: Restyle Amigo Jobs:** dark header (`#14201e`, white brand, society name, log-out as an icon button with label "Log out"); bottom bar with icons (Jobs `wrench`, Alerts `bell`, Profile `user`) using the resident bar's markup; job cards in the resident request-card style; an icon empty state ("No jobs right now. New jobs from the society will show up here."); initials avatar on Profile.
- [ ] **Step 3: Take narrow screenshots (824 x 1830, 412 x 915 at 2x) of each app's main screen from the demo data** and add them to each manifest with a label; the office also gets one `wide` 1600 x 1000 dashboard screenshot.
- [ ] **Step 4: `pnpm e2e:stack` → all checks PASS;** audit screenshots of provider `/`, a job, Alerts and Profile look consistent with the resident app.

### Task 6: Production run on the demo database, and the owner's check

**Files:**
- Modify: `docs/architecture.md` (section "Phone-ready apps (December 2026)"), `docs/UAT.md` (phone-mode checklist rows)

- [ ] **Step 1: Stop the dev API and web servers; `pnpm build` → every package builds.**
- [ ] **Step 2: Start production:** API `node dist/main` from `apps/api` (demo variables, `OTP_DEV_MODE=true`, output to `.api-dev.log`); each app with `next start -p <port>`. Load `http://localhost:3000/login` in headless Chrome: no failed requests and no console errors (confirms the production CSP's `upgrade-insecure-requests` does not break `http://localhost`; if it does, drop that directive when the app's own URL is `http://localhost`, and add an e2e check for it).
- [ ] **Step 3: `pnpm e2e:stack` against the production servers on the existing database → every check passes.**
- [ ] **Step 4: Create `amigo_demo`, run `pnpm db:migrate` with both database URLs pointing at it, create the demo society (`--name "Amigo Demo Society" --code DEMO --admin-mobile +919811111111 --admin-name "Ravi Kumar" --city Pune --state Maharashtra`) and a platform admin, restart the API on it, then `node scripts/seed-demo.mjs` → it reports the sample content.**
- [ ] **Step 5: Phone audit of every screen of the three apps on the demo data: no sideways scroll, no console errors, no small targets; read the screenshots.**
- [ ] **Step 6: Update the docs; `pnpm format:check` → clean.** Leave all servers running and give the owner the check steps (Chrome, F12, Ctrl+Shift+M, pick a Pixel or Galaxy phone, open each app, use the demo pass, install).
