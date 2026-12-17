# Repair report RR-71: CRM contact page: details and permissions, activity log, follow-up tasks, timeline, deals and referrals

Date: 17 December 2026

## Finding

V8 CRM contact page (apps/web/app/portal/crm/contact.tsx in the V8 source): the website CRM listed contacts but had no page for one contact, so a member could not see what was logged with a contact, log a call or note, set a follow-up task for that contact, or change a contact's details and permissions after saving it; GET /v1/crm/:biz/contacts/:id already returned the timeline, tasks, deals and referrals

## Status

READY FOR VERIFICATION

## Commits

9adbddc

## Baseline commit

009f0cf

## Authorization

Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don't ask me for no approvals. Just keep going." Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Each contact name on CRM, Contacts and deals links to /portal/crm?contact=<id>. That page shows the name, company, title, email, phone and tags; a form saves first and last name, email, phone, job title, email permission, text permission and Do not contact (PATCH, unchecked boxes sent as false); Log an activity (note, call, meeting, email, text, social, event, quote, reply) adds to the timeline; Follow-up task adds a task for the contact with an optional Central due time; the contact's tasks show with Done; the contact's deals and referrals show. An incomplete contact id says the link is not complete.

## Root cause

The website CRM was built as one list page; the single-contact route existed in the API with no page using it.

## Changed files

apps/web/app/portal/crm/contact.tsx (new); apps/web/app/portal/crm/page.tsx; apps/web/test/crm-contact.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (3 files, 124 insertions, 2 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/crm-contact.test.mjs: a contact with a deal is found by search and opened from its name; the deal shows; job title, email permission off and text permission on are saved and read back from the API with the last name unchanged; a logged call shows on the timeline; a follow-up task is added and marked done (API reads status done); an incomplete id shows the not-complete message.

## Escalation

None. No data or contract change. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. A page over existing routes and row security.

## Rollback

git revert 9adbddc.

## Remaining items

None.

## Verification packet

Commits: 9adbddc. Baseline: 009f0cf. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/webbase.sh 009f0cf 9adbddc <out file> apps/web/test/crm-contact.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
API not changed.

Web at 009f0cf:
apps/web at 009f0cf, tests from 9adbddc, API at head
not ok 1 - a contact page edits details, logs activity and works its tasks
# pass 0
# fail 1
```

Head: API not changed since 1824fe0 (73 test files, 406 tests passed). Web at 1824fe0 with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 and LOGIN_LIMIT_PER_15_MIN=60 on the API host and the API restarted first: 65 tests, 65 passed, 0 failed; at 9adbddc the new crm-contact test and the CRM, crawl and guest inquiry web tests: 12 passed, 0 failed (YouTube embed host blocked by this container, as before).
