# Repair report RR-69: Notice and email links lead to real pages (attempt 2): CRM workflow notices

Date: 17 December 2026

## Finding

Build rule 4 (every link leads to a real page), found from the mobile thread report of /portal/one-to-ones: 19 notice and email links pointed at website paths that never existed, including the password reset, email confirmation and staff invitation emails, and there was no way to ask for a password reset on the website (attempt 2)

## Status

READY FOR VERIFICATION

## Commits

be83b1b

## Baseline commit

373572c

## Authorization

Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don't ask me for no approvals. Just keep going." Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Re-audit thread, 17 December 2026 16:33 UTC: attempt 1 REJECTED at 373572c; apps/api/src/lib/workflows/engine.ts:392 sent CRM workflow notices to /crm/contacts/<id>, which the website does not have; the link scan only read a literal written directly after "link:", so a literal inside a ternary was skipped; 0070 did not rewrite /crm/contacts/<id>.

## Expected behavior and source

A CRM workflow "notify" step links to the CRM page searched for the enrolled contact (/portal/crm?q=<email>, or the contact name when there is no email, or /portal/crm when there is no contact). Notices already sent with /crm/contacts/<id> are rewritten the same way by migration 0071, falling back to /portal/crm when the contact no longer exists. The link scan reads the whole expression after every "link:" (ternaries and fallbacks included) and checks the CRM link helper output.

## Root cause

Changed diagnosis from attempt 1: the scan pattern matched only a literal immediately after "link:", so attempt 1 never saw the ternary in the workflow notify step, and the old-link rewrite list was built from what the scan found.

## Changed files

apps/api/src/lib/workflows/engine.ts (crmLink helper, notify step link); packages/db/migrations/0071_crm_contact_links.up.sql and .down.sql; apps/api/test/notice-links.test.ts.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (4 files, 54 insertions, 3 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/notice-links.test.ts: (1) every literal in the expression after each "link:" in apps/api/src, plus crmLink output for no contact, an email with a plus sign, and a name only, has a website page; a temporary revert of the engine line makes this test fail with "/crm/contacts/x"; (2) 0070 rewrites as before; (3) 0071 rewrites /crm/contacts/<id> to /portal/crm?q=dee%2Bcrm@example.com for a contact with email, /portal/crm?q=Ana%20Ruiz for a name-only contact, and /portal/crm for an unknown id.

## Escalation

Data: 0071 updates the link column of existing notices whose link starts /crm/contacts/; its down is a no-op. Contract: the workflow notice link changes. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. One link and a notice-link rewrite.

## Rollback

git revert be83b1b (0071 down changes nothing).

## Remaining items

None for this finding.

## Verification packet

Commits: be83b1b. Baseline: 373572c. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 373572c 1824fe0 apps/api/test/notice-links.test.ts apps/api/test/my-posts.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× lists own posts by status, keeps mentions and media on a text-only edit, and removes a post 28ms
     × saved exchange posts and discussions link to the item on the right tab 27ms
     × every link in API notices and emails has a website page 6ms
     × migration 0071 points old CRM contact links at the CRM searched for that contact 46ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
TypeError: Cannot read properties of undefined (reading 'map')
AssertionError: expected '/portal/network?tab=exchange' to be '/portal/network?tab=barter&id=cb9c185…' // Object.is equality
TypeError: crmLink is not a function
Error: ENOENT: no such file or directory, open '/tmp/repair-wt2-373572c/packages/db/migrations/0071_crm_contact_links.up.sql'
 Test Files  2 failed (2)
      Tests  4 failed | 1 passed (5)
```

Head: API at 1824fe0: 73 test files, 406 tests passed. Web at 1824fe0 with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 and LOGIN_LIMIT_PER_15_MIN=60 on the API host and the API restarted first: 65 tests, 65 passed, 0 failed after canceled test events left by earlier runs in the development database were moved past the 60-event list window (YouTube embed host blocked by this container, as before).
