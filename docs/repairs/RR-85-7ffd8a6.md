# Repair report RR-85: Bids and grant projects tracked as CRM deals

Date: 17 December 2026

## Finding

S25-0413 "Integrate leads from: Grant opportunities" and S25-0414 "Integrate leads from: Government bidding opportunities" (Not built: grant and bid opportunities not linked to CRM leads)

## Status

READY FOR VERIFICATION

## Commits

7ffd8a6

## Baseline commit

e3627b0

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

Every government bid a business tracks and every grant project it starts becomes a deal in its CRM and follows the bid or project from then on (0078: crm_opportunities.gov_bid_id and grant_project_id, unique; app.crm_track_deal creates the Bids or Grants pipeline when missing; triggers gov_bid_deal and grant_project_deal). Bids: watching to Found, preparing to Preparing, submitted to Submitted, awarded to Awarded (won), not awarded, no bid or canceled to Not awarded (lost, with the reason Not awarded, Decided not to bid or Solicitation canceled); deal name is the title with the agency; value is the award amount, else the estimate; expected close is the due date in Central time. Grants: researching to Found, preparing to Writing, submitted to Submitted, awarded to Awarded (won), declined or withdrawn to Declined (lost, Declined by the funder or Withdrawn); name is the project with the funder. Existing bids and projects are backfilled. The CRM Deals tab marks these deals "Follows its bid; update it on Bids" (grant deals say "Follows its grant project; update it on Grants") and gives no stage form, so the CRM never disagrees with the bid or project. The deal record carries govBidId and grantProjectId.

## Root cause

Bids and grant projects lived in their own tables with no link to the CRM, so neither appeared as a lead or deal.

## Changed files

packages/db/migrations/0078_bid_grant_crm_leads.up.sql and .down.sql; apps/api/src/routes/v1/crm.ts (deal view adds govBidId, grantProjectId); apps/web/app/portal/crm/deals.tsx; apps/api/test/bid-grant-crm.test.ts; apps/web/test/bid-grant-crm.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (6 files, 172 insertions, 2 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/bid-grant-crm.test.ts: a new bid (City of Dallas, estimate $50,000, due 1 March 2027) is one deal "Janitorial services (City of Dallas)" in the Bids pipeline at Found, open, $50,000, source bid, expected close 2027-03-01; set to submitted it is at Submitted (30 percent); set to awarded with $47,500 it is Awarded, won, $47,500, with a won date; the 0078 backfill statement run again keeps one deal; a second bid set to no bid is Not awarded, lost, Decided not to bid. A grant project (Texas Workforce Commission, $250,000) is a Grants deal named with the funder at Found, open, source grant; moved to preparing it is at Writing; set to declined it is Declined, lost, Declined by the funder; its pipeline kind is grants. apps/web/test/bid-grant-crm.test.mjs: a bid added and submitted through the API shows on the website CRM Deals tab in the Submitted column of the Bids pipeline with $12,000, the note "Follows its bid; update it on Bids", no stage select, and a Bids link that opens /portal/bids.

## Escalation

Data: new columns and backfill of deals for existing bids and grant projects in the development database; no record is removed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low to medium. Triggers write to the CRM on every bid or grant project change; the deal is only ever the one linked row.

## Rollback

git revert 7ffd8a6 and run the 0078 down migration (drops the links and triggers; deals made stay as plain deals).

## Remaining items

Grant opportunities that are only saved (not started as a project) and bids still on the public feed are not deals until the business tracks them.

## Verification packet

Commits: 7ffd8a6. Baseline: e3627b0. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh e3627b0 7ffd8a6 apps/api/test/bid-grant-crm.test.ts
scripts/repairs/webbase.sh e3627b0 7ffd8a6 OUT apps/web/test/bid-grant-crm.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× a bid is a Bids deal that follows the bid to awarded 19ms
     × a grant project is a Grants deal that follows the project 20ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
TypeError: Cannot read properties of undefined (reading 'id')
AssertionError: expected undefined to match object { …(5) }
 Test Files  1 failed (1)
      Tests  2 failed (2)

apps/web at e3627b0, tests from 7ffd8a6, API at head
not ok 1 - a bid is tracked as a deal in the CRM Bids pipeline
# pass 0
# fail 1
```

Head: API at 7ffd8a6: 82 test files, 419 tests passed. Web at 7ffd8a6: 75 tests passed, 0 failed. Type check (npx tsc --noEmit -p . in apps/api) clean.
