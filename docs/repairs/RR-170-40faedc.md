# Repair report RR-170: Status tags carry a one-line meaning

Date: 18 December 2026

## Finding

Feature self-explanation audit: Part E status words that explain themselves, F-26 status meanings on Payments, Settings and Sponsors

## Status

READY FOR VERIFICATION

## Commits

40faedc

## Baseline commit

4b48fcb

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Hourly build routine 22:50 UTC: next feature self-explanation audit item.

## Expected behavior and source

Every status tag on Settings (membership status and application status), the Events list, Payments and the Sponsors application lists shows a one-line meaning beside it, for example Member in good standing, Dues are late. Access continues for now, Waiting for THE NET to approve it, Stripe is confirming the payment, Signed and waiting for office approval. The meanings live in one file, apps/web/lib/status-meaning.ts. The applicant view of a single sponsorship keeps its longer waiting line under the heading.

## Root cause

Part E of the audit asks that every status tag carry its meaning; F-26 found Payments, Settings and Sponsors showed status words with no explanation.

## Changed files

apps/web/lib/status-meaning.ts (new); apps/web/components/portal/Kit.tsx (StatusTag); apps/web/app/portal/{settings,events,payments,sponsors}/page.tsx; apps/web/test/status-meanings.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (7 files; no migration). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/status-meanings.test.mjs: the membership status on Settings has its meaning; every event status tag on the Events list has its meaning and none is shown bare; payment and sponsor meanings come from the same list.

## Escalation

Wording only. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. No data or route changes.

## Rollback

git revert 40faedc.

## Remaining items

N-09 tab grouping (lead line done); phone items N-02, E-10, E-20 for the mobile build.

## Verification packet

Commits: 40faedc. Baseline: 4b48fcb. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
/tmp/webbase-full.sh 4b48fcb 40faedc out/rr170-web.txt apps/web/test/status-meanings.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
--- web ---
apps/web at 4b48fcb, tests from 40faedc, API at head
not ok 1 - status tags explain themselves
  ---
  location: '/tmp/basetree/apps/web/test/status-meanings.test.mjs:12:1'
  failureType: 'testCodeFailure'
  error: 'membership status has its meaning'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: '=='
  stack: |-
    TestContext.<anonymous> (file:///tmp/basetree/apps/web/test/status-meanings.test.mjs:16:10)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 536.807538
```

Head: At 40faedc: website 137 of 142 in the full run; crm-marketing, sponsorship-join, team-roles, texas-businesses and weekly-promotion hit the rate limits late in the run and all five pass alone after an API restart. No API file changed since d76eaeb (API 607 of 607).
