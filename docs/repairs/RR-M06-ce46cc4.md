# Repair report RR-M06: grant funding sources in the mobile app

Date: 17 December 2026

## Finding

Mobile side of the grant agent completion pushed by the website thread at 54d9af4 (directory, funding feeds, saved opportunities, analytics). Build rule 6: every feature is built in both the member app and the website.

## Status

READY FOR VERIFICATION

## Commits

ce46cc4, on top of merge 272cd79, which brings in website-thenetdfw 54d9af4 (migration 0054).

## Baseline commit

272cd79. At the baseline the Grant agent screen has no Funding sources entry and /business/grant-leads renders the not found screen, so end-to-end test 18 and the route test fail there. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026 05:43:18 UTC: "Do it" (mobile app build). Steven, 17 December 2026 06:48:30 UTC: "Just build it out." Standing approval S-09. Development database only.

## Expected behavior and source

Funding sources screen, opened from the Grant agent screen. Grant numbers from GET /v1/grants/analytics: projects, saved opportunities, open tasks, deadlines in the next 30 days, total awarded and win rate, with the API's note. Saved opportunities from GET /v1/grants/leads, each with Start project (POST /v1/grants/leads/:id/acquire, then the project opens), Open project once started, the official link, and Remove (DELETE /v1/grants/leads/:id) before a project exists. Save an opportunity by hand with POST /v1/grants/leads (title, issuing organization, official https link, closing date). Funding feeds from GET /v1/grants/directory, searched with GET /v1/grants/feeds/:id/search and saved with POST /v1/grants/feeds/:id/save; when a feed cannot be reached the API's message is shown and no records are invented. The official research directories open their links. CSV import, operator feed management, award documents, forms, reviews, measures, risks, partners and reports stay on the website.

## Root cause

The routes were added to the API after RR-M04.

## Changed files

apps/mobile/app/business/grant-leads.tsx, apps/mobile/app/business/grants.tsx, apps/mobile/app/_layout.tsx, apps/mobile/src/lib/strings.ts, apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the five above. Change limit: 5 files, 145 insertions, 2 deletions.

## Fixture version

107d50fa (unchanged).

## Acceptance tests

apps/mobile/test/e2e/app.e2e.mjs test 18: the Grant numbers line matches the API counts; a manually saved opportunity is stored with origin manual, the issuer and the closing date; the saved count on screen follows the API; Start project opens the new project, the API links the opportunity to it and the project carries the opportunity title; the card then offers Open project; the research directory count equals the API; a feed search either lists records or shows the API's message naming the feed. Route test 22 includes /business/grant-leads.

## Commands and results

Builder results: unit 7 pass; typecheck clean; web export builds; end-to-end 22 of 22 on a fresh thenet_dev through migration 0054 with the API at ce46cc4. The California feed is not reachable from this container, so the feed search took the message branch.

## Escalation

None.

## Risk

Low. Mobile screens only.
