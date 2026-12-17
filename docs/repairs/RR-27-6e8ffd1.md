# Repair report RR-27: Leadership portal with its own sign-in, CRM tab and private leader mail

Date: 17 December 2026

## Finding

M-20

## Status

READY FOR VERIFICATION

## Commits

6e8ffd1

## Baseline commit

1831dc7

## Authorization

Steven, 16 December 2026: "make the CRM has leadership portal login and only them with messaging inside and emails to send to each other"; card answered Approve, full option. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Leaders are board seat holders, administrators and anyone the office adds by account email with a title. They sign in at /leadership, use the Leadership page and the CRM Leadership tab, and send mail with To, CC, reply and reply all, inbox, sent and archived, encrypted bodies and in-app notices, only to current leaders. Email buttons open the leader's own email program. Members who are not leaders see a notice and no leader data. Matrix row M-20.

## Root cause

New requirement.

## Changed files

packages/db/migrations/0037_leadership_portal.up.sql and .down.sql; apps/api/src/routes/v1/leadership.ts; apps/api/src/routes/index.ts; apps/web/app/portal/leadership/panel.tsx; apps/web/app/portal/leadership/page.tsx; apps/web/app/leadership/page.tsx; apps/web/components/SideNav.tsx; apps/web/components/Footer.tsx; apps/web/app/portal/crm/page.tsx; apps/api/test/leadership.test.ts; apps/web/test/leadership-portal.test.mjs; scripts/requirements/matrix_data.py

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (15 files, 623 insertions, 6 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/leadership.test.ts (4 tests); apps/web/test/leadership-portal.test.mjs

## Escalation

Data and contract: 0037 and /v1/leadership. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

None for existing data. Nothing is sent by email from the server.

## Rollback

git revert 6e8ffd1, then run 0037 down.

## Remaining items

None.

## Verification packet

Commits: 6e8ffd1. Baseline: 1831dc7. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 1831dc7 6e8ffd1 apps/api/test/leadership.test.ts; webbase.sh 1831dc7 6e8ffd1 with apps/web/test/leadership-portal.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× tells a member they are not a leader and keeps the leader list and mail from them 13ms
     × lets the office add and remove leaders by account email, and nobody else 5ms
     × sends leadership mail with To and CC, notifies in the app, and replies reach everyone on the thread 3ms
     × keeps old mail out of reach of a removed leader and archives per person until a new message 3ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected { …(3) } to match object { leader: false }
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected 404 to be 400 // Object.is equality
TypeError: Cannot read properties of undefined (reading '0')
 Test Files  1 failed (1)
      Tests  4 failed (4)
--- web ---
apps/web at 1831dc7, tests from 6e8ffd1, API at head
not ok 1 - leaders sign in on their own page, mail each other with To and CC, and members are kept out
# pass 0
# fail 1
```

Head: API at c29b3c0: 36 test files, 256 tests passed. Web at c29b3c0 with ADMIN_CRED set and the API restarted first: 29 tests, 29 passed, 0 failed.
