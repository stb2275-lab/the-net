# Repair report RR-169: Invite fields follow the audience, member chips, agent ask lines, room whiteboards, partner link guard

Date: 18 December 2026

## Finding

Feature self-explanation audit: E-09 invite fields, F-23 what to ask each agent, N-08 whiteboards inside rooms; verifier note on RR-165 partner link

## Status

READY FOR VERIFICATION

## Commits

d76eaeb

## Baseline commit

15d881c

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Coordinator 22:23 UTC: move straight to the next unfinished feature audit items. Verifier note on RR-165: partner_link_id was not covered by the consent guard.

## Expected behavior and source

On the event invite panel the City box shows only when the audience is members in a city, the Industry list only when the audience is an industry, and for chosen members a Find a member box with an Add button builds a list of chips (Type a name or business and press Add.) that are sent as the invite list. Each agent card on the Agents page has one line on what to ask it. Each collaboration room lists the whiteboards made for that room with a link, and the Whiteboard page says room boards are also inside each room. Under the runtime role the partner link of a registration cannot change once set (the error says the partner link of a registration cannot change); check-in still works.

## Root cause

The audit found the invite form showed every field for every audience and asked for raw member ids, agent cards did not say what to ask, and room whiteboards were reachable only from the Whiteboard page. The verifier found the 0133 consent guard did not cover partner_link_id, so a host could move a registration to another partner link.

## Changed files

apps/web/components/portal/InviteAudience.tsx (new); apps/web/app/portal/{events,agents,rooms,whiteboard}/page.tsx; packages/db/migrations/0134_registration_partner_guard.up.sql and .down.sql; apps/api/test/registration-partner-guard.test.ts; apps/web/test/invite-chips.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (7 files; migration 0134). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/registration-partner-guard.test.ts: the host cannot set or change the partner link; check-in still works. apps/web/test/invite-chips.test.mjs: fields per audience, chips added and sent (Invites sent: 1. Already invited or opted out: 0.), agent ask lines, room board listed in the room.

## Escalation

Dev only. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. One trigger function replaced; the down migration restores the 0133 version.

## Rollback

git revert d76eaeb, then migrate down 0134.

## Remaining items

F-26 status meanings, N-09 tab grouping (lead line done), phone items N-02, E-10, E-20 for the mobile build.

## Verification packet

Commits: d76eaeb. Baseline: 15d881c. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 15d881c d76eaeb apps/api/test/registration-partner-guard.test.ts; scripts/repairs/webbase.sh 15d881c d76eaeb out/rr169-web.txt apps/web/test/invite-chips.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× the host cannot set or change the partner link; check-in still works 11ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected [Function] to throw error matching /partner link of a registration cannot…/ but got 'insert or update on table "event_regi…'
 Test Files  1 failed (1)
      Tests  1 failed (1)
--- web ---
apps/web at 15d881c, tests from d76eaeb, API at head
not ok 1 - invite form fields follow the choice, agent cards say what to ask, rooms show their boards
  ---
  location: '/tmp/basetree/apps/web/test/invite-chips.test.mjs:15:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    1 !== 0
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (file:///tmp/basetree/apps/web/test/invite-chips.test.mjs:38:12)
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
# duration_ms 1992.982856
```

Head: At d76eaeb: API 607 of 607 and website 136 of 141 in the full run. crm-marketing and spotlight-schedule hit the rate limit and team-roles, texas-businesses and weekly-promotion were the usual late login limits; all five pass alone after an API restart.
