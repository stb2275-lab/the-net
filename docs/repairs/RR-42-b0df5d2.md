# Repair report RR-42: Account deletion requests from the website and the mobile app, with an office queue to complete them

Date: 17 December 2026

## Finding

F-13 (S25-0554)

## Status

READY FOR VERIFICATION

## Commits

b0df5d2

## Baseline commit

92a31e6

## Authorization

25-prompt specification Prompt 16, S25-0554 "Implement account deletion and privacy request workflows." Requested by the mobile app thread on 17 December 2026 05:47 UTC, because the app stores require that an app offering sign-up lets people ask to delete their account inside it. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Settings, Account tab: a Delete your account panel explaining what completion removes and that business records stay with the business, a warning when the person is the only owner of a business, an optional reason and a required confirmation box. Asking records the request (website or mobile), ends every other session of that person at once and keeps the current one so the status can be read; a second open request is refused; the person can cancel and ask again. API for the app: POST /v1/auth/me/deletion-request {confirm: true, reason?}, GET /v1/auth/me/deletion-request (latest request, businesses solely owned, explanation), POST /v1/auth/me/deletion-request/cancel. Admin console tab Account deletion (members.suspend): requested, completed and cancelled lists with person, email, source, reason and sole-owner warning; Complete deletion with an optional office note and a required confirmation. Completion, in one database function, sets the account to deleted, replaces the email address, name becomes Former member, clears headline, photo, password and verification dates, removes two-step sign-in, push devices, sign-in tokens and follows, ends every session and takes the person off their businesses. Businesses and their records are kept.

## Root cause

No route or screen existed to ask for account deletion.

## Changed files

packages/db/migrations/0050_account_deletion.up.sql and .down.sql; apps/api/src/routes/v1/account-deletion.ts; apps/api/src/routes/index.ts; apps/api/src/routes/v1/auth.ts (login limit read from LOGIN_LIMIT_PER_15_MIN, default 20, so the 41-test browser suite can run on a test host); apps/web/app/portal/settings/page.tsx; apps/web/app/portal/admin/page.tsx; apps/api/test/account-deletion.test.ts; apps/web/test/account-deletion.test.mjs; .github/workflows/ci.yml (CI runs every package's tests except the browser suite, which needs a running API, site and administrator credential; reported by the mobile thread from PR 3)

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (10 files, 296 insertions, 3 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/account-deletion.test.ts (3 tests: ask, other session ends, current kept, confirmation required, second request 409, cancel; another member cannot read or change requests at the database, a role without members.suspend gets 403 on the queue and completion, sole-owner warning; completion removes sign-in and details, sign-in refused afterwards, sessions end, business memberships removed, business kept, second completion refused, completed list shows Former member and the note). apps/web/test/account-deletion.test.mjs (member asks from Settings, phone session ends, cancels, asks again; administrator completes from the Account deletion tab; the member is signed out and cannot sign in).

## Escalation

Data and contract: 0050 (table account_deletion_requests with row security, app.complete_account_deletion and app.sole_owned_businesses security definer functions), the five routes above. Completion changes a person's account irreversibly; it runs only on an administrator's confirmed action for a request the person made. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Medium: completion cannot be undone. A person who is the only owner leaves the business with no active owner unless the office adds one first; the queue shows this before completion.

## Rollback

git revert b0df5d2, then run 0050 down (completed deletions stay completed).

## Remaining items

Data export (a copy of one's own records) and configurable retention periods are not part of this change. Email confirmation to the person needs the email service, which is not turned on.

## Verification packet

Commits: b0df5d2. Baseline: 92a31e6. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 92a31e6 b0df5d2 apps/api/test/account-deletion.test.ts; webbase.sh 92a31e6 b0df5d2 with apps/web/test/account-deletion.test.mjs. Set LOGIN_LIMIT_PER_15_MIN=60 on the API host for a full web run.
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× a member asks, other sessions end, the status reads back, a second request is refused, and the member can cancel 99ms
     × only the person and administrators who can suspend members see requests; only they complete them 130ms
     × completing removes sign-in and personal details, ends sessions and memberships of businesses, and keeps business records 102ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected undefined to be null
AssertionError: expected undefined to deeply equal [ { …(2) } ]
TypeError: Cannot read properties of undefined (reading 'id')
 Test Files  1 failed (1)
      Tests  3 failed (3)
--- web ---
apps/web at 92a31e6, tests from b0df5d2, API at head
not ok 1 - a member asks to delete their account from Settings and the office completes it
# pass 0
# fail 1
```

Head: API at b0df5d2: 50 test files, 326 tests passed. Web at b0df5d2 with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 41 tests, 41 passed, 0 failed (LOGIN_LIMIT_PER_15_MIN=60 on the API host) (YouTube embed host blocked by this container, as before).
