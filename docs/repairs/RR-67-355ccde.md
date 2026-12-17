# Repair report RR-67: Reply tasks for member inquiries; the same request on the same day recorded once

Date: 17 December 2026

## Finding

V8 0048 inquiry follow-up: member storefront inquiries and booking requests created no follow-up in the seller CRM, and a retried or double-tapped request was recorded and notified twice

## Status

READY FOR VERIFICATION

## Commits

355ccde

## Baseline commit

9485fc3

## Authorization

Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don't ask me for no approvals. Just keep going." Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Each new member inquiry or booking request adds a CRM task in the seller business, "Reply to member inquiry: <listing>" (or booking request), assigned to the owner (else a manager), due in one day, origin storefront, through a definer trigger the buyer cannot read. The task is done when the seller replies, books, declines or closes, and cancelled when the sender withdraws. An identical request (kind, message, time, quantity, from business) from the same member for the same listing on the same Central day returns the first request with 200 and repeated true, without a second row, task or notice. A different message is a new request. Inquiries page says each new request adds a reply task.

## Root cause

POST /v1/ecosystem/listings/:id/inquiries only inserted the request and notified; nothing reached the seller CRM, and nothing stopped duplicates.

## Changed files

packages/db/migrations/0069_member_inquiry_followup.up.sql and .down.sql; apps/api/src/routes/v1/ecosystem.ts; apps/web/app/portal/inquiries/page.tsx (one sentence); apps/api/test/inquiry-followup.test.ts.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (5 files, 94 insertions, 6 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/inquiry-followup.test.ts: first request 201, identical repeat 200 with the same id and repeated true, one row and one notice; task title, open, assigned to the owner, in the seller business, due in about a day; a different message is a new request with its own task; reply closes only that task; the buyer reads no seller task under row security; withdraw cancels the task.

## Escalation

Data: 0069 adds two columns, one partial unique index and one trigger function. Contract: the create route returns repeated and answers 200 for a same-day repeat. System inserts (no member session) are allowed, as growth-advisor.test.ts does. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. The trigger writes only to the seller CRM tasks with a unique dedupe key.

## Rollback

git revert 355ccde, then run 0069 down.

## Remaining items

Member connections (V8 0044) were not ported: the digital business card exchange (RR-32) and introductions already cover them, and Steven said not to rebuild what does not need it.

## Verification packet

Commits: 355ccde. Baseline: 9485fc3. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 9485fc3 355ccde apps/api/test/inquiry-followup.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× creates a reply task for the seller owner, records a repeated request once, and closes the task on reply 35ms
     × cancels the task when the sender withdraws, and the buyer cannot see the seller task 26ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 201 to be 200 // Object.is equality
TypeError: Cannot read properties of undefined (reading 'status')
 Test Files  1 failed (1)
      Tests  2 failed (2)
```

Head: API at 355ccde: 71 test files, 401 tests passed. Web at 355ccde with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 and LOGIN_LIMIT_PER_15_MIN=60 on the API host and the API restarted first: 62 tests, 62 passed, 0 failed (YouTube embed host blocked by this container, as before).
