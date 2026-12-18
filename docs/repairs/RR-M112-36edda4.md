# RR-M112 Business tab grouped like the website member menu

## Finding

Website RR-167 grouped the member menu under eight headings, gave each entry a one-line description, renamed Network to Business Exchange and Members to Members and Map, and gave each Business Exchange tab a one-line purpose. The phone's Business tab was one long list without headings or descriptions.

## Status

READY FOR VERIFICATION

## Commits

36edda4, one commit on top of 29d0a8b, the merge of website b7fd7ee (RR-167 and RR-168) into f3e241c.

## Baseline commit

29d0a8b. At the base commit the Business tab has no menu groups, so end-to-end test 119 fails at menu-group-start. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/web/components/portal/SideNav.tsx and apps/web/app/portal/network/page.tsx at website b7fd7ee.

1. The Business tab lists its entries under the website's eight headings in the same order: Start here, My page, Members, Events and learning, Run my business, Funding and contracts, Association, My account.
2. Each entry shows the website's one-line description under its name. Entries only the phone has sit in the nearest group.
3. Network is now Business Exchange and Members is now Members and Map, in English and Spanish.
4. Each Business Exchange tab shows its one-line purpose in the website's words.
5. Every existing entry keeps its test id and route, and entries that need a business still need one.

## Root cause

Website RR-167 relay.

## Changed files

1. apps/mobile/app/(tabs)/business.tsx
2. apps/mobile/app/business/network.tsx
3. apps/mobile/src/lib/strings.ts
4. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 444f4508.

## Acceptance tests

1. End-to-end test 119 reads the eight group headings in order and compares nine entries with the website's name and description. It checks that Share Kit sits under Members and Government bids under Funding and contracts.
2. The same test opens Business Exchange and reads the purpose line of all seven tabs.
3. The full run at this commit is 120 of 120.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 120 of 120 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
