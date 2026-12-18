# Repair report RR-166: Purpose lines and steps on member pages

Date: 18 December 2026

## Finding

Feature self-explanation audit, part F (website wording): F-01, F-02, F-03, F-05, F-07, F-09, F-10, F-11, F-14, F-15, F-16, F-19, F-20, F-22, F-23, F-24, F-25

## Status

READY FOR VERIFICATION

## Commits

f92bdfd

## Baseline commit

7d5c394

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Coordinator keep-alive 20:18 UTC: the feature self-explanation audit findings are the next website items. Hourly build routine 20:51 UTC.

## Expected behavior and source

Each page the audit names opens with what it is for and, where the audit gives them, numbered steps under the title (Title steps, testid how-steps), using the audit wording. My Profile: purpose line, three steps and a Preview my page button at the top. Business Card, Storefront, THE NET Feed, Networking, Introductions, Collaboration Rooms, Interviews, Automations, Member-to-Member Revenue and Grant agent: steps. Referrals: purpose Send business to another member, and see business sent to you, and the Bring Three list says what Bring Three is. Share Scoreboard leads with what it ranks. Share Kit links to the Share Scoreboard. Content Library purpose is cut to two sentences with the take-down rule under More detail. Brand Kit empty state: No logo yet. Upload your logo so your posts, card and page use it. Government bids says Private to your business. AI agents: Supervisory Validator is now a second check (purpose line, button Send for a second check, agent name Second check, and its refusal message).

## Root cause

The audit found these pages either had no purpose line, led with a rule instead of the purpose, or gave no steps, so a member could not tell what to do first.

## Changed files

apps/web/components/portal/Title.tsx (steps); apps/web/app/portal/{profile,card,storefront,feed,networking,introductions,referrals,rooms,scoreboard,interviews,library,workflows,agents,numbers,bids,grants,share,brand-kit}/page.tsx; apps/api/src/lib/agents-data.ts and apps/api/src/routes/v1/agents.ts (Second check name); apps/web/test/brand-kit.test.mjs (new empty state); apps/web/test/purpose-lines.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (22 files; no migration). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/purpose-lines.test.mjs: signed in as a member with a business, each of 18 pages answers 200 and carries its purpose line and steps; the Content Library rule sits under More detail; the AI agents page no longer says Supervisory Validator. apps/web/test/brand-kit.test.mjs checks the new empty state.

## Escalation

Wording only, plus one agent display name. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Text changes; no data or route changes.

## Rollback

git revert f92bdfd.

## Remaining items

Not in this batch: F-04 and F-21 phone purpose lines (phone thread), F-12 Business Exchange tab lines and N-03 name, F-18 How points work, F-23 one line per agent card, N-01 menu one-liners, N-09 CRM tab groups, E-09 invite fields.

## Verification packet

Commits: f92bdfd. Baseline: 7d5c394. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/webbase.sh 7d5c394 f92bdfd out/rr166-web.txt apps/web/test/purpose-lines.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
--- web ---
apps/web at 7d5c394, tests from f92bdfd, API at head
not ok 1 - member pages say what they are for and give their steps
  ---
  location: '/tmp/basetree/apps/web/test/purpose-lines.test.mjs:30:1'
  failureType: 'testCodeFailure'
  error: '/portal/profile purpose line'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: true
  actual: false
  operator: '=='
  stack: |-
    TestContext.<anonymous> (file:///tmp/basetree/apps/web/test/purpose-lines.test.mjs:36:12)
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
# duration_ms 638.906345
```

Head: At f92bdfd: API 606 of 606 and website 135 of 138 in the full run; the three failures (team-roles, texas-businesses, weekly-promotion) were the login and registration rate limits late in the run and all three pass alone after an API restart.
