# RR-M120 Find business relationships on the phone

## Finding

Website RR-176 added a third Networking tab, Find business relationships, with six kinds (potential customers, suppliers, subcontracting, joint marketing, professional services, business purchasing), each with one plain rule, matches with reasons, and a line telling the member what to fill in when the profile has nothing to match on. The phone Networking screen had only the dashboard and This week.

## Status

READY FOR VERIFICATION

## Commits

acaa92b, one commit with RR-M119 and RR-M120, on top of be3c8f8, the merge of website 98c0dc1 (RR-175 to RR-179) into 74d9fd3.

## Baseline commit

be3c8f8. At the base commit Networking has no nk-tab-find, so end-to-end test 126 fails there. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/api/src/routes/v1/networking.ts (GET /v1/networking/relationships) and apps/web/app/portal/networking/page.tsx at website e05aad3, and rr176-wording.md.

1. New tab Find business relationships with the website's intro and the six kinds as chips (?tab=find&type=).
2. Each kind shows its rule, the count line (1 business fits, n businesses fit, Showing the best 20), and one card per match with industry, city, the reasons, Ask for an introduction and View.
3. Reasons are said in the member's language from the API's English sentences by exact pattern; words the businesses wrote stay as written.
4. When the profile has nothing to match on, the website's fill-in line shows with Open My Profile. When nothing fits, the website's line shows.
5. The step list on the screen gains the website's new step.

## Root cause

Coordinator relay at 02:01 UTC on December 19, website RR-176 and rr176-wording.md.

## Changed files

1. apps/mobile/src/lib/academy.ts, src/components/academyteach.tsx, src/components/courseextra.tsx (new)
2. apps/mobile/app/business/classroom.tsx, app/business/course/[id].tsx, app/academy.tsx, app/business/networking.tsx
3. apps/mobile/src/lib/links.ts, src/lib/strings.ts
4. apps/mobile/test/unit/lib.test.mjs, test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 444f4508.

## Acceptance tests

1. End-to-end test 126 (new): for each of the six kinds the phone shows the API's rule, and the API's fill-in line, count and matches with every reason, or the nothing-fits line. With Beta's looking-for text cleared, Suppliers shows the fill-in line and Open My Profile opens My Profile; restoring the text clears it.
2. Test 118 (purpose lines) checks the new Networking step. The full run at this commit is 127 of 127.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 127 of 127 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
