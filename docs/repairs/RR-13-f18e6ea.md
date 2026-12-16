# Repair report RR-13: Admin messages to unlimited members in the CRM

Date: 16 December 2026

## Finding

M-17

## Status

READY FOR VERIFICATION

## Commits

f18e6ea

## Baseline commit

f8ad212

## Authorization

Steven, 16 December 2026 16:07:43 UTC: "we need admin messages inside the CRM umlilied members". Approved by decision card at 16:09:39 UTC (Approve the new admin messages tables and endpoints in development).

## Expected behavior and source

An administrator with members.message can send one in-app message to any number of members (all, an industry, chosen members), members read it under From THE NET office and reply; nothing goes by email or text. Matrix row M-17.

## Root cause

New requirement. Admin to member messaging did not exist.

## Changed files

packages/db/migrations/0032_admin_messages.up.sql and .down.sql; apps/api/src/routes/v1/admin-messages.ts; apps/api/src/routes/index.ts; apps/web/app/portal/crm/office.tsx; apps/web/app/portal/crm/page.tsx; apps/web/app/portal/messages/page.tsx; apps/web/lib/act.ts (array values inside nested fields, used by the audience picker); apps/api/test/admin-messages.test.ts; apps/web/test/pages-signup-office.test.mjs (test 2); scripts/requirements/matrix_data.py

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (part of f18e6ea, 17 files, 641 insertions, 14 deletions in the whole commit). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/admin-messages.test.ts (6 tests); apps/web/test/pages-signup-office.test.mjs test 2, the CRM has a Member messages tab for administrators with no recipient limit

## Escalation

Data and contract: 0032 and /v1/admin-messages. Approved by Steven by card at 16:09:39 UTC on 16 December 2026. Development database only.

## Risk

None for existing data. New tables only.

## Rollback

git revert of the M-17 files in f18e6ea, then run 0032 down.

## Remaining items

None.

## Verification packet

Commits: f18e6ea. Baseline: f8ad212. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh f8ad212 f18e6ea apps/api/test/admin-messages.test.ts; webbase.sh f8ad212 f18e6ea with apps/web/test/pages-signup-office.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× only administrators who hold members.message can send 12ms
     × has no recipient limit: chosen members beyond fifty are all delivered 251ms
     × reaches every member in standing with "all" and leaves out people who are not members 6ms
     × lets a member read and reply, and the office sees read status and the reply 9ms
     × stores the message text encrypted and records an audit entry 6ms
     × refuses an empty audience 3ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 6 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected { …(3) } to deeply equal { recipients: 121, businesses: 121 }
AssertionError: {"message":"Route POST:/v1/admin-messages not found","error":"Not Found","statusCode":404}: expected 404 to be 201 // Object.is equality
AssertionError: expected 'Route GET:/v1/admin-messages/inbox/un…' to match object { subject: 'Dues question', …(1) }
AssertionError: expected 404 to be 400 // Object.is equality
 Test Files  1 failed (1)
      Tests  6 failed (6)
--- web ---
apps/web at f8ad212, tests from f18e6ea, API at head
not ok 2 - the CRM has a Member messages tab for administrators with no recipient limit
    The input did not match the regular expression /Member messages/. Input:
  expected:
  actual: '<!DOCTYPE html><html lang="en" class="kQgWna_variable -KQRRa_variable"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/_next/stat
```

Head: API at 1b15b4f: Test Files  33 passed (33)       Tests  239 passed (239). Web at 1b15b4f with ADMIN_CRED set and the API restarted first: # tests 22 # pass 22 # fail 0.
