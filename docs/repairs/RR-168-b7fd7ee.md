# Repair report RR-168: Member Database explained, Members line, CRM lead line, points rule

Date: 18 December 2026

## Finding

Feature self-explanation audit: N-05 Member Database, N-06 one shared line on the Members pages, N-09 CRM lead line, F-18 How points work

## Status

READY FOR VERIFICATION

## Commits

b7fd7ee

## Baseline commit

5438a0b

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Hourly build routine 21:50 UTC: next feature self-explanation audit items.

## Expected behavior and source

Member Database has the purpose line Find members to support this month and feature them in your posts. Support is renamed View page and share and opens the member page; Message now opens Messages with that member business already chosen (it opened THE NET Feed before); Your three this month says pick three members, open their page and share it or mention them in a post, and that recorded shares count on the Share Scoreboard. Members and Map, Member Database, Networking, Introductions, Referrals and Business Exchange each show one shared line: Members finds anyone. Introductions asks for a warm connection. Referrals sends business. Networking shows your results and who to meet this week. Business Exchange is for quotes, jobs and trades. Every business CRM tab now leads with Your private customer list for the business, and the office Referral tracking tab says it is the office view. The Community hub shows How points work: points come only from real activity with a daily limit for each kind, and the points each level needs, read from the same rules as the Classroom, with a link to every rule.

## Root cause

The audit found the Member Database had no purpose line, its Message button opened the feed and its Support button did not say what support meant; five member pages sounded alike; the CRM subheading changed meaning by tab; and the points rule was only inside the Classroom.

## Changed files

apps/web/components/portal/Title.tsx (MembersLine); apps/web/app/portal/{database,members,networking,introductions,referrals,network,crm,community}/page.tsx; apps/web/test/members-pages-explain.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (12 files; no migration). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/members-pages-explain.test.mjs: the shared line on all six Members pages; Member Database purpose and Your three line, no Support button, View page and share links /m/, Message opens Messages with that business chosen; the CRM deals tab leads with Your private customer list; the Community hub points line names level 2 at the points the levels API gives.

## Escalation

Wording and two link targets only. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. No data or route changes.

## Rollback

git revert b7fd7ee.

## Remaining items

N-08 whiteboard tab inside rooms, N-09 tab grouping under More (kept the tabs as they are; the lead line is done), F-23 per-agent lines, E-09 invite fields, N-02 on the phone.

## Verification packet

Commits: b7fd7ee. Baseline: 5438a0b. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/webbase.sh 5438a0b b7fd7ee out/rr168-web.txt apps/web/test/members-pages-explain.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
--- web ---
apps/web at 5438a0b, tests from b7fd7ee, API at head
not ok 1 - member pages explain themselves and the database buttons go where they say
  ---
  location: '/tmp/basetree/apps/web/test/members-pages-explain.test.mjs:12:1'
  failureType: 'testCodeFailure'
  error: |-
    locator.innerText: Timeout 30000ms exceeded.
    Call log:
    [2m  - waiting for getByTestId('members-line')[22m
    
  code: 'ERR_TEST_FAILURE'
  name: 'TimeoutError'
  stack: |-
    TestContext.<anonymous> (/tmp/basetree/apps/web/test/members-pages-explain.test.mjs:22:56)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 31147.075944
```

Head: At b7fd7ee: API 606 of 606 and website 136 of 140 in the full run. crm-reports read a retention figure while another file was adding CRM records and passes alone; team-roles, texas-businesses and weekly-promotion were the login and registration rate limits late in the run and pass alone after an API restart.
