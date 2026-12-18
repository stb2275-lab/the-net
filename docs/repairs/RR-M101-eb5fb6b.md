# RR-M101 Event results for hosts on the phone

## Finding

Website RR-156 (S25-0305) counts visits to a published event page (POST /v1/pages/views kind event, one per visitor per Central day, the host's own people and bots left out) and shows the host Event results from GET /v1/events/:id/analytics. The phone sent no event page visit and had no results on the host screen.

## Status

READY FOR VERIFICATION

## Commits

eb5fb6b, one commit on top of e1f12ea, the merge of website f5e47f8 (RR-152 to RR-156) into de7c698.

## Baseline commit

e1f12ea. At this commit the phone's host screen has no Event results and the event page sends no visit, so end-to-end test 110 fails at the visit count. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/api/src/routes/v1/events.ts (GET /:id/analytics), apps/api/src/routes/v1/pages.ts (kind event) and EventResults in apps/web/app/portal/events/page.tsx.

1. Opening a published or completed event page on the phone sends one POST /v1/pages/views with kind event and the event id. The API decides what counts.
2. The host screen for an event shows Event results with the same figures as the website: page visits, seats registered, checked in and attendance.
3. A line under the figures gives visits in the last 7 days, the share of visits that registered, the waitlist, waiting for payment, canceled, agreed to follow-up, through partner websites and guests, in the website's order.
4. A percentage with nothing to divide by shows Not yet, as on the website.
5. The definitions match the API's definitions word for word in English, and the wording is in English and Spanish.

## Root cause

Website RR-156 landed after the phone's last merge.

## Changed files

1. apps/mobile/src/components/eventresults.tsx (new)
2. apps/mobile/app/business/host/[id].tsx
3. apps/mobile/app/events/[id].tsx
4. apps/mobile/src/lib/strings.ts
5. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 11e139c1.

## Acceptance tests

1. End-to-end test 110: Beta creates and publishes a public event, and the administrator approves it.
2. Beta opens the event page on the phone; the visit request is sent and the API still reports 0 visits.
3. Gamma opens the same page twice on the phone and registers; the API reports 1 visit, 1 in the last 7 days, 1 seat registered and 100% of visits registered.
4. Beta's host screen shows each figure, the detail line and the definitions exactly as built from the API's answer.
5. Gamma gets 403 for the results, and the test cancels the event afterwards.
6. The axe test already covers the host screen.

## Commands and results

Builder results:

1. Unit tests: 8 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 111 of 111 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
