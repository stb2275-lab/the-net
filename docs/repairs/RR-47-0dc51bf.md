# Repair report RR-47: Grant agent: AI-use values Unknown, Allowed, Restricted, Prohibited as in the package, and narrative drafting held while evidence conflicts

Date: 17 December 2026

## Finding

Grant agent AI-use values and conflicting evidence hold (Grant Agent V4 package)

## Status

READY FOR VERIFICATION

## Commits

0dc51bf

## Baseline commit

d921c05

## Authorization

Steven, 17 December 2026 06:46:38 UTC, with Grant_Agent_V4_Embedded_Complete_Engineering.zip: "build your grant agent out with this." 06:48:30 UTC: "You can go through your checks, but don't ask me for any permissions. Just keep going." The member app thread reported at 07:48 UTC that the app keeps the package values (model.mjs aiPermission choice Unknown|Allowed|Restricted|Prohibited) and holds drafting on conflicting evidence. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

The AI-use rule offers exactly the package values: not yet confirmed (unknown), allowed, restricted (follow the notice conditions, such as disclosure) and prohibited; disclosure_required is no longer accepted and existing rows move to restricted. Narrative stages 7 to 22 are held with a plain message while any evidence claim on the project is conflicting, and open again once it is resolved.

## Root cause

RR-45 used disclosure required in place of the package value Restricted, and the RR-46 drafting hold did not look at the evidence ledger.

## Changed files

packages/db/migrations/0055_grant_ai_policy_restricted.up.sql and .down.sql; apps/api/src/lib/grants-data.ts; apps/api/src/routes/v1/grants.ts; apps/api/test/grants-complete.test.ts

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (5 files, 34 insertions, 5 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/grants-complete.test.ts, test "uses the package values Unknown, Allowed, Restricted and Prohibited, and holds drafting while evidence conflicts" (reference values, disclosure_required refused, restricted accepted with its note, stage 8 held with conflicting evidence and written once the claim is documented).

## Escalation

Data and contract: 0055 changes the grant_projects.ai_policy check and moves disclosure_required rows to restricted. PATCH and POST /v1/grants/projects accept restricted in place of disclosure_required. PUT /projects/:id/stages/:n answers 409 drafting_held while evidence conflicts. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low.

## Rollback

git revert 0dc51bf, then run 0055 down.

## Remaining items

The app additionally holds drafting until the AI rule is Allowed and a verified evidence record is selected because its writing agent runs; the website has no writing agent (no provider key), so that hold does not apply here.

## Verification packet

Commits: 0dc51bf. Baseline: d921c05. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh d921c05 0dc51bf apps/api/test/grants-complete.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× uses the package values Unknown, Allowed, Restricted and Prohibited, and holds drafting while evidence conflicts 9ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected [ 'unknown', 'allowed', …(2) ] to deeply equal [ 'unknown', 'allowed', …(2) ]
 Test Files  1 failed (1)
      Tests  1 failed | 12 passed (13)
```

Head: API at 0dc51bf: 55 test files, 357 tests passed. Web at 54d9af4 (full run), and at 0dc51bf grant-agent-registers and grant-agent-complete pass with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 45 tests, 45 passed, 0 failed (LOGIN_LIMIT_PER_15_MIN=60 on the API host) (YouTube embed host blocked by this container, as before).
