# Repair report RR-99: Community government bids and grants with source check times

Date: 17 December 2026

## Finding

PROMPT 15: S25-0517 "Each industry community must have: Government bidding opportunities"; S25-0518 "Each industry community must have: Grant opportunities"; S25-0526 "Integrate existing bidding portals and AI grant-writing agents."; S25-0528 "Require official source links and verification timestamps for government opportunities." (Not built; S25-0528 official links built, verification timestamps not built)

## Status

READY FOR VERIFICATION

## Commits

2afab4c

## Baseline commit

36466da

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

Migration 0087 adds community opportunities: a government bid or a grant posted to an industry community by its moderator or an administrator, with title, agency or funder, government level for bids, number, due date, estimated value, summary, an official https source (required) and the time the source was checked and by whom (set when posted). The community page shows open bids and grants with the official source link and "Source checked <date and time> by <name>". Moderators record a fresh check ("I checked the source today") and mark an opportunity closed; closed ones leave the member view and cannot be tracked. Community members track a bid in their bidding portal (a watching bid with the source, the check time, the bid checklist and a note naming the community, once per business) or save a grant to their grant leads (where the grant agent acquires it, once per business), keeping the source and check time. In the bidding portal, a bid with an official source records the check time when added, shows it, and records a fresh check; a bid with no source gets 400 source_required. Grant leads show the source check time when they have one.

## Root cause

Community pages had no government bids or grants, and the bidding portal and grant leads kept official links but no time the source was checked.

## Changed files

packages/db/migrations/0087_community_government_opportunities.up.sql and .down.sql; apps/api/src/routes/v1/communities.ts; apps/api/src/routes/v1/ecosystem.ts; apps/api/src/routes/v1/grants-complete.ts; apps/web/app/portal/communities/[slug]/page.tsx; apps/web/app/portal/bids/page.tsx; apps/web/components/portal/GrantComplete.tsx; apps/api/test/community-government.test.ts; apps/web/test/community-government.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (10 files, 316 insertions, 13 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/community-government.test.ts (4 tests): a member gets 403 posting, an http source and a missing source get 400, a moderator posts a City of Dallas bid and a Texas Workforce Commission grant and the page shows them with source and check time, both audited; a non-member gets 403 community_members_only tracking, tracking for another business gets 403, the bid lands in the bidding portal once (a second track returns the same bid) with agency, level, number, source, value, the community note and the same check time, and the grant lands in grant leads once with close date 2027-04-30 and its check time; members get 403 recording a check, a moderator records one, a closed grant returns opportunity_closed and leaves the member view but stays in the moderator view; a bid added with a source records its check time, one without gets 400 source_required on a check, and a later check moves the time to now. apps/web/test/community-government.test.mjs: the administrator posts a City of Garland bid through the form; the page shows "City of Garland · IFB-<n> · due March 15, 2027 2:00 PM" and the source check; a member sees the official source link and no check button, tracks the bid, sees it in the bidding portal with the source check and the community note, and records a fresh check.

## Escalation

None. Migration 0087 adds a table and nullable columns; no record changed or removed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Existing bids keep working; the check time is blank on bids added before this change until a member records a check.

## Rollback

Migration 0087 down, then git revert 2afab4c.

## Remaining items

S25-0529 (professional and compliance controls for regulated industry activities) needs a written compliance register and is not built here.

## Verification packet

Commits: 2afab4c. Baseline: 36466da. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 36466da 2afab4c apps/api/test/community-government.test.ts
scripts/repairs/webbase.sh 36466da 2afab4c OUT apps/web/test/community-government.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× moderators post bids and grants with an official https source and the check time; members cannot 6ms
     × members track a bid in their bidding portal and save a grant to their grant leads, with the source and check time 3ms
     × moderators record a fresh source check and close an opportunity; closed ones cannot be tracked and leave the member view 3ms
     × the bidding portal records the source check time and a later check; a bid with no source cannot record one 15ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected 'Not Found' to be 'community_members_only' // Object.is equality
AssertionError: expected NaN to be greater than or equal to 1797550734919
 Test Files  1 failed (1)
      Tests  4 failed (4)

apps/web at 36466da, tests from 2afab4c, API at head
not ok 1 - a moderator posts a government bid with its official source; a member tracks it in the bidding portal and records a fresh source check
# pass 0
# fail 1
```

Head: API at 2afab4c: 96 test files, 453 tests passed in the second full run (449 of 449 at 37aa8e4, plus the 4 RR-99 tests); the first full run had 1 failure that did not repeat. Web at 2afab4c: 85 of 88 in the full run; the three failures (spotlight-schedule, team-roles and texas-businesses, untouched) were 429 rate_limited on registration late in the run and pass 3 of 3 alone after an API restart. Type check (npx tsc --noEmit -p . in apps/api and apps/web) clean.
