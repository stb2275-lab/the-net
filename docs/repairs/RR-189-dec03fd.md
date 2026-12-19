# Repair report RR-189: Tax Credit Workforce page and partner list

Date: 19 December 2026

## Finding

Owner direction, 19 December 2026 03:13 UTC (no register line): a Tax Credit Workforce tab

## Status

READY FOR VERIFICATION

## Commits

dec03fd

## Baseline commit

efefbd8

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Steven, 19 December 2026 03:13 UTC (relayed by the coordinator): add a tax credit workforce button or tab for a workforce of second chance individuals, explain the business tax credit from official sources, and lead to the organizations that supply these workers with their information.

## Expected behavior and source

The public /workforce page explains the Work Opportunity Tax Credit (26 U.S.C. 51) and that, per the IRS and the Texas Workforce Commission, it is not available for hires who begin work after December 31, 2025 unless Congress extends it, the paperwork (IRS Form 8850 within 28 days, ETA Form 9061), the Federal Bonding Program, and Texas Civil Practice and Remedies Code 142.002, each with its official source. It lists the organizations that place second chance workers, each with where its details were checked. Only the office adds, edits and hides partners (office tab Workforce partners); visitors see active ones. The home page links to the Incubator and Workforce.

## Root cause

There was no workforce page.

## Changed files

packages/db/migrations/0150_workforce_partners.up.sql and .down.sql (seeded four organizations whose details were checked on their own sites); apps/api/src/routes/v1/workforce.ts, routes/index.ts; apps/web/app/workforce/page.tsx, page.tsx, portal/admin/page.tsx; apps/web/components/portal/WorkforceAdmin.tsx; apps/api/test/workforce.test.ts; apps/web/test/workforce-page.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (10 files; migration 0150). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/workforce.test.ts (1): only the office adds, edits and hides partners; visitors see active ones with where they were checked. apps/web/test/workforce-page.test.mjs: the page explains the credit, the bond and the law, lists partners with sources, and the office adds and hides one.

## Escalation

Dev only; nothing published or deployed. The page states the law and official program facts only and gives no tax or legal advice. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. New table, route and pages.

## Rollback

git revert dec03fd, then migrate down 0150 on a dev database.

## Remaining items

If Congress extends the credit, the page text must be updated from the IRS notice.

## Verification packet

Commits: dec03fd. Baseline: efefbd8. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh efefbd8 dec03fd apps/api/test/workforce.test.ts; /tmp/webbase-full.sh efefbd8 dec03fd out/rr189-web.txt apps/web/test/workforce-page.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
== base efefbd8
     × only the office adds, edits and hides partners; visitors see active ones with where they were checked 7ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed (1)
== head dec03fd
 Test Files  1 passed (1)
      Tests  1 passed (1)
--- web ---
apps/web at efefbd8, tests from dec03fd, API at head
not ok 1 - the workforce page explains the credit, the bond and the law, lists partners with sources, and the office adds and hides one
  ---
  location: '/tmp/basetree/apps/web/test/workforce-page.test.mjs:11:1'
  failureType: 'testCodeFailure'
  error: |-
    The input did not match the regular expression /data-testid="wf-wotc"/. Input:
    
    '<!DOCTYPE html><html lang="en" class="kQgWna_variable -KQRRa_variable"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/_next/static/chu
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
  actual: '<!DOCTYPE html><html lang="en" class="kQgWna_variable -KQRRa_variable"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/_next/stat
  operator: 'match'
  stack: |-
    TestContext.<anonymous> (file:///tmp/basetree/apps/web/test/workforce-page.test.mjs:14:105)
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
# duration_ms 498.564524
```

Head: At 8c616af: API 687 of 689 in the full run; the two failures were revenue-reports, which reads the network revenue total and saw the three reports the new sponsor-report-measures test left behind while both ran at once. Commit 42debe0 makes that test delete its reports; both files pass together (6 of 6) and alone. Website: every web test named in these reports passes alone at head after an API restart (login limits); the full website run was last recorded at dec03fd (run/web-full-189.txt).
