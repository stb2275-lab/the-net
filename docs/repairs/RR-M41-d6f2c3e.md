# Repair report RR-M41: CRM reports with customer retention, and deals that follow a bid or grant project, in the mobile app

Date: 17 December 2026

## Finding

Website RR-84 added a Reports tab to the CRM (/portal/crm?tab=reports) for owners, managers and finance. It covers:

1. lead conversion,
2. follow-up activity,
3. deal value estimates,
4. customer retention with lapsed customers and renewals, plus how each figure is worked out.

Website RR-85 made every government bid and grant project a CRM deal that follows its record. The website does not offer a stage change on those deals, and points to Bids or Grants instead.

The phone's CRM showed only a one-line pipeline summary and had no reports tab. Its Deals tab offered a stage change on bid and grant deals, which the next update of the bid or project would overwrite.

## Status

READY FOR VERIFICATION

## Commits

d6f2c3e, on top of ee4f2f4 (RR-M40 report).

## Baseline commit

ee4f2f4. At the baseline the CRM has no reports tab, so end-to-end test 57 fails at the reports screen. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only.

## Expected behavior and source

Sources:
1. apps/web/app/portal/crm/reports.tsx and apps/web/app/portal/crm/deals.tsx.
2. GET /v1/crm/:id/reports in apps/api/src/routes/v1/crm.ts.
3. Migration 0078 (app.crm_track_deal).

On the phone:

1. When GET /v1/crm/:id/reports answers, the CRM shows a Reports tab. Owners, managers and finance get an answer; other roles get 403 and see no tab.
2. The tab shows the website's figures:
   - Lead conversion: win rate, won, lost, and contacts by source.
   - Follow-up activity: open tasks by age, and median first response.
   - Deal value: open and weighted value by currency, with the note that these are estimates.
   - Customer retention: customers, repeat customers, bought again within a year (retained of earlier customers), and lapsed customers. Each lapsed customer opens its contact.
   - Renewals: renewed, not renewed, open and renewal rate.
   - How each figure is worked out. In English this is the API's definition text. In Spanish it is the same text translated.
3. A deal with govBidId or grantProjectId shows "Follows its bid; update it on Bids." or "Follows its grant project; update it on Grants." with a button to the phone's Bids screen or that grant project. It has no stage chips, close date or save.
4. /portal/crm?tab=reports opens the Reports tab.

English and Spanish.

## Root cause

New website features after RR-M40.

## Changed files

1. apps/mobile/src/components/crmreports.tsx (new)
2. apps/mobile/app/business/crm.tsx
3. apps/mobile/src/components/deals.tsx
4. apps/mobile/src/lib/links.ts
5. apps/mobile/src/lib/strings.ts
6. apps/mobile/test/unit/lib.test.mjs
7. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the seven above. Change limit: 7 files, 161 insertions, 8 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit test: parseLink gives the CRM with tab reports for /portal/crm?tab=reports, and routeFor gives /business/crm?tab=reports.

End-to-end test 57, as Beta:

1. Through the API, two customers are set up:
   - Rita has a won deal backdated 400 days with psql, and a won deal today.
   - Lars has one won deal backdated 420 days.
2. In the Renewals pipeline, one deal is renewed and one is not renewed.
3. Against the reports read before the setup, the API counts rise by:
   - customers +2,
   - repeat +1,
   - earlier customers +2,
   - retained +1,
   - lapsed +1,
   - renewed +1,
   - not renewed +1.

   Lars is in lapsed customers. These are hand-checkable deltas.
4. The phone's Reports tab shows the API's win rate, customers, repeat rate with count, retained of earlier customers, lapsed count, renewal rate, one row per lead source, and the definitions. Tapping Lars opens his contact.
5. Gamma gets 403 reading Beta's reports.
6. A bid created through /v1/ecosystem/bids makes a deal in the Bids pipeline with that govBidId. On the phone that deal shows the bid note, with no save and no stage chips, and its button opens /business/bids.

The accessibility test now also covers /business/crm?tab=reports.

Two waits were tightened in older tests:
1. Test 55 waits for the project edit form to close before it reads the API. One builder run read the API too early.
2. Test 9 waits for the member's name text, as the verifier suggested after one timing failure on 8a26d7d.

## Commands and results

Builder results:
1. Unit: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 58 of 58 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh. The test 9 wait change was made after this run and is covered by the next repair's full run.

## Limits

1. API figure definitions are English. The phone's Spanish versions are its own translations of the same text.
2. Referral tracking reports stay on the website.

## Escalation

None.
