# Repair report RR-173: Podcast clip and event photo cards on the member page

Date: 18 December 2026

## Finding

LP-0024 (Spotlight Network Website Layout Plan 5): member page cards, a podcast clip with show name and length, and event photos with event date

## Status

READY FOR VERIFICATION

## Commits

6ff7ffa

## Baseline commit

eb8f2ab

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Coordinator 00:27 UTC Dec 19: move to the next unfinished register item.

## Expected behavior and source

On My Profile, under Podcast clips and event photos, the owner or a manager adds a podcast clip card (episode title, show name, clip link, minutes and seconds) or an event photos card (event name, photo link, event date, not in the future), up to six of each, and removes any card. The member page shows Podcast clips with each episode, show name and length (m:ss) and a Listen button, and Event photos with each photo, event name and full date. Links only, https; nothing is uploaded. Anyone reads the cards where the business page is listed; only the business writes them (row rules in 0136).

## Root cause

Register line LP-0024 was not built: the member page had no podcast clip or event photo cards.

## Changed files

packages/db/migrations/0136_page_cards.up.sql and .down.sql; apps/api/src/routes/v1/businesses.ts (GET, POST /v1/businesses/:id/page-cards, DELETE /:id/page-cards/:cardId); apps/web/components/PageCards.tsx (new); apps/web/app/portal/profile/page.tsx; apps/web/app/m/[slug]/page.tsx; apps/web/lib/okmsg.ts (cardAdded); apps/api/test/page-cards.test.ts; apps/web/test/page-cards.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (9 files; migration 0136). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/page-cards.test.ts: another business 403, http link 400, zero length and future event date refused, show name required for a podcast, both kinds saved with the right fields, guests read them, seventh card refused, only the business removes, and the row rule refuses a forged insert. apps/web/test/page-cards.test.mjs: add both cards on My Profile, the member page shows 3:05 and April 18, 2026 with the links, Remove takes them off.

## Escalation

Dev only. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. New table, routes and cards; nothing existing changes.

## Rollback

git revert 6ff7ffa, then migrate down 0136.

## Remaining items

C21-0306 onboarding, renewal, inactive-member and retention campaigns (check what already exists first).

## Verification packet

Commits: 6ff7ffa. Baseline: eb8f2ab. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh eb8f2ab 6ff7ffa apps/api/test/page-cards.test.ts; /tmp/webbase-full.sh eb8f2ab 6ff7ffa out/rr173-web.txt apps/web/test/page-cards.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× the business adds podcast and event photo cards, anyone reads them, and only the business removes them 10ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed (1)
--- web ---
apps/web at eb8f2ab, tests from 6ff7ffa, API at head
not ok 1 - podcast clip and event photo cards on the member page
  ---
  location: '/tmp/basetree/apps/web/test/page-cards.test.mjs:12:1'
  failureType: 'testCodeFailure'
  error: |-
    locator.fill: Timeout 30000ms exceeded.
    Call log:
    [2m  - waiting for locator('form').filter({ has: getByRole('heading', { name: 'Add a podcast clip' }) }).getByLabel('Episode title')[22m
    
  code: 'ERR_TEST_FAILURE'
  name: 'TimeoutError'
  stack: |-
    TestContext.<anonymous> (/tmp/basetree/apps/web/test/page-cards.test.mjs:21:43)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 31113.686551
```

Head: At 92204dc: API 610 of 611 (complimentary-membership did not find its member in the roster late in the run and passes alone) and website 139 of 145 (crm-marketing, sponsorship-join, spotlight-schedule, team-roles, texas-businesses and weekly-promotion were rate limits late in the run and pass alone after an API restart).
