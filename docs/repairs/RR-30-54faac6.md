# Repair report RR-30: Portfolio and completed projects on member pages

Date: 17 December 2026

## Finding

B-09

## Status

READY FOR VERIFICATION

## Commits

54faac6

## Baseline commit

57a65a3

## Authorization

Source C21 03 (21-prompt community spec, prompt 03, member business profile with portfolio and completed projects); audit Section 15 lists B-09 as not built. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Owners and managers add, change and remove completed projects on My Profile with title, summary, completion date, city, client name, link and order. Visibility is Everyone, Members only or Only my business, enforced by row level security. A client is named only when the business records the client agreed. Links must be https. Projects show on the public member page in a Portfolio and completed projects section, public ones to everyone once the page is published and the business is in standing, members-only ones to active members, private ones never. Up to 60 projects per business. Matrix row B-09 (status left to the verifier).

## Root cause

The member page had no portfolio or projects store.

## Changed files

packages/db/migrations/0040_portfolio_projects.up.sql and .down.sql; apps/api/src/routes/v1/pages.ts; apps/web/app/portal/profile/page.tsx; apps/web/app/m/[slug]/page.tsx; apps/api/test/portfolio.test.ts; apps/web/test/portfolio.test.mjs

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (7 files, 245 insertions, 3 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/portfolio.test.ts (4 tests); apps/web/test/portfolio.test.mjs (adds a public and a private project in the browser, checks the public page, removes both; publishes the preview page for the test and puts it back)

## Escalation

Data and contract: 0040 (business_projects), GET, POST, PUT, DELETE /v1/pages/:businessId/projects, projects on the page payload. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Private projects are kept out by the read policy, not only on screen. A client name without consent is refused by a table check.

## Rollback

git revert 54faac6, then run 0040 down.

## Remaining items

Project photos are not part of this change; projects carry a link. The member app thread has been told the design so the app can match it.

## Verification packet

Commits: 54faac6. Baseline: 57a65a3. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 57a65a3 54faac6 apps/api/test/portfolio.test.ts; webbase.sh 57a65a3 54faac6 with apps/web/test/portfolio.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× owners add projects; others cannot; a client is named only with consent 9ms
     × after publishing, visitors see public projects, members also see members-only ones, and private ones stay with the business 25ms
     × owners change and remove projects 4ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
TypeError: Cannot read properties of undefined (reading 'map')
AssertionError: expected 404 to be 200 // Object.is equality
 Test Files  1 failed (1)
      Tests  3 failed | 1 passed (4)
--- web ---
apps/web at 57a65a3, tests from 54faac6, API at head
not ok 1 - a member adds a portfolio project that shows on the public page; private projects stay private
# pass 0
# fail 1
```

Head: API at 86a0c28: 39 test files, 276 tests passed. Web at 86a0c28 with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 32 tests, 32 passed, 0 failed.
