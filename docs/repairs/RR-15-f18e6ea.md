# Repair report RR-15: Every page built, no page not found

Date: 16 December 2026

## Finding

W-31

## Status

READY FOR VERIFICATION

## Commits

f18e6ea

## Baseline commit

f8ad212

## Authorization

Coordinator relay at 16:00:27 UTC on 16 December 2026 with Steven's messages attached: he is seeing page not found pages and every page must be fully built out.

## Expected behavior and source

Every link reached from the public pages and the portal opens a built page. Matrix row W-31.

## Root cause

A crawl of 169 pages found one dead page (/like-this) and tab links that doubled the query string when the page address already had one (for example /portal/agents?x=1?tab=agents).

## Changed files

apps/web/app/like-this/page.tsx; apps/web/components/portal/Kit.tsx (tab links join with & when the address has ?); apps/web/test/pages-signup-office.test.mjs (test 3, the crawl)

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (part of f18e6ea). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/pages-signup-office.test.mjs test 3, every link reached from the public pages and the portal opens a built page

## Escalation

None.

## Risk

None identified.

## Rollback

git revert of the W-31 files in f18e6ea.

## Remaining items

The mobile app has no screens yet, so it has no routes to check.

## Verification packet

Commits: f18e6ea. Baseline: f8ad212. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
webbase.sh f8ad212 f18e6ea with apps/web/test/pages-signup-office.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
apps/web at f8ad212, tests from f18e6ea, API at head
not ok 3 - every link reached from the public pages and the portal opens a built page
  error: 'doubled query string /portal/agents?x=1?tab=agents on /portal/agents'
  expected: true
  actual: false
# pass 0
# fail 3
```

Head: API at 1b15b4f: Test Files  33 passed (33)       Tests  239 passed (239). Web at 1b15b4f with ADMIN_CRED set and the API restarted first: # tests 22 # pass 22 # fail 0.
