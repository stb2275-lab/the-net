# Repair report RR-155: Business manager check never null

Date: 18 December 2026

## Finding

Verifier finding W-06: app.biz_manage returned null for a caller with no role, so definer guards in app.sponsor_month_report and app.save_card_exchange did not refuse

## Status

READY FOR VERIFICATION

## Commits

d26fdcd

## Baseline commit

70f3ca4

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Verifier finding W-06, 18 December 2026 16:50 UTC: use coalesce or is not true, make biz_manage return false instead of null, and add a test that calls the function as a non-member.

## Expected behavior and source

app.biz_manage(b) returns true for an active owner or manager of the business and false for anyone else, never null. So app.sponsor_month_report raises not allowed for a member of another business (without ads.manage), and app.save_card_exchange raises not allowed for a member of neither business. Row rules and API checks that use biz_manage already treated null as no, so they behave the same.

## Root cause

biz_manage was app.biz_role(b) in (owner, manager); biz_role returns null when the caller has no role, so the result was null, and if not (null or false) is null, which skips the raise in plpgsql. Fixing the shared function fixes both guards and any later one.

## Changed files

packages/db/migrations/0127_biz_manage_not_null.up.sql and .down.sql; apps/api/test/biz-manage-guard.test.ts.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (3 files, 43 insertions, 0 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/biz-manage-guard.test.ts (3), as the runtime role: biz_manage is true for the owner and false for another member; another member calling app.sponsor_month_report for the business gets not allowed while the owner gets the report; a member of neither business calling app.save_card_exchange on an approved exchange gets not allowed and the exchange stays unsaved.

## Escalation

Development database change (migration 0127: one function redefined). Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. The function now gives false where it gave null; every caller already read null as no.

## Rollback

git revert d26fdcd, then migrate down 0127.

## Remaining items

None.

## Verification packet

Commits: d26fdcd. Baseline: 70f3ca4. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 70f3ca4 d26fdcd apps/api/test/biz-manage-guard.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× app.biz_manage is true for the owner and false, not null, for anyone else 10ms
     × a member of another business cannot read the sponsor monthly report; the owner can 16ms
     × a member of neither business cannot save an approved card exchange 12ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected null to be false // Object.is equality
AssertionError: promise resolved "Result{ command: 'SELECT', …(9) }" instead of rejecting
AssertionError: expected [Function] to throw error matching /not allowed/ but got 'null value in column "created_by" of …'
 Test Files  1 failed (1)
      Tests  3 failed (3)
```

Head: At d26fdcd: API 583 of 583 in the full run. No website file changed since 8fa440e, where the web run passed 128 of 128. Each new API test fails at its base. Type checks clean.
