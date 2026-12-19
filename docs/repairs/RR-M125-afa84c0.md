# RR-M125 CRM campaign rehearsals on the phone

## Finding

Steven said on December 19 that his V30 handoff carries his fullest instructions. Website RR-182 (32c9a10) ported V30's campaign rehearsals (our migration 0146) to the CRM Marketing tab: an owner or manager previews an email or text campaign against contacts who said yes, records it with every message held, and nothing is delivered. The phone Marketing tab did not have it.

## Status

READY FOR VERIFICATION

## Commits

afa84c0, one commit on top of 89f7dd8, the merge of website 32c9a10 (RR-182) into 9e5aefb.

## Baseline commit

89f7dd8. At the base commit the phone Marketing tab has no campaign rehearsals card, so end-to-end test 129 (new) fails there. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/web/app/portal/crm/rehearsals.tsx and /v1/crm/:businessId/marketing/rehearsals at website 32c9a10.

1. The Marketing tab shows Email and text campaigns, Rehearsal only, with the website's explanation.
2. The form takes the name, channel, message language, optional tracking campaign, who it goes to (all active contacts, a tag, or contacts picked from the 100 most recently updated with their permission shown), subject for email and the message.
3. Past rehearsals show status, the matched, can receive, held and 0 sent counts, the message and each reason contacts were left out, with Record and hold and Cancel preview on a preview.
4. Wording in English and Spanish. The card is hidden for people the API refuses (403).

## Root cause

Steven 02:18 UTC December 19 (build out to V30), coordinator relay; website RR-182.

## Changed files

1. apps/mobile/src/components/crmrehearsals.tsx (new), src/components/crmmarketing.tsx
2. apps/mobile/src/lib/strings.ts, test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 444f4508.

## Acceptance tests

1. End-to-end test 129 (new) sets the CRM sender settings, adds a contact with email permission and one without, previews an email to both (2 matched, 1 can receive it, No permission for this channel: 1), records it (Recorded and held, 1 held, 0 sent, compared with the API), then previews a tag nobody has and cancels it (API status cancelled).
2. Unit tests: 10 of 10 pass. The full run at this commit is 130 of 130.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 130 of 130 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
