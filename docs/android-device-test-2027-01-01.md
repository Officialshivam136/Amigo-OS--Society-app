# Android USB test — 1 January 2027

Test device: Android 14, model 22101316I, Chrome, 392 CSS pixel viewport width.
The resident app ran locally through `adb reverse` at `http://localhost:3000`.
This is a physical-device development-build check, not deployed-production UAT.

## Verified

- Demo OTP request and verification completed in Chrome; the resident home loaded the existing Sunrise Heights demo data.
- Requests, parking, home services, private cases, notices, profile, help and the complaint form loaded without horizontal document overflow.
- The public install page and the friendly not-found page rendered.
- The service worker activated. Its cache contained only `/offline.html`.
- Android notification permission was granted by the user.
- A real Chrome push subscription registered successfully after the fix below.
- A comment on local demo complaint CMP-000016 generated an alert delivered through Google's push service. Chrome's service-worker notification list contained the expected title, safe message and society-aware routing data.
- The profile displayed “Phone alerts are on for this device.”
- The user tapped the Android alert; Chrome opened CMP-000016 with the correct `society` query parameter, and the complaint detail loaded.
- With network disabled for the Amigo tab through DevTools, navigation displayed "You are offline" and a Try again button. The connection was restored without changing the phone's Wi-Fi or mobile-data settings.
- Chrome offered the rich app installation sheet with the app title and description. The user installed Amigo and opened it from the home screen. `matchMedia('(display-mode: standalone)').matches` returned `true`, and complaint details loaded while online.

## Defect found and fixed

`PushSubscription.toJSON()` includes `expirationTime` (Chrome supplied `null`).
Strict API validation rejected it with HTTP 400: `subscription.expirationTime: property expirationTime should not exist`.

`SubscriptionDto` now accepts an optional nullable, non-negative numeric expiration time.
Unknown properties are still rejected. Storage continues to use the canonical endpoint and keys.
The same real-phone subscription then registered with HTTP 200.

Six regression cases cover null, numeric and omitted expiration times, invalid values and unknown properties.
They passed using a temporary TypeScript decorator-metadata transformer because the default API Vitest runner's SWC native binding could not load under this Windows sandbox.
API TypeScript compilation, targeted ESLint and formatting checks passed.

## Remaining checks

- An office browser UI pass and a full provider booking workflow.
- Confirming whether the successfully uploaded phone JPEG came from camera capture or gallery selection.
- Multi-society routing with a user who belongs to two societies.
- iPhone and deployed HTTPS testing, real SMS delivery, and the rest of `UAT.md`.

## Reconnected-device smoke test, 18:21-18:28 IST

Reconnected the same Android 14 phone (392 CSS pixel viewport), restored USB reverse forwarding for
ports 3000, 3001, 3002 and 4000, and restarted the existing embedded database on port 5433 and local
development servers. The database URL override applies only to the launched processes.

- API health returned HTTP 200 with `database: up`; all three public install pages returned HTTP 200.
- Resident requests, parking, services, private cases, notices, profile, help, report, install and not-found
  routes loaded at their expected paths, with no horizontal document overflow or uncaught JavaScript exceptions.
- Office and provider accounts completed separate sign-in through their phone UI using development OTPs.
  Public demo mode was disabled in this runtime.
- Office dashboard, complaints, parking, services, reports and install screens loaded at their expected paths.
- Provider jobs, profile, notifications and install screens loaded at their expected paths. The current-jobs
  list was empty; this pass did not create a new job or complete the outstanding booking.
- All checked office and provider pages had no horizontal document overflow or uncaught JavaScript exceptions.
  Resident report and office dashboard screenshots were also inspected visually.
- Offline navigation displayed "You are offline" with "Try again" after the service worker settled.
  The first short wait captured the app splash and was inconclusive; the repeat observed the fallback.
  Network emulation was then disabled and the resident profile reopened.
- TypeScript checks passed across the workspace. Shared web tests passed (24), workflow tests passed (44),
  and push-subscription DTO regression tests passed (6), using the existing temporary metadata transformer.
- Workspace lint initially found seven CommonJS-import errors in temporary `.storage` phone helpers.
  Excluding this generated local storage directory in `eslint.config.mjs` made workspace lint pass.

This adds a mobile office/provider navigation pass to the earlier evidence. Desktop office UAT, full booking
completion/rating, fresh camera uploads, new push delivery, production HTTPS and iPhone checks remain separate.
Machine-readable results are in `.storage/android-phone-results.json`, `.storage/device-app-results.json`
and `.storage/device-offline-result.json`; screenshots are in `motion/`.

## Photo-upload follow-up

The first USB setup forwarded the web apps but omitted API port 4000. Sign-in and lists use the web proxy,
but local signed upload/download links point directly to port 4000. As a result the phone could pick a file but
its upload failed with “Upload failed. Check your connection and try again.”

The failure was reproduced through the resident upload control with a test PNG. After adding
`adb reverse tcp:4000 tcp:4000`, repeating the same upload produced a `thumb done` attachment with no error.
A JPEG selected or captured on the phone subsequently reached `thumb done` with no upload error.
Pressing “Take photo” subsequently opened Android's native `com.android.camera/.OneShotCamera` activity.
The camera-versus-gallery origin of the earlier JPEG still needs the user's confirmation.

`pnpm dev:android` (or `node scripts/android-usb.mjs <path-to-adb>`) now sets up all three phone apps and the
API/storage port together. Run it again after reconnecting the phone. This is a local USB setup correction;
cloud uploads still go directly to the configured bucket.

## Report-submission follow-up

The resident form silently disabled Send report when the title contained fewer than 3 characters or the
description fewer than 5 characters. The user's two-character title reproduced this problem. After extending
the title, the user submitted CMP-000041 successfully; reading it through the authenticated API confirmed
status `SUBMITTED` and one saved attachment.

The form now shows the minimum lengths, accepts a submit attempt to display a specific validation message,
and focuses the first invalid field. Editing a field clears the previous error. Sending remains disabled while
uploads or submission are in progress. The new hints, messages and button labels have Hindi translations.

Seven physical-phone interaction checks passed: missing category, a two-character title, whitespace title,
short description, clearing an error on edit, visible length hints, and a valid form ready for submission.
No extra report was created by these checks. Resident TypeScript, targeted lint/format checks and all 24
existing web-core tests also passed. Temporary interaction results are in `.storage/phone-report-validation.json`.

## Office and maintenance workflow

Using the normal authenticated API, the demo society admin put CMP-000041 under review and assigned it to
an existing active maintenance test account. The maintenance account signed in using a development-only
OTP, started work and marked the complaint resolved. The history recorded
`SUBMITTED -> UNDER_REVIEW -> ASSIGNED -> IN_PROGRESS -> RESOLVED`.
The resolution reason explicitly states that this was a local demo test and no real repair was performed.

The resident API returned `can_confirm: true` and retained the photo attachment. An internal office note
was visible to the office account and excluded from the resident response. Android received the four
status-change notifications, including "Status: Resolved", with the correct reference and society routing data.
The user tapped the resolved notification, confirmed the fix and rated the work. The resident API then
returned CMP-000041 as `CLOSED` with a five-star rating and one attachment still present.
This checks API role separation and the resident phone; it is not an office UI test.

## Service-booking workflow

Created local demo plumbing request SRV-000030 through the resident phone's authenticated proxy, using an
idempotency key to avoid duplicate requests. The description explicitly says no real visit or payment is requested.
The society admin assigned the existing verified demo provider. The provider authenticated separately,
accepted the job and submitted a quotation: labour 10,000 paise (INR 100), material 0 and tax 0, valid for one day.

The resident phone displayed `AWAITING_APPROVAL`, the correct INR 100 breakdown and an enabled
"Approve INR 100" button, without horizontal overflow. The user was asked to approve the demo quotation.
The user approved the quotation on the phone. The provider API then returned `CONFIRMED` with the agreed
total still 10,000 paise. The provider started and completed the demo job, recording notes that no real visit,
repair or payment took place. History records `CONFIRMED -> IN_PROGRESS -> COMPLETED`.
The resident API returned `can_close: true`; rating correctly remains unavailable until closure.
On the reconnected Android phone, the resident confirmed completion and submitted a five-star demo rating.
The authenticated API returned `CLOSED`, the saved rating and comment, and `can_rate: false`; the detail screen
showed the rating without horizontal overflow. No real service or payment took place.

## Observations

- The profile's Help and profile-icon links measured 40px high; two text links measured less than 44px. These should receive an additional touch-target review.
- The initial local API could not authenticate to an unrelated PostgreSQL listener on port 5432. For this session the repository's existing embedded database ran on IPv6 loopback port 5433, with an API process-only URL override. The `.env` file was not changed.
- Screenshots and temporary test output are in `motion/android-usb-*.png` and `.storage/android-phone-results.json`. The final not-found row in that JSON was interrupted by navigation and is not evidence for the not-found check; that page was separately observed earlier in the session.
