# Repair report RR-M11: notification settings and member text consent in the mobile app

Date: 17 December 2026

## Finding

Members could not change which notifications reach them, or set quiet hours, from the phone. The website has both under Settings, on the Notifications tab, and they are served by GET and PUT /v1/notifications/preferences. Member text consent was added to the website and API at 863a11e (migration 0057, ported from the V8 Engineering Source) and had no mobile screen. The V8 mobile client carries both. Build rule 6 requires every feature in both clients.

## Status

READY FOR VERIFICATION

## Commits

c1ec8ac, on top of dca6bcf.

## Baseline commit

dca6bcf. At the baseline /business/notification-settings renders the not found screen and Settings has no entry for it, so end-to-end test 28 fails. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 12:50:49 UTC V8 source as the guide; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Texts stay in test mode: the API records consent only and sends nothing.

## Expected behavior and source

Settings opens Notification settings. Every notification event from the API is listed with its four channels: in app, push, email and text. Each channel offers Right away, Daily, Weekly or Off. In app offers only Right away or Off, which matches the API rule in_app_is_immediate_or_off. Quiet hours take a start and an end. Save sends only the changed channels, plus the quiet hours when they were edited, through PUT /v1/notifications/preferences.

"Texts from THE NET" shows the API's consent text and the masked verified number. Without a verified number it says that text sign-up opens once mobile number checks are turned on, and the switches and Save are locked. With a verified number the member picks Member updates or Events and saves through PUT /v1/admin-messages/text/preferences, or uses "Withdraw all text consent". The screen states test mode. English and Spanish.

## Root cause

These settings were not part of RR-M01, and member texts were added to the API at 863a11e.

## Changed files

apps/mobile/app/business/notification-settings.tsx (new), apps/mobile/app/business/settings.tsx, apps/mobile/app/_layout.tsx, apps/mobile/src/lib/strings.ts, apps/mobile/test/e2e/app.e2e.mjs, apps/mobile/test/e2e/fixture.mjs

## Allowed files and change limit

Allowed files: the six above. Change limit: 6 files, 150 insertions, 2 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (was 107d50fa). It adds setVerifiedPhone, which marks a test account's number as verified directly in the development database, because the API has no number check yet. The test number is +1 214 555 0147.

## Acceptance tests

apps/mobile/test/e2e/app.e2e.mjs test 28. Setting follower.new email to Off, push to Daily and quiet hours to 22:00 to 07:00 is returned by GET /v1/notifications/preferences. In app has no Daily choice. With no verified number the text controls are locked. After the number is verified the masked number ending 0147 is shown, saving Events gives updates false, events true and mode test_only from the API, and Withdraw returns both to false. The accessibility test includes the new screen.

## Commands and results

Builder results: unit 7 pass; typecheck clean; web export builds; end-to-end 29 of 29 on a fresh thenet_dev migrated through 0058 with the API at website 863a11e.

## Limits

Event names are shown from the API keys in readable form (for example "Follower new"). The website shows the raw keys. Real phone number verification and text delivery need a texting provider, which is Steven's to set up.

## Escalation

None.

## Risk

Low. Mobile screens only, using existing API routes.
