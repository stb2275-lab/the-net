# Repair report RR-M25: privacy requests in the mobile app

Date: 17 December 2026

## Finding

Website RR-63 (9d8e1d8, reports at 161ab5e) added privacy requests under /v1/privacy. A member can file a request for a copy of their account data, a correction, or that their information is not sold or shared. The member confirms each request with their password and downloads the copy for 72 hours once member support completes it. Owners and managers can also keep their business out of matchmaking suggestions. The mobile app had none of this, and privacy notices (/portal/settings?tab=account#privacy) opened nothing.

While building this, a second fault was found. The app treated every 401 from the API as an ended session. A wrong password typed to confirm a request (401 password_invalid) would therefore have signed the member out.

## Status

READY FOR VERIFICATION

## Commits

f6fe99a, on top of 7b006fc (merge of website 161ab5e: RR-63 9d8e1d8, RR-64 f7a328c).

## Baseline commit

7b006fc. At the baseline Settings has no Privacy requests entry and /business/privacy renders the not found screen, so end-to-end test 41 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only. The new package expo-file-system (~58.0.18, Expo's own module for this SDK) writes the copy for the share sheet on phones.

## Expected behavior and source

The source is apps/web/app/portal/settings/page.tsx (PrivacyRequests) and apps/api/src/routes/v1/privacy.ts.

Settings has a Privacy requests entry that opens the screen. The screen does the following:
- Shows the website's explanation of requests.
- Lists each request with its kind, status, date filed, due date, whether it is confirmed and when it closed, plus member support's resolution.
- Shows Download my account data while the copy is available, with the time it expires.
- Shows a password field and Confirm request until the request is confirmed.
- Has a form to file a request. The kinds are copy, correction (name or headline as it should read) and do not sell or share, with an optional note.
- For each of the member's businesses, shows whether it is suggested to other members, with Stop suggesting my business and Suggest my business again for owners and managers.

Download behaves as follows:
- It fetches the JSON copy (GET /v1/privacy/requests/:id/export).
- On a phone it saves the copy to the app's cache and opens the share sheet.
- On the web preview it downloads the copy as thenet-account-data-<id8>.json.

A wrong password shows "That password is not right. Try again." and keeps the member signed in.

Notices linking to /portal/settings?tab=account#privacy open this screen.

The screen is in English and Spanish.

## Root cause

The privacy request API did not exist before website RR-63. The sign-out fault comes from src/lib/api.ts, which called the session-ended handler on any 401 sent with a bearer token.

## Changed files

apps/mobile/app/business/privacy.tsx (new), apps/mobile/src/lib/saveJson.ts (new), apps/mobile/src/lib/saveJson.web.ts (new), apps/mobile/app/business/settings.tsx, apps/mobile/app/_layout.tsx, apps/mobile/src/lib/api.ts, apps/mobile/src/lib/errors.ts, apps/mobile/src/lib/links.ts, apps/mobile/src/lib/strings.ts, apps/mobile/package.json, pnpm-lock.yaml, apps/mobile/test/unit/lib.test.mjs, apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the thirteen above. Change limit: 13 files, 200 insertions, 5 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit tests:
- parseLink('https://thenetdfw.com/portal/settings?tab=account#privacy') gives the privacy target.
- routeFor gives /business/privacy.
- The same link without #privacy stays unknown.

End-to-end test 41:
1. The member starts with no requests and opens Privacy requests from Settings.
2. The member files a copy request, and the API has it unconfirmed.
3. A wrong password shows the readable message. The request stays unconfirmed, /v1/auth/me still answers 200, and the browser session token is unchanged.
4. The right password confirms it, and the API and screen show it confirmed.
5. The administrator moves the request to in progress, then completes it.
6. The phone shows the resolution. Download gives thenet-account-data-<id8>.json, whose JSON equals the API's export and contains the member's email.
7. A correction with a headline is filed, with status received. A second correction is refused with the API's message "You already have an open request of this kind." The API still has one correction.
8. Matchmaking suggestions for Beta read Suggested. Stop suggesting sets the API to false and the screen to Not suggested. Suggest again sets the API back to true.

The accessibility test covers /business/privacy, and the route test includes it.

## Commands and results

Builder results:
- Unit tests: 8 pass.
- Typecheck: clean.
- Web export: builds.
- End-to-end: 42 of 42 on a fresh thenet_dev, with the API at website 161ab5e and RATE_LIMIT_MAX=3000, run with node --test --test-timeout=600000 test/e2e/app.e2e.mjs.

## Limits

The phone has no account deletion request kind here. Deletion keeps its own flow in Settings (RR-M02), as on the website.

## Escalation

None.
