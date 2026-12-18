# Repair report RR-115: Grant document scanner exit code

Date: 18 December 2026

## Finding

Full-run failure in apps/api/test/grants-complete.test.ts "fails closed when a scanner is required and missing" (seen in full runs since RR-46; passed alone)

## Status

READY FOR VERIFICATION

## Commits

debeef5

## Baseline commit

d205f80

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

A document scanner command decides by its exit code: 0 passes the file, anything else rejects it (422 scanner_rejected). A scanner that exits before reading the whole file must still be judged by its exit code. Only a scanner that cannot start, times out or is set up wrong is unavailable (503).

## Root cause

lib/grant-scanner.ts rejected the scan on any error writing the file to the scanner. A scanner that exits without reading all of its input (as /bin/true does) closes the pipe, and the EPIPE write error could arrive before the exit code, so a passing scan was reported as scanner_unavailable. Under the load of a full run this happened often enough to fail the test.

## Changed files

apps/api/src/lib/grant-scanner.ts (an EPIPE on the scanner input is ignored; other input errors still fail); apps/api/test/grants-complete.test.ts (new test).

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (2 files, 7 insertions, 1 deletion). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/grants-complete.test.ts new test "trusts the exit code when a scanner exits before reading the whole file (RR-115)": a 4 MB file scanned five times with /bin/true passes each time, and /bin/false still gets 422 scanner_rejected. The existing scanner test is unchanged.

## Escalation

None. Nothing published or deployed.

## Risk

Low. Only the closed-pipe case changes; exit codes and timeouts decide as before.

## Rollback

git revert debeef5.

## Remaining items

None.

## Verification packet

Commits: debeef5. Baseline: d205f80. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh d205f80 debeef5 apps/api/test/grants-complete.test.ts
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× trusts the exit code when a scanner exits before reading the whole file (RR-115) 15ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
Error: The document scanner is unavailable. The file was not saved.
 Test Files  1 failed (1)
      Tests  1 failed | 15 passed (16)
```

Head: API at dd33621: 109 test files, 490 of 490 in the full run. Web at dd33621: 98 of 98 in the full run (at d205f80 96 of 98: crm-contact.test.mjs met two fields labeled Kind and matchmaker-crm.test.mjs met the appointments test contact; both fixed in dd33621). Type check (npx tsc --noEmit -p . in apps/api and apps/web) clean.
