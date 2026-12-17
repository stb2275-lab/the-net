# Repair report RR-69: Notice and email links lead to real pages; password reset, email confirmation, staff invitation and appeal pages

Date: 17 December 2026

## Finding

Build rule 4 (every link leads to a real page), found from the mobile thread report of /portal/one-to-ones: 19 notice and email links pointed at website paths that never existed, including the password reset, email confirmation and staff invitation emails, and there was no way to ask for a password reset on the website

## Status

READY FOR VERIFICATION

## Commits

b264eee

## Baseline commit

89345cd (web) and 20ff49b (API)

## Authorization

Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don't ask me for no approvals. Just keep going." Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Mobile app thread, 17 December 2026 16:14 UTC: the one_to_one.request notice links to /portal/one-to-ones, which does not exist.

## Expected behavior and source

Notices open: one-to-ones, quotes, discussions, Business Wanted and bartering in Network tabs; board, ads, credentials, government affairs, group buying and recognition in Governance tabs; mentorship in Classroom, Mentorship; courses at /portal/classroom?id=; rooms at /portal/rooms?id=; referrals at /portal/referrals; revenue at /portal/numbers; messages at /portal/messages?id=; CRM tasks at /portal/crm; moderation decisions at /portal/appeal/<action id>, where the member files an appeal. Migration 0070 rewrites links of notices already sent. New pages: /forgot-password (linked from sign in, same answer whether or not the account exists), /reset-password?token= (new password, signs out other sessions), /verify-email?token= (button so a mail scanner does not use the link), /team/accept?token= (sign in link carrying the token, then /portal/team-accept to accept). A test reads every link: value in the API source and checks a website page exists for it.

## Root cause

Notice links were written when those features were planned as separate pages; the website put them in tabs instead, and the auth and invitation emails were written before any website page existed for them. No test compared API links with website pages, and the crawl only follows links present in the notices of its own account.

## Changed files

apps/api/src/routes/v1/network.ts, governance.ts, classroom.ts, messages.ts, moderation.ts, crm.ts, economic.ts, spotlight.ts, referrals.ts, apps/api/src/lib/workflows/engine.ts (links only); packages/db/migrations/0070_notice_links.up.sql and .down.sql; apps/web/app/forgot-password, reset-password, verify-email, team/accept, portal/team-accept, portal/appeal/[id] (new pages); apps/web/app/login/LoginForm.tsx (Forgot your password link); apps/api/test/notice-links.test.ts; apps/web/test/account-links.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (21 files, 282 insertions, 24 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/notice-links.test.ts: every link in API notices and emails (over 40) has a website page; 0070 rewrites 19 kinds of old links to pages that exist. apps/web/test/account-links.test.mjs: Forgot your password from sign in sends the same answer for an unknown address; a bad reset token and a bad confirmation token show the expired message; a reset link with no token says it is not complete; a visitor on the invitation link gets a sign in link carrying the token; a signed-in administrator reaches the accept page and a bad token shows the expired message; the appeal page shows the statement form and 404s a bad id.

## Escalation

Data: 0070 updates the link column of existing notices only; its down is a no-op. Contract: notice links change. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Links only, plus pages that call routes which already existed.

## Rollback

git revert b264eee (0070 down changes nothing; old links stay corrected).

## Remaining items

Emails are not sent (email service not active), so the reset, confirmation and invitation pages are reached only once Steven turns email on. The mobile apps map the same notice links to their own screens.

## Verification packet

Commits: b264eee. Baseline: 89345cd (web) and 20ff49b (API). Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 20ff49b b264eee apps/api/test/notice-links.test.ts
scripts/repairs/webbase.sh 89345cd b264eee <out file> apps/web/test/account-links.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× every link in API notices and emails has a website page 10ms
     × migration 0070 points old notice links at the pages that hold them 110ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected [ '/crm/tasks/x', …(22) ] to deeply equal []
Error: ENOENT: no such file or directory, open '/tmp/repair-wt2-20ff49b/packages/db/migrations/0070_notice_links.up.sql'
 Test Files  1 failed (1)
      Tests  2 failed (2)

Web at 89345cd:
apps/web at 89345cd, tests from b264eee, API at head
not ok 1 - password, email, invitation and appeal pages open and answer
# pass 0
# fail 1
```

Head: API at b264eee: 72 test files, 403 tests passed. Web at b264eee with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 and LOGIN_LIMIT_PER_15_MIN=60 on the API host and the API restarted first: 64 tests, 64 passed, 0 failed (YouTube embed host blocked by this container, as before).
