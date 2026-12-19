# RR-M146 Spotlight owner status, business verification renewal window and checked-only credential dates on the phone

## Finding

Click test pass 3 found P3-M01: the owner's Spotlight read Waiting for THE NET to approve while it was waiting for the owner. Website RR-221 (5c2c448, rr221-wording.md) rewords it to Waiting for your approval and Approved by you, waiting for THE NET to schedule it, shows Check good through only on checked credentials, and lets a verified business ask again only in the last 30 days of its check (GET business-verification returns business.canAsk and business.renewFrom; POST answers 409 already_verified). The phone matched none of these. Give consent to publish already showed only for recorded interviews on the phone.

## Status

READY FOR VERIFICATION

## Commits

7f4bacd, one commit on top of 839d781, the merge of website 5c2c448 (RR-221) into 550f0a1.

## Baseline commit

839d781. At the base commit the Spotlight panel reads the old status and the Wording approved tag, and a verified business still sees the request form, so the extended end-to-end tests fail. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: website RR-221, rr221-wording.md and click test P3-M01.

1. The owner's Spotlight reads Waiting for your approval while it waits for the owner, and Approved by you, waiting for THE NET to schedule it once the owner approves and before THE NET schedules it.
2. Check good through <date> shows only on a credential THE NET checked.
3. When the business is verified and not yet in the last 30 days of its check, the owner sees You can ask to renew the check from <date>, 30 days before it ends. and no request form.

## Root cause

Website RR-221 and click test thread pass 3 (P3-M01); Steven 19 December 2026 03:42 UTC that every section makes sense; his standing approval to keep building.

## Changed files

1. apps/mobile/app/business/interviews.tsx (owner status line)
2. apps/mobile/src/components/govmore.tsx (renewal window, checked-only Check good through)
3. apps/mobile/src/lib/strings.ts (spwSt_pending_approval, spwApprovedWait, vcRenewLater), test/e2e/app.e2e.mjs (verification center and Spotlight wording tests extended)

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 053257c6.

## Acceptance tests

1. The Spotlight wording test reads Approved by you, waiting for THE NET to schedule it after the owner approves, and Waiting for your approval after the office sends it for approval.
2. The verification center test asks again after withdrawing, THE NET verifies the business, the API reads verified with canAsk false, and the phone shows the renewal line with the API's renewFrom date and no request form. A new request answers already_verified.
3. 10 of 10 unit tests pass. The full run at this commit is 149 of 150 pass. Test 149 (local rooms) failed on the test side: it counted the room list right after Show, before the city list had loaded. Test fix c4bce09 waits for the filtered list; it then passes with the sign-in test, 3 of 3 with the RR-M147 test.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 unit tests pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 149 of 150 pass. Test 149 (local rooms) failed on the test side: it counted the room list right after Show, before the city list had loaded. Test fix c4bce09 waits for the filtered list; it then passes with the sign-in test, 3 of 3 with the RR-M147 test pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
