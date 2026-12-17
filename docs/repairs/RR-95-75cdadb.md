# Repair report RR-95: My Numbers shows where leads came from and what they became

Date: 17 December 2026

## Finding

S25-0501, PROMPT 14 My Numbers analytics dashboard: "Show the original source of each lead and attributable conversion." (Partly built: source per transaction shown; lead source not shown)

## Status

READY FOR VERIFICATION

## Commits

75cdadb

## Baseline commit

b00a3b6

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

GET /v1/revenue-reports/lead-sources (same business, period and date range as the metrics, any team role) groups the CRM contacts added inside the period by the source recorded when each was added, and gives for each source the leads, the leads with any opportunity, the leads converted (a won opportunity for that contact, at any date up to today), conversion (converted divided by leads, to one decimal) and won value (the values entered on those won opportunities), with a written definition. GET /v1/revenue-reports/metrics.csv?report=lead_sources downloads the same table. The CRM leads records now show Added, Contact, Source, Source detail, Result (Won, Open opportunity, Lost or No opportunity yet) and Won value. On the website, My Numbers adds "Where your leads came from" under the period figures, with a link to each lead and its result and a CSV download.

## Root cause

My Numbers counted CRM leads and showed the source of each, but did not group leads by source or show which leads turned into won business.

## Changed files

apps/api/src/lib/revenue-metrics.ts; apps/api/src/routes/v1/revenue-reports.ts; apps/web/app/portal/numbers/page.tsx; apps/web/app/api/revenue-metrics/route.ts; apps/api/test/lead-sources.test.ts; apps/web/test/lead-sources.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (6 files, 172 insertions, 8 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/lead-sources.test.ts, hand counts for 1 January to 31 March 2026: Event leads Ana (two won opportunities, 1,000.00 and 500.00), Ben (open) and Cy (lost) give 3 leads, 3 with an opportunity, 1 converted, 33.3 percent, 1,500.00; QR code lead Di, won 2,500.00 on 1 May, gives 1, 1, 1, 100 percent, 2,500.00; Added by hand lead Ed gives 1, 0, 0, 0 percent, 0. Leads added 31 December 2025 and 1 April 2026 are left out. The records list each lead with source, detail, result and won value; the CSV matches line for line; another member gets 403 and an unknown report 400. apps/web/test/lead-sources.test.mjs: a member adds a QR code lead and an event lead and wins a 1,200.00 opportunity for the QR lead; My Numbers shows QR code 1, 1, 1, 100%, $1,200 and Event 1, 0, 0, 0%, $0; the CSV link downloads the table; the records link shows the lead with QR code, Booth sign and Won.

## Escalation

None. No migration; no record changed or removed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Read-only figures for the business team.

## Rollback

git revert 75cdadb.

## Remaining items

S25-0500 (daily to annual periods) and S25-0505 (exportable reports) were built in RR-41 (Today, This week, This month, This quarter, This year, Lifetime, custom range, CSV downloads); the register lines still read Partly built and Not built and are offered for recount.

## Verification packet

Commits: 75cdadb. Baseline: b00a3b6. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh b00a3b6 75cdadb apps/api/test/lead-sources.test.ts
scripts/repairs/webbase.sh b00a3b6 75cdadb OUT apps/web/test/lead-sources.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× matches hand counts for January to March 2026 7ms
     × each lead shows its source, detail and result, and both download as CSV 11ms
     × only the business team can see it 2ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 200 // Object.is equality
AssertionError: expected [ 'Added', 'Contact', 'Source' ] to deeply equal [ 'Added', 'Contact', 'Source', …(3) ]
AssertionError: expected 404 to be 403 // Object.is equality
 Test Files  1 failed (1)
      Tests  3 failed (3)

apps/web at b00a3b6, tests from 75cdadb, API at head
not ok 1 - My Numbers shows where leads came from, what they became, and downloads it as CSV
# pass 0
# fail 1
```

Head: API at ab6922d: 93 test files, 441 tests passed (440 of 440 at 75cdadb, plus the RR-96 test). Web at ab6922d: 84 of 85 in the full run; the one failure (my-posts, untouched, a 30 second wait) passes 1 of 1 alone. Type check (npx tsc --noEmit -p . in apps/api and apps/web) clean.
