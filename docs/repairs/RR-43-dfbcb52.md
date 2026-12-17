# Repair report RR-43: Industry intelligence for administrators: activity by industry, referrals between industries, collaboration, underrepresented industries and growth recommendations

Date: 17 December 2026

## Finding

EI-19

## Status

READY FOR VERIFICATION

## Commits

dfbcb52

## Baseline commit

4fe57fd

## Authorization

EIE specification EIE-0287 to EIE-0304 (industry-specific economic intelligence reporting for administrators across all industries: active businesses, business generated, confirmed contracts, collected revenue, referrals between industries, average transaction value, opportunity pipeline, industry growth, industry retention, event participation, government contract awards, grant awards; industries with strong collaboration opportunities; underrepresented industries; geographic and industry growth recommendations; monthly industry reports for authorized industry leaders), kept to Steven's 17 December 2026 direction that revenue is what members report, added up as entered, with no contract or collection tracking (04:07:34 and 04:18:38 UTC). Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Admin console tab Industry intelligence for people who hold finance.read. Period links (today to lifetime) and a custom date range, Central time. Totals: active member businesses (and those with no industry given), reported revenue and reports, referrals, government contract and grant awards. A table by primary industry: active businesses, businesses that joined in the period, growth (joined over those in membership at the start), retention (in membership at the start less those that ended during the period, over those at the start; Not available when none), reported revenue counted under the reporting business's industry, average transaction value (Not available with no reports), referrals sent and received, open CRM opportunities and value, confirmed event registrations by people active in member businesses, government contract awards and grant awards recorded as awarded. Confirmed contracts and collected revenue by industry are stated as not tracked. Referrals between industries (from and to). Collaboration: pairs of different industries ranked by referrals plus revenue reports exchanged. Underrepresented industries: two or fewer active member businesses. Recommendations drawn from the records, each with its evidence: invite more businesses in underrepresented industries that receive referrals, or the first one where none exists; hold events in the cities with the most members; grow membership in cities with one member. Active members by city. CSV of the table. Monthly industry reports to named industry leaders already exist (RR-37) and the tab links to them. Members cannot read any of it; all figures are totals.

## Root cause

No industry view existed for administrators; the older Economic Intelligence Center used contract and confirmation figures Steven removed.

## Changed files

packages/db/migrations/0051_industry_intelligence.up.sql and .down.sql; apps/api/src/lib/industry-intelligence.ts; apps/api/src/routes/v1/industry-intelligence.ts; apps/api/src/routes/index.ts; apps/web/app/portal/admin/page.tsx; apps/web/app/api/industry-intelligence/route.ts; apps/api/test/industry-intelligence.test.ts; apps/web/test/industry-intelligence.test.mjs

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (9 files, 305 insertions, 1 deletion). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/industry-intelligence.test.ts (3 tests: 403 for an administrator without finance.read and for a member, on the report and the CSV; exact figures for two industries no other test business uses, with three businesses, revenue reports, referrals and a government award in 2003: active, revenue, average, referrals sent and received, awards, referral pairs, collaboration pair, underrepresented entry, recommendation with its evidence, not-tracked list, zero and Not available in an empty range; CSV row values). apps/web/test/industry-intelligence.test.mjs (tab opens on This month, Lifetime shows one row per industry with activity matching the API, first row name and active count, recommendations and not-tracked text, custom range with no activity, CSV header, 401 without a session).

## Escalation

Data and contract: 0051 adds the security definer function app.industry_intelligence(from, to), which refuses callers without finance.read and returns totals only; routes GET /v1/industry-intelligence and /v1/industry-intelligence/csv. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Read only.

## Rollback

git revert dfbcb52, then run 0051 down.

## Remaining items

Confirmed contracts and collected revenue by industry are not tracked, by Steven's direction. Event participation counts registrations, not check-ins. The member app has its own version (R-45) to compare.

## Verification packet

Commits: dfbcb52. Baseline: 4fe57fd. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 4fe57fd dfbcb52 apps/api/test/industry-intelligence.test.ts; webbase.sh 4fe57fd dfbcb52 with apps/web/test/industry-intelligence.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× is for finance.read holders only 11ms
     × reports each industry's businesses, revenue, average, referrals, awards, and the pairs and recommendations 8ms
     × downloads the table as CSV 3ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected undefined to match object { Object (from, to) }
AssertionError: expected 404 to be 200 // Object.is equality
 Test Files  1 failed (1)
      Tests  3 failed (3)
--- web ---
apps/web at 4fe57fd, tests from dfbcb52, API at head
not ok 1 - administrators read industry intelligence by period and download it
# pass 0
# fail 1
```

Head: API at dfbcb52: 51 test files, 329 tests passed. Web at dfbcb52 with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 42 tests, 42 passed, 0 failed (LOGIN_LIMIT_PER_15_MIN=60 on the API host) (YouTube embed host blocked by this container, as before).
