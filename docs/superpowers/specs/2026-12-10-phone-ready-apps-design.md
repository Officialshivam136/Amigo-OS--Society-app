# Phone-ready apps: design (approved 10 December 2026)

## Intent

The owner wants to check the Amigo apps as a phone app (PWA) before closing this phase. They will test on
**localhost in a Chrome tab in phone mode (Android)**, not on a physical phone. The apps must feel like a complete
app on an Android-sized screen, run as real production builds, and be connected to the backend with clean demo data.

## Goals

- The three phone apps (resident "Amigo", office "Amigo Society Office", provider "Amigo Jobs") work and look right
  at Android phone size (412 x 915), including installing from Chrome.
- Things every app needs that are missing today: a loading screen between pages, a friendly error screen, a
  "page not found" screen, and an offline notice.
- Amigo Jobs gets the same design as the resident and office apps (coloured header, icons in the bottom bar).
- Back links on inner screens are easy to tap (installed apps have no browser back button).
- Touch targets are at least 44px on touch screens.
- The office dashboard chart shows the most recent days on a phone.
- The check runs on production builds against a fresh demo database, with the demo sign-in on.

## Non-goals

- No physical-phone networking (LAN https, tunnels, USB forwarding): the owner chose localhost.
- No deployment, no new product features, no change to the staff console beyond error and not-found screens.
- No iPhone-specific work.

## Anti-goals

- Breaking the end-to-end check (206 checks) or the test suite.
- Touching or deleting the existing local data: the demo runs on a separate database.

## Approaches considered (connection)

| Approach | Trade-off | Decision |
| --- | --- | --- |
| Private https on Wi-Fi | Real phone, needs a certificate on the phone | Not chosen |
| Temporary public tunnel | Easiest on a phone, but public while running | Not chosen |
| USB port forwarding | Android only, needs USB debugging | Not chosen |
| **Localhost in Chrome phone mode** | No real device; Chrome treats localhost as secure, so install and service workers work | **Chosen by the owner** |

## Decided

- Android, Chrome device mode on localhost (owner).
- UI scope above (proposed and approved with the connection choice).

## Builder's calls

- Shared screens (`PageLoading`, `ErrorScreen`, `NotFoundScreen`, `OfflineBanner`, `BackLink`) live in
  `@amigo/web-core`, so all apps use one implementation.
- Production servers on the usual ports (API 4000, apps 3000 to 3003) against a new database `amigo_demo` on the same
  local PostgreSQL; the old database stays as it is.
- Manifest screenshots for Android's richer install sheet, taken from the finished screens.
