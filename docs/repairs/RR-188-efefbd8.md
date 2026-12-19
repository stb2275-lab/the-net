# Repair report RR-188: THE NET Incubator: cohorts, training track, volunteer mentors and trainers, sign-off, graduation certificate and badge

Date: 19 December 2026

## Finding

Owner direction, 19 December 2026 03:12 UTC (no register line): an Incubator tab and a full incubator inside it

## Status

READY FOR VERIFICATION

## Commits

efefbd8

## Baseline commit

8688419

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Steven, 19 December 2026 03:12 UTC: "no free memebrships, admin has the right to grant frre membership" (small and young business owners, grants, cannot afford, mentorship program), and build "an incubator tab and a full-fledged incubator inside it" with a mentorship sector, volunteer business trainers and a training program young entrepreneurs graduate from.

## Expected behavior and source

The incubator team opens a cohort with a training track; only the team can. An active member volunteers as a mentor or trainer and the team approves them; non-members cannot volunteer. An entrepreneur applies once from the public /incubator page or the portal, and the team accepts them into a cohort and assigns a mentor. Sessions have a trainer who marks attendance; outsiders cannot see or mark them. Graduation needs every track item signed off by the mentor; the certificate (/incubator/certificate/[code]) and the graduate badge on the member page are then public. Nobody else reads applications or enrollments directly. Office tab Incubator. The Incubator is also one of the free membership reasons from RR-185.

## Root cause

There was no incubator.

## Changed files

packages/db/migrations/0149_incubator.up.sql and .down.sql (definer functions incubator_person, incubator_business, incubator_email, incubator_session_roster because user rows are hidden by row security); apps/api/src/routes/v1/incubator.ts, businesses.ts, routes/index.ts; apps/web/app/incubator (page, certificate/[code]), api/incubator/route.ts, portal/incubator, portal/admin, m/[slug]; apps/web/components/portal/IncubatorAdmin.tsx, SideNav.tsx, Footer.tsx; apps/web/lib/incubator.ts, okmsg.ts; apps/api/test/incubator.test.ts; apps/web/test/incubator-flow.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (18 files; migration 0149). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/incubator.test.ts (6): only the team opens a cohort; members volunteer and are approved, non-members cannot; one application, accepted with a mentor; trainer marks attendance and outsiders cannot; graduation needs every sign-off, then certificate and badge are public; nobody else reads applications or enrollments. apps/web/test/incubator-flow.test.mjs: apply on the public page, get placed, mentored and signed off, graduate with a checkable certificate.

## Escalation

Dev only; nothing published or deployed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. New tables, routes and pages.

## Rollback

git revert efefbd8, then migrate down 0149 on a dev database.

## Remaining items

Cohort content and mentors are entered by the office; none are invented.

## Verification packet

Commits: efefbd8. Baseline: 8688419. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 8688419 efefbd8 apps/api/test/incubator.test.ts; /tmp/webbase-full.sh 8688419 efefbd8 out/rr188-web.txt apps/web/test/incubator-flow.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
== base 8688419
     × the incubator team opens a cohort with a training track; only the team can 9ms
     × an active member volunteers as a mentor and the team approves them; non-members cannot volunteer 3ms
     × an entrepreneur applies, once, and the team accepts them into the cohort and assigns the mentor 3ms
     × sessions have a trainer who marks attendance; outsiders cannot see or mark them 6ms
     × graduation needs every item signed off by the mentor; then the certificate and badge are public 5ms
     × nobody else can read applications or enrollments directly 3ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 6 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: {"message":"Route POST:/v1/incubator/apply not found","error":"Not Found","statusCode":404}: expected 404 to be 201 // Object.is equality
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected { …(3) } to match object { error: 'training_not_finished' }
 Test Files  1 failed (1)
      Tests  6 failed (6)
== head efefbd8
 Test Files  1 passed (1)
      Tests  6 passed (6)
--- web ---
apps/web at 8688419, tests from efefbd8, API at head
not ok 1 - apply on the public page, get placed, mentored and signed off, then graduate with a checkable certificate
  ---
  location: '/tmp/basetree/apps/web/test/incubator-flow.test.mjs:14:1'
  failureType: 'testCodeFailure'
  error: |-
    The input did not match the regular expression /data-testid="incubator-how"/. Input:
    
    '<!DOCTYPE html><html lang="en" class="kQgWna_variable -KQRRa_variable"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/_next/static/chu
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
  actual: '<!DOCTYPE html><html lang="en" class="kQgWna_variable -KQRRa_variable"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/_next/stat
  operator: 'match'
  stack: |-
    TestContext.<anonymous> (file:///tmp/basetree/apps/web/test/incubator-flow.test.mjs:17:10)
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
# duration_ms 440.081886
```

Head: At 8c616af: API 687 of 689 in the full run; the two failures were revenue-reports, which reads the network revenue total and saw the three reports the new sponsor-report-measures test left behind while both ran at once. Commit 42debe0 makes that test delete its reports; both files pass together (6 of 6) and alone. Website: every web test named in these reports passes alone at head after an API restart (login limits); the full website run was last recorded at dec03fd (run/web-full-189.txt).
