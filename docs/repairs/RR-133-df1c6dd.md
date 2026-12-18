# Repair report RR-133: Bid deadline notices by member rule

Date: 18 December 2026

## Finding

S25-0634 bid deadline notices

## Status

READY FOR VERIFICATION

## Commits

df1c6dd

## Baseline commit

506ea44

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

Migration 0112 adds bid_deadline_alerts (one row per person: on by default, 0 to 60 days before the due date, default 3; each person reads and writes only their own row). The bid.deadline notification event already existed (0008) and is unchanged. apps/api/src/lib/bid-deadlines.ts bidDeadlineNotices runs in the worker queue bids.deadline_notices (29 minutes past each hour): for each government bid still watching or preparing whose due time is ahead, every active owner, manager and sales rep of that business whose own window has opened gets "Bid deadline for TITLE on DATE TIME Central" once per bid and due time; a new due time notifies again. Submitted and closed bids, assistants and other businesses get nothing. GET and PUT /v1/notifications/bid-deadlines. Settings, Notifications shows the rule with a summary line.

## Root cause

Bid due dates were shown on the bids page only; nobody was told ahead of a deadline.

## Changed files

packages/db/migrations/0112_bid_deadline_alerts.up.sql and .down.sql; apps/api/src/lib/bid-deadlines.ts; apps/api/src/routes/v1/notifications.ts; apps/api/src/jobs/boss.ts; apps/api/src/worker.ts; apps/api/test/bid-deadline-notices.test.ts; apps/web/app/portal/settings/page.tsx; apps/web/test/bid-deadline-rule.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (9 files, 162 insertions, 2 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/bid-deadline-notices.test.ts (3): each member reads and sets their own rule, on and 3 days by default, 0 to 60 accepted and 61 refused; notices go out inside each person's own window, once, leaving out submitted bids, assistants and other businesses, and a new due date notifies again; a member who turns the rule off gets nothing. apps/web/test/bid-deadline-rule.test.mjs: Settings, Notifications shows the rule, saving 7 days updates the summary and the API returns enabled with 7 days, turning it off shows Off. You get no bid deadline notices.

## Escalation

Development database change (migration 0112, one table) and one new worker queue. Nothing published, deployed, charged or sent outside the platform. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. In-app notices follow each person's existing bid.deadline delivery settings.

## Rollback

git revert df1c6dd, then migrate down 0112.

## Remaining items

The member app already had bid deadline alerts as a member Alerts rule (app17); no app change needed.

## Verification packet

Commits: df1c6dd. Baseline: 506ea44. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 506ea44 df1c6dd apps/api/test/bid-deadline-notices.test.ts; scripts/repairs/webbase.sh 506ea44 df1c6dd OUT apps/web/test/bid-deadline-rule.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
Error: Cannot find module '../src/lib/bid-deadlines.js' imported from /tmp/repair-wt2-506ea44/apps/api/test/bid-deadline-notices.test.ts
 Test Files  1 failed (1)
      Tests  no tests

apps/web at 506ea44, tests from df1c6dd, API at head
not ok 1 - bid deadline rule on Settings, Notifications
# pass 0
# fail 1
```

Head: At 506ea44: API 535 of 535, web 114 of 115 (feed-composer, fixed in RR-134). At ae69b9d: API 538 of 538, web 114 of 116 (two site test checks for the RR-135 page added during the run). At 31b07b8: API 543 of 543, web 117 of 117 in the full runs (API restarted before each web run). Type checks clean.
