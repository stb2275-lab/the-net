# Repair report RR-M49: Spotlight interview requests in the mobile app

Date: 17 December 2026

## Finding

On the website, a business asks to be interviewed for Spotlight of the Month at /portal/interviews (/v1/spotlight/interviews). The owner gives consent before anything recorded is published, and can cancel an open request. Interview notices link to /portal/interviews.

The phone had no screen for this, so a recorded interview could not be approved from the phone.

## Status

READY FOR VERIFICATION

## Commits

f1f6d5a, on top of 64cb495 (RR-M48 report wording).

## Baseline commit

64cb495. At the baseline there is no /business/interviews route, so end-to-end test 65 fails at its first phone step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only.

## Expected behavior and source

Sources: apps/web/app/portal/interviews/page.tsx and apps/api/src/routes/v1/spotlight.ts. The endpoints used are POST /interviews, GET /interviews?businessId=, POST /interviews/:id with consent or cancel, and GET /features?limit=12.

My Business has Interviews.

1. The screen shows the website's note that nothing is published until you give consent.
2. Your interview requests lists, for each request: the preferred month, the status (Requested, Scheduled, "Recorded, waiting for your consent", Approved, Declined or Canceled), Consent given, the scheduled time and place or Not scheduled yet, and the topics.
3. The owner sees two actions:
   - Give consent to publish, only once the interview is recorded. The website also shows this button for scheduled interviews, but the API refuses consent until the interview is recorded.
   - Cancel request, while the request is requested or scheduled.
4. An owner or manager can request an interview with a preferred month (YYYY-MM) and topics.
5. Published Spotlights lists the API's latest features, with a Watch link when the video is https.
6. Links: /portal/interviews opens this screen.

English and Spanish.

## Root cause

Website feature without a phone screen.

## Changed files

1. apps/mobile/app/business/interviews.tsx (new)
2. apps/mobile/app/(tabs)/business.tsx
3. apps/mobile/app/_layout.tsx
4. apps/mobile/src/lib/links.ts
5. apps/mobile/src/lib/strings.ts
6. apps/mobile/test/unit/lib.test.mjs
7. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the seven above. Change limit: 7 files, 166 insertions, 1 deletion.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit test: /portal/interviews parses to interviews, and routeFor gives /business/interviews.

End-to-end test 65, as Beta, the owner:

1. With no requests yet, Beta requests March 2027 with topics.
   - The card shows "2027-03 · Requested" and Not scheduled yet, with no consent button.
   - The API has 2027-03-01, requested, and no consent.
2. The administrator schedules the interview for THE NET studio and marks it recorded.
   - The phone shows "Recorded, waiting for your consent" and the place, with no cancel button.
   - Beta gives consent. The card shows "Approved · Consent given", and the API has approved with consent true.
3. Beta requests September 2027, then cancels it. The card shows "2027-09 · Canceled", and the API has canceled.
4. Published Spotlights shows as many cards as the API returns, and the first card has the API's first headline.

The accessibility test now also covers /business/interviews.

## Commands and results

Builder results:
1. Unit: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 66 of 66 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh.

The first run failed test 65. The API returns the preferred month as a full date (2027-03-01), so the phone now shows its first seven characters.

## Limits

POST /v1/spotlight/interviews allows 5 requests a day per IP. The fixture makes 2 and this test makes 2, so a rerun needs a restarted API, which fresh-e2e.sh does.

## Escalation

None.
