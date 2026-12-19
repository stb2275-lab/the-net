# RR-M116 CRM tabs grouped like the website

## Finding

Website RR-171 (audit N-09) grouped the CRM tabs. Three stay in view (Contacts and deals, Deal pipeline, Appointments) and the rest sit under More, under the headings Contacts and deals, Getting leads and Reports. More is closed on the first three tabs and open on any tab inside it. On the phone all eleven CRM tabs were in one row, under shorter names.

## Status

READY FOR VERIFICATION

## Commits

Head bdceb9a. Two commits, 1f97d53 (code) and bdceb9a (a test fix), on top of 3b02bde, the merge of website 71a882e (RR-171) into ff0d6bd.

## Baseline commit

3b02bde. At the base commit the CRM screen has no crm-tabs group, so end-to-end test 123 fails at crm-tabs. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/web/app/portal/crm/CrmTabs.tsx at website 71a882e and /mnt/project-files/the-net-platform/website/rr171-wording.md.

1. The CRM screen shows Contacts and deals, Deal pipeline and Appointments, then a More chip. The tabs use the website's names, and Referrals is now Referral tracking.
2. More opens the rest under the website's headings. Contacts and deals holds Support tickets and Tasks; Tasks is a phone tab that the website keeps inside Contacts and deals. Getting leads holds Lead forms, Social, Marketing (owners and managers only, as before) and Texas businesses. Reports holds Reports and Referral tracking.
3. More opens by itself on any tab inside it, including a tab opened from a link (?tab=), and closes when one of the first three tabs is chosen.
4. The Network office group stays on the website, because office work is done there.
5. The wording is in English and Spanish.

## Root cause

Website RR-171 relay from the coordinator.

## Changed files

1. apps/mobile/app/business/crm.tsx
2. apps/mobile/src/lib/strings.ts
3. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 444f4508.

## Acceptance tests

1. End-to-end test 123 reads the three tabs in view and checks that More is closed. It opens More, reads the three groups and their tabs in order, and opens Texas businesses from inside More. It checks that choosing Deal pipeline closes More and that a link to Referral tracking opens with More open.
2. The lead forms test now opens More before choosing Lead forms.
3. The first full run at 1f97d53 failed one test. The new testID crm-more had been swapped into the CRM paging test's Load more click, which uses the same testID. The More chip is now crm-more-tabs and the paging test is back to Load more (bdceb9a).
4. The full run at bdceb9a is 124 of 124.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 124 of 124 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
