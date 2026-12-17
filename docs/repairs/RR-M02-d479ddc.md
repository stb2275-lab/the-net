# Repair report RR-M02: account deletion request in the mobile app

Date: 17 December 2026

## Finding

S25-0554 (Implement account deletion and privacy request workflows), mobile side. Open item named in RR-M01.

## Status

READY FOR VERIFICATION

## Commits

d479ddc (on top of merge 016d768, which brings in website-thenetdfw 4fe57fd with the route from RR-42, b0df5d2, migration 0050)

## Baseline commit

016d768. At the baseline the Settings screen calls the route without the confirm field and shows a "being added" notice; the acceptance test below fails there because the sole-owner warning, confirmation step and cancel control do not exist.

## Authorization

25-prompt specification Prompt 16 (S25-0554). Steven, 17 December 2026 05:43:18 UTC: "Do it". Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC and 17 December 2026 02:43:51 UTC. Development database only.

## Expected behavior and source

Settings, Privacy reads GET /v1/auth/me/deletion-request. With no open request it explains what completion removes and what stays with the business, warns and names any business where the member is the only owner, and asks for confirmation with an optional reason before POST /v1/auth/me/deletion-request with confirm true. After the request the member's other sessions are ended by the API, the screen shows the request date and a Cancel deletion request button that calls POST /v1/auth/me/deletion-request/cancel. Wording in English and Spanish.

## Root cause

The API route did not exist when RR-M01 was built, so the screen could only point to the website Contact page.

## Changed files

apps/mobile/app/business/settings.tsx, apps/mobile/src/lib/strings.ts, apps/mobile/test/e2e/app.e2e.mjs, apps/mobile/README.md

## Allowed files and change limit

Allowed files: the four above. Change limit: 4 files, 57 insertions, 20 deletions.

## Fixture version

e0c617a3 (sha256 of apps/mobile/test/e2e/fixture.mjs, unchanged)

## Acceptance tests

apps/mobile/test/e2e/app.e2e.mjs test 13: the sole-owner warning names the member's business; Delete my account opens the confirmation; sending the request shows the open request; the API returns status requested with client mobile; the member's other session (the registration token) now gets 401; cancel returns the screen to Delete my account and the API returns status cancelled. Unit test 6 (both languages carry the same keys, every phrase translated) covers the new wording.

## Commands and results

Builder results: `pnpm test` in apps/mobile 6 pass; `pnpm typecheck` clean; end-to-end 14 of 14 pass on a fresh thenet_dev migrated through 0050 with the API at 016d768.

## Escalation

None. Uses the routes the website thread added.

## Risk

Low. Mobile screen only.

## Rollback

git revert d479ddc.
