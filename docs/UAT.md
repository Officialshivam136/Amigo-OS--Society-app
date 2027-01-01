# Pilot acceptance test (UAT)

Local Android evidence from 1 January 2027 is recorded in [the device-test report](android-device-test-2027-01-01.md). Demo sign-in, home-screen installation and standalone launch, real push delivery and notification navigation, screen rendering and offline fallback were checked on a physical Android phone. The checklist below remains a gate for the deployed apps and both phone platforms.

Run this on the deployed apps (see `docs/DEPLOY.md`) with real phones, before the pilot society starts using Amigo.
Use one Android phone (Chrome) and one iPhone (Safari) for the resident, a computer for the office, and any phone for
the provider. Tick each line only when you saw the result yourself. Write down anything that differs, with a
screenshot.

People needed: someone from the society office, two residents from different flats, one service provider, and the
Amigo staff member running the session.

## 1. Getting the app

- [ ] On Android, open `<resident address>/install`. "Install the app" appears; after tapping it, Amigo is on the
      home screen with the green house icon and opens full screen.
- [ ] On iPhone in Safari, the install page shows the three Share-menu steps; following them puts Amigo on the home
      screen, and it opens full screen.
- [ ] The office app installs from `<office address>/install` on a computer (Chrome or Edge) and opens in its own window.
- [ ] The provider app installs from `<jobs address>/install`.
- [ ] With the phone in flight mode, opening the installed app shows "You are offline" with a Try again button, not
      a browser error.
- [ ] "Share with your neighbours" opens the phone's share sheet (or WhatsApp) with the install link.
- [ ] On Android, Chrome's install sheet shows the app's screenshots (two phone screens per app).
- [ ] Turning off the connection while the app is open shows "You're offline. Changes won't be saved until you
      reconnect." above the bottom bar; it disappears when the connection returns.

## 2. Signing in

- [ ] A resident enters their number, gets an SMS code within a minute, and lands on Home.
- [ ] A wrong code shows a clear message; after five wrong tries the code stops working and a new one is needed.
- [ ] "Resend code" is disabled for the countdown, then sends a new code.
- [ ] Signing out from Profile and opening the app again shows the sign-in page.
- [ ] (Demo deployments only) The demo pass shows a number and code; "Use the demo account" signs in with no SMS.

## 3. Joining the society

- [ ] The office creates an invitation code in the office app and shares it.
- [ ] A new resident enters the code, picks their tower and flat, and sees the society on Home (or "waiting for the
      office" if approval is needed).
- [ ] The office approves the request in Members, and the resident's Home updates.

## 4. Complaints

- [ ] A resident reports a problem with a photo taken by the phone camera. It shows on their Requests list with a
      number such as CMP-000001.
- [ ] The office sees it, assigns it to staff, and adds an internal note. The resident never sees the note.
- [ ] The resident gets an alert when the status changes (in the app, and as a phone alert if switched on).
- [ ] The office marks it resolved; the resident confirms it fixed, or reopens it with a reason.
- [ ] The second resident (other flat) cannot see the first resident's flat complaint.

## 5. Parking

- [ ] A resident adds their vehicle under My vehicles.
- [ ] A resident reports someone in their slot, with a photo. The office assigns it to security, security records
      what they found, and the case is closed with an outcome the resident can read.

## 6. Private complaints

- [ ] A resident files a private complaint about a neighbour. The neighbour's flat sees nothing about it, in any list
      or alert.
- [ ] Only the office person handling it can open it. Alerts say only that a private case changed, never what it
      is about.

## 7. Home services

- [ ] The office adds the provider by mobile number, marks them verified and active.
- [ ] A resident books a plumber; the provider sees the job on Amigo Jobs and sends a price.
- [ ] The resident approves the price; the provider starts and completes the job; the resident rates it.
- [ ] A provider who is not assigned cannot open the booking.

## 8. Notices and reports

- [ ] The office posts an important notice. Every resident sees it at the top of Home and gets an alert.
- [ ] The office takes the notice down; residents no longer see it.
- [ ] Reports show this month's complaints, fix times and overdue work, and the CSV opens in Excel with correct
      Hindi or Marathi names, if any.

## 9. Phone alerts and background jobs

- [ ] A resident turns on phone alerts in Profile and allows notifications. A status change on their complaint
      arrives as a phone alert within the job interval (5 minutes with the recommended cron).
- [ ] Tapping the alert opens that complaint.
- [ ] On iPhone, phone alerts work only after Amigo was added to the home screen; the Profile screen says so.

## 10. Ease of use

- [ ] Text size Larger and Largest (Profile, or Help in the office app) make every screen readable without anything
      cut off.
- [ ] A resident who has never seen the app can report a problem without help. Note where they hesitated.
- [ ] Help pages answer "how do I…" for each feature.
- [ ] Every inner screen (a request, a booking, a job, a notice) has a back button at the top that is easy to tap
      with a thumb; the installed app has no browser back button.
- [ ] On a slow connection, tapping the bottom bar shows grey placeholder cards straight away, then the screen.
- [ ] A mistyped address in any app shows "We couldn't find that page" with a Go to home button.
- [ ] Amigo Jobs looks like the resident app: dark top bar, icons in the bottom bar, a new job marked "New job,
      please reply".

## Hindi and your data

1. On the sign-in page tap हिन्दी. Everything on the page changes and stays Hindi after you reload and after you sign in.
2. Open Profile. Under Language tap English and the app returns to English.
3. Under Your data tap Download my data. A file named amigo-my-data.json is saved. It holds your own details only.
4. Tap Delete my account. The button stays off until you type DELETE. On the demo account it is refused with a clear message.
5. With a real test account: delete it, and check you are signed out, the same number can sign up fresh, and the old reports still show in the society as "Deleted user".
6. As the only admin of a society, deleting is refused until another admin is added.

## Production launch gate (engineering.md section 26)

Status on 10 December 2026, before deployment. Update it after UAT.

| Gate item | Status |
|---|---|
| All P0 modules functional | Built and covered by tests (API suite, tenant-isolation tests, 227-check `e2e-stack`) |
| Android application builds | **Deferred by decision:** the pilot ships as an installable web app (PWA) |
| Admin dashboard operational | Yes, locally |
| Provider portal operational | Yes, locally |
| Two societies pass tenant-isolation testing | Yes: `packages/db/test/tenant-isolation.test.ts` and the API isolation tests |
| Authentication and role permissions tested | Yes (`auth.e2e`, per-module role tests) |
| Complaint, parking, confidential and service workflows work end to end | Yes, locally (`e2e-stack`); repeat in sections 4 to 7 above |
| Notifications functioning | In-app alerts yes; **phone alerts on a real device not yet seen** |
| Audit logs available | Yes (office Activity page, audit table) |
| Database backups verified | **No:** restore a backup into a scratch project before the pilot |
| Privacy policy and terms published | **No:** need legal input; the sign-in page already mentions them |
| Admin and resident onboarding instructions | In-app Help pages, install page; a one-page printed guide for the society notice board is still to do |
| No unresolved critical or high security defects | None open (see `docs/security-review.md`) |
