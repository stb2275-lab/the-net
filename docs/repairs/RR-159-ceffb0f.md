# Repair report RR-159: Event attendance in the host CRM

Date: 18 December 2026

## Finding

C21-0204 integrate attendance and engagement information into the CRM

## Status

READY FOR VERIFICATION

## Commits

ceffb0f

## Baseline commit

1a59984

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Coordinator keep-alive note, 18 December 2026 18:14 UTC: move straight on to the next unfinished website item.

## Expected behavior and source

When the host checks in a registrant who agreed to follow-up, the host business's CRM contact for that person gets an event activity: Attended <event title> on <Central date>. This is the contact made when they registered (app.registration_lead, RR-75), or a new one if none exists. Registrants who did not agree to follow-up get no CRM record. The host business's own people are skipped, as at registration. A second check-in adds nothing. The CRM contact page already lists activities, so the record shows there.

## Root cause

Registration already became a CRM lead with a Registered for activity, but check-in only set checked_in_at and awarded points, so the CRM never showed who actually attended.

## Changed files

packages/db/migrations/0129_attendance_crm.up.sql and .down.sql (definer trigger app.attendance_crm after update of checked_in_at on event_registrations); apps/api/test/attendance-crm.test.ts. No route or website change.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (3 files, 75 insertions, 0 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/attendance-crm.test.ts (2): a member registers with follow-up consent (Registered for record), the host checks them in through the ticket code, and a second scan answers already checked in. The contact then has exactly the Registered record plus Attended <title> on <Month D, YYYY>, it stays one contact, and the host's GET of the contact shows it. A member without consent gets no records after check-in, and the host's own registration, checked in, adds none.

## Escalation

Development database change (migration 0129: one function and one trigger). Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. One insert per first check-in, only with follow-up consent.

## Rollback

git revert ceffb0f, then migrate down 0129.

## Remaining items

None. Registration and attendance both reach the host CRM now.

## Verification packet

Commits: ceffb0f. Baseline: 1a59984. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 1a59984 ceffb0f apps/api/test/attendance-crm.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× a checked-in registrant who agreed to follow-up gets an attended record on their CRM contact, once 57ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected [ Array(1) ] to have a length of 2 but got 1
 Test Files  1 failed (1)
      Tests  1 failed | 1 passed (2)
```

Head: At ceffb0f: API 588 of 588 and website 131 of 131 in the full runs. The new API test fails at the base 1a59984 (its no-consent check passes there, as expected). Type checks clean.
