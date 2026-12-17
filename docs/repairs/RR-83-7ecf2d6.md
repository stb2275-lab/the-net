# Repair report RR-83: Business team and CRM roles

Date: 17 December 2026

## Finding

S25-0449 "Include role-based permissions for business owners, managers, sales representatives and assistants." (Partly built: sales representative and assistant roles not built)

## Status

READY FOR VERIFICATION

## Commits

7ecf2d6

## Baseline commit

5104ffc

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

The roles and their CRM rules already existed in the database (0011: crm_read, crm_write, act_i) and the owner-only team add and remove routes existed, but there was no way to see the team and no website page to manage it. GET /v1/businesses/:id/team lists active team members with name and role (owner, manager, sales representative, assistant, finance) and the caller's own role, for any active team member. My Profile has a Team and CRM roles panel: the list, what each role can do in the CRM, and for the owner an add or change role form (by the email of an existing account) and Remove. The CRM rules hold per role: a sales representative sees and adds contacts assigned to them or to no one; managers and assistants see all; an assistant cannot add a contact and can log only notes; a removed member loses CRM access; a non-owner cannot add team members.

## Root cause

The team routes and role rules were built in the API with no listing and no website screen, so owners could not give anyone the sales representative or assistant role.

## Changed files

apps/api/src/routes/v1/businesses.ts (GET /:id/team); apps/web/app/portal/profile/team.tsx; apps/web/app/portal/profile/page.tsx; apps/api/test/crm-roles.test.ts; apps/web/test/team-roles.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (5 files, 139 insertions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/crm-roles.test.ts: the owner adds a manager, a sales representative and an assistant; the sales representative cannot add a team member (403); the team list gives owner, manager, sales_rep, assistant in that order with names and marks the caller; contacts seen: sales representative Open and Rep, manager and assistant Open, Owned and Rep; the sales representative gets 404 on the owner's contact; the assistant gets 403 adding a contact, 201 logging a note and 403 logging a call; after removal the assistant gets 403 on the contact list. apps/web/test/team-roles.test.mjs: on My Profile the owner sees the role descriptions, adds a new account as sales representative, changes it to assistant (the API agrees), and removes it.

## Escalation

Data: none. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. One read route; the role rules are unchanged.

## Rollback

git revert 7ecf2d6.

## Remaining items

A person must already have an account; adding by email does not send an invitation (email sending is not connected).

## Verification packet

Commits: 7ecf2d6. Baseline: 5104ffc. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 5104ffc 7ecf2d6 apps/api/test/crm-roles.test.ts
scripts/repairs/webbase.sh 5104ffc 7ecf2d6 OUT apps/web/test/team-roles.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× owner builds the team and each role has its CRM rights 36ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected undefined to be 'sales_rep' // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed (1)

apps/web at 5104ffc, tests from 7ecf2d6, API at head
not ok 1 - the owner manages the team and its CRM roles on My Profile
# pass 0
# fail 1
```

Head: API at 5459450: 81 test files, 417 tests passed. Web at 5459450: 74 tests passed, 0 failed. ae0a384 changes only add-to-my-site.test.mjs (verifier note of 18:29 UTC): the event is found by title in the public event list and its public page, not by its place among the first 50 events; it passes on this database.
