# Repair report RR-149: Room task and post pin guards

Date: 18 December 2026

## Finding

Verifier notes on RR-141 and RR-143: room task and post pin columns guarded at the database

## Status

READY FOR VERIFICATION

## Commits

4db9eca

## Baseline commit

ac937f6

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Verifier notes with the RR-141 and RR-143 verdicts, 18 December 2026 15:11 UTC: crtk_u lets an assignee reassign a task or rewrite created_by at the database level; posts_update lets an author set pinned_at and pinned_by on their own post.

## Expected behavior and source

Migration 0124 adds two before-update triggers that apply to the runtime role (thenet_app). Room tasks: room, title, adder and creation time cannot change; only the adder or the room host may change who it is assigned to or its due date; done_by can only be set to the signed-in user. Posts: pinned_at, pinned_by and pin_until change only for someone with content.moderate, and pinned_by is the signed-in user. Other post edits by the author are unchanged.

## Root cause

The row rules checked who may update a task or a post, not which columns. Triggers are used because app.grant_runtime() grants table privileges again on every migration.

## Changed files

packages/db/migrations/0124_task_and_pin_guards.up.sql and .down.sql; apps/api/test/task-pin-guards.test.ts.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (3 files, 91 insertions, 0 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/task-pin-guards.test.ts (2), SQL under the runtime role: the assignee cannot reassign, change the due date, take over the adder, change the title or mark done in another person's name, and the row is unchanged; the host reassigns and the new assignee marks it done through the routes. The author cannot pin their own post; an administrator cannot pin in another person's name; the office pins and unpins through the route, recorded as itself; the author can still edit the post. room-tasks.test.ts and pinned-announcements.test.ts still pass.

## Escalation

Development database change (migration 0124: two triggers). Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. The routes already update these columns in the allowed shape; system jobs (owner role) are not affected.

## Rollback

git revert 4db9eca, then migrate down 0124.

## Remaining items

None.

## Verification packet

Commits: 4db9eca. Baseline: ac937f6. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh ac937f6 4db9eca apps/api/test/task-pin-guards.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× the assignee marks done as themselves only, and cannot reassign, change the due date, title or adder 30ms
     × an author cannot pin their own post; the office pins as itself through the route 20ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: promise resolved "Result{ command: 'UPDATE', …(9) }" instead of rejecting
AssertionError: promise resolved "Result{ command: 'UPDATE', …(9) }" instead of rejecting
 Test Files  1 failed (1)
      Tests  2 failed (2)
```

Head: At 4db9eca: API 570 of 570, web 126 of 126 in the full run (API restarted before it). RR-150 (66eb089, API only) adds one check to event-partners.test.ts, which passes 8 of 8. In the first full run at ea59cda, two web checks failed and led to 0a2c453 (Search link made the top bar wrap at 1440px) and RR-148 (deal totals past 500 deals); that run then stopped at the 1,700 second limit with no further output, and the remaining files passed when run alone. Type checks clean.
