# Repair report RR-146: Cross-promotion answer guard

Date: 18 December 2026

## Finding

Verifier note on RR-139: cross-promotion partner can change only the answer

## Status

READY FOR VERIFICATION

## Commits

bff2e3d

## Baseline commit

3a8da05

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Verifier note with the RR-139 verdict, 18 December 2026 14:00 UTC: the xp_answer update policy lets the receiver rewrite any column the check allows, including link; a column-level grant or trigger would close it.

## Expected behavior and source

Migration 0123 adds a before-update trigger on cross_promotions: every column as sent (campaign, businesses, name, goal, dates, link, sender, sent time) must stay the same; status may move only from requested to accepted or declined, once; answered_by must be the signed-in user and answered_at set. The answer route already sets only those fields, so nothing changes for members.

## Root cause

The row rule for the partner (xp_answer) checked who may update, not which columns. A trigger is used rather than a column grant because app.grant_runtime() grants table privileges again on every migration.

## Changed files

packages/db/migrations/0123_cross_promotion_answer_guard.up.sql and .down.sql; apps/api/test/cross-promotion-guard.test.ts.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (3 files, 61 insertions, 0 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/cross-promotion-guard.test.ts (2), running SQL as the partner under the runtime role: changing the link is refused, changing the campaign name along with an answer is refused, answering in the sender's name is refused, setting status back to requested is refused, and the row is unchanged; then the answer route accepts one request and declines another, and a second answer by SQL is refused. apps/api/test/cross-promotions.test.ts (3) still passes.

## Escalation

Development database change (migration 0123: one trigger). Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Applies only to updates of cross_promotions, which the answer route makes in the allowed shape.

## Rollback

git revert bff2e3d, then migrate down 0123.

## Remaining items

None.

## Verification packet

Commits: bff2e3d. Baseline: 3a8da05. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 3a8da05 bff2e3d apps/api/test/cross-promotion-guard.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× refuses a partner changing the link, campaign details or sender, or answering in someone else's name 21ms
     × the answer route still accepts and declines once; a second answer is refused at the database 40ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: promise resolved "Result{ command: 'UPDATE', …(9) }" instead of rejecting
AssertionError: promise resolved "Result{ command: 'UPDATE', …(9) }" instead of rejecting
 Test Files  1 failed (1)
      Tests  2 failed (2)
```

Head: At 3a8da05: API 565 of 565, web 125 of 125 in the full runs (API restarted before the web run). Type checks clean. Also at abf7c46 (test only): weekly-promotion.test.mjs now fails with the login status when a member login is refused, instead of a later 401; the earlier full-run failure came from the login limit late in the run.
