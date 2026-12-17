# Repair report RR-92: Governance page shows the nomination and interest forms, and ad review only to administrators

Date: 17 December 2026

## Finding

Governance page defects found by the mobile app thread (17 December 2026 20:39 and 21:02 UTC): Recognition awards and Group buying forms never shown; Advertising review buttons shown to every member

## Status

READY FOR VERIFICATION

## Commits

fbc359d

## Baseline commit

4fa7824

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

Recognition awards: the Nominate form and "Close nominations and review" show while the award status is nominations (0017 default and check; the API requires it). Group buying: the interest form shows while the purchase status is open (0017). Advertising: GET /v1/governance/ads returns canReview, true only with ads.manage, and the review buttons (Approved, Rejected, Paused, Ended) show only then; the API already refused them otherwise.

## Root cause

The page compared award status to open and group purchase status to interest, values the database never uses, and showed review buttons without checking the permission.

## Changed files

apps/web/app/portal/governance/page.tsx; apps/api/src/routes/v1/governance.ts (canReview); apps/api/test/governance-ads-review.test.ts; apps/web/test/governance-fixes.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (4 files, 69 insertions, 6 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/governance-ads-review.test.ts: canReview true for an administrator, false for an active member. apps/web/test/governance-fixes.test.mjs: a new award shows Nominate and the reason field; Close nominations and review moves it to Review with Record decision and no Nominate; a new group purchase shows Save my interest; the administrator sees review buttons on Advertising.

## Escalation

None; no data change. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low.

## Rollback

git revert fbc359d.

## Remaining items

None known on these tabs.

## Verification packet

Commits: fbc359d. Baseline: 4fa7824. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 4fa7824 fbc359d apps/api/test/governance-ads-review.test.ts
scripts/repairs/webbase.sh 4fa7824 fbc359d OUT apps/web/test/governance-fixes.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× canReview is true for ads.manage and false for a member 81ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected undefined to be true // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed (1)

apps/web at 4fa7824, tests from fbc359d, API at head
not ok 1 - an open award can be nominated for and moved to review from the website
  expected: 1
  actual: 0
# pass 0
# fail 1
```

Head: API at edaa7c0: 90 test files, 436 tests passed. Web at edaa7c0: 83 of 83 passed. RR-90 alone at f29f5c9: web 80 of 80, API 432 of 432. Type check (npx tsc --noEmit -p . in apps/api) clean.
