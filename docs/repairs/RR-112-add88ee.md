# Repair report RR-112: Campaign types on CRM campaigns

Date: 18 December 2026

## Finding

S25-0364 to S25-0372 campaign types (Product launch, Grand opening, Business introduction, Educational video, Event promotion, Business anniversary, Community initiative, Special offer, New service announcement), matching member app repair R-118

## Status

READY FOR VERIFICATION

## Commits

add88ee

## Baseline commit

421cdcb

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Match request from the member app thread, 18 December 2026 02:55 UTC, so the two builds stay in step.

## Expected behavior and source

Migration 0097 adds crm_campaigns.campaign_type, null or one of the nine types in the agreed order. POST /v1/crm/:biz/campaigns takes an optional campaignType; an empty value means no type and anything outside the list gets 400. PATCH /v1/crm/:biz/campaigns/:id {campaignType} sets it or clears it (empty, or none from the website form), owners and managers only. GET /v1/crm/:biz/campaigns returns campaignType and filters with ?type= one of the nine or none. The CRM Social tab has Campaign type on the new campaign form (No type first, then the nine in order), a tag with the type on each campaign, a type filter with All types, each type and No type, the message "No campaigns of this type." when none match, and a type change on each row.

## Root cause

CRM campaigns had a channel but no campaign type; the member app added types under R-118.

## Changed files

packages/db/migrations/0097_campaign_type.up.sql and .down.sql; apps/api/src/routes/v1/crm.ts; apps/web/app/portal/crm/tabs.tsx; apps/web/app/portal/crm/page.tsx; apps/api/test/crm-campaign-type.test.ts; apps/web/test/crm-campaign-type.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (7 files, 156 insertions, 11 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/crm-campaign-type.test.ts (3 tests): the list is exactly the nine types in order; campaigns made with product_launch, grand_opening, an empty type and no type are saved as those types and null, flash_sale gets 400 on create and on the filter, ?type=product_launch returns only that campaign, ?type=none returns the two without a type, ?type=special_offer returns none; the owner sets business_anniversary, another business gets 403 on this business and 404 on its own path, an unknown type gets 400, an empty value and none both clear it. apps/web/test/crm-campaign-type.test.mjs: the new campaign form lists No type and the nine types in order; a campaign made as Grand opening shows the tag, appears under the Grand opening filter (marked current), not under Educational video (which shows "No campaigns of this type." when nothing else is there); changing it to Business anniversary moves it to that filter with the tag, and No type moves it to the No type filter without a tag.

## Escalation

None. Migration 0097 adds one nullable column; no record changed or removed. Nothing published or deployed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Optional field on the business's own campaigns.

## Rollback

Migration 0097 down, then git revert add88ee.

## Remaining items

None for these lines.

## Verification packet

Commits: add88ee. Baseline: 421cdcb. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 421cdcb add88ee apps/api/test/crm-campaign-type.test.ts
scripts/repairs/webbase.sh 421cdcb add88ee OUT apps/web/test/crm-campaign-type.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× the list is the nine agreed types in the agreed order 4ms
     × a type is saved, empty means none, an unknown type is refused, and the list filters by type 46ms
     × owners change or clear the type; other businesses cannot, and unknown types are refused 10ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected undefined to deeply equal [ 'product_launch', …(8) ]
AssertionError: expected 201 to be 400 // Object.is equality
AssertionError: expected { …(3) } to deeply equal { ok: true, …(1) }
 Test Files  1 failed (1)
      Tests  3 failed (3)

apps/web at 421cdcb, tests from add88ee, API at head
not ok 1 - a social campaign is typed, filtered by type, retyped and cleared
  expected:
  actual:
# pass 0
# fail 1
```

Head: API at 6058487: 108 test files, 485 of 486 in the full run; the one failure is grants-complete.test.ts "fails closed when a scanner is required and missing", a known full-run race, 15 of 15 when run alone. Web at 6058487: 97 of 97 in the full run (at fa20646 also 95 of 95). Type check (npx tsc --noEmit -p . in apps/api and apps/web) clean.
