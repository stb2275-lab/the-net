# Repair report RR-167: Menu descriptions and one name per page

Date: 18 December 2026

## Finding

Feature self-explanation audit: N-01 menu descriptions, N-03 Business Exchange name, N-04 Members and Map name, N-07 Community hub, F-12 Business Exchange tab lines

## Status

READY FOR VERIFICATION

## Commits

bb2e0cd

## Baseline commit

045b68a

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Coordinator keep-alive 21:20 UTC: continue with the Business Exchange name and menu descriptions.

## Expected behavior and source

Each of the 44 member portal menu entries carries a one-line description: on a computer it shows on hover (title), and in the open phone menu it shows as small grey text under the name. For example Introductions: Ask a member to connect you with someone. The page heading matches the menu: Business Exchange (was Member network), Members and Map (was Members or Members and map), and Community is renamed Community hub in the menu and on the page with the line Courses, discussions, the map and levels for the whole network, pointing to Industry Communities for groups by industry. Each Business Exchange tab shows one line saying what it is for, for example Quotes: Ask several members to price a job and compare.

## Root cause

The audit found the menu had names only, two pages used a different name from their menu entry, and Community and Industry Communities sounded alike.

## Changed files

apps/web/components/portal/SideNav.tsx (hint per entry, title, span); apps/web/app/globals.css (hint hidden on a computer, shown in the open phone menu); apps/web/app/portal/network/page.tsx (heading, TAB_LINE); apps/web/app/portal/members/page.tsx and community/page.tsx (headings); apps/web/app/community/page.tsx (card name); apps/web/test/menu-hints.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (8 files; no migration). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/menu-hints.test.mjs: on a 1440 wide screen every portal menu link has a description title, Introductions reads Ask a member to connect you with someone, the grey line is hidden; Business Exchange heading and Quotes tab line; Members and Map and Community hub headings and menu name; on a 390 wide phone screen the open menu shows the Introductions description under its name.

## Escalation

Wording and menu display only. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. No data or route changes.

## Rollback

git revert bb2e0cd.

## Remaining items

N-02 phone Business tab subtitles (phone thread), N-05 Member Database, N-06 shared Members line, N-08 room whiteboard tab, N-09 CRM tab groups, F-18 How points work, F-23 per-agent line, E-09.

## Verification packet

Commits: bb2e0cd. Baseline: 045b68a. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/webbase.sh 045b68a bb2e0cd out/rr167-web.txt apps/web/test/menu-hints.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
--- web ---
apps/web at 045b68a, tests from bb2e0cd, API at head
not ok 1 - menu descriptions and one name per page
  ---
  location: '/tmp/basetree/apps/web/test/menu-hints.test.mjs:11:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'Member network'
    - 'Business Exchange'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'Business Exchange'
  actual: 'Member network'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (file:///tmp/basetree/apps/web/test/menu-hints.test.mjs:19:12)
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
# duration_ms 1007.308318
```

Head: At bb2e0cd: API 606 of 606 and website 136 of 139 in the full run; the three failures (team-roles, texas-businesses, weekly-promotion) were the login and registration rate limits late in the run and all three pass alone after an API restart.
