# Repair report RR-14: Member sign up seen as soon as the home page opens

Date: 16 December 2026

## Finding

W-30

## Status

READY FOR VERIFICATION

## Commits

f18e6ea

## Baseline commit

f8ad212

## Authorization

Steven, 16 December 2026 16:09:34 UTC: "on home page member sign up needs to be seen soon as they see the page".

## Expected behavior and source

Signed-out visitors see the member sign up form in the home page hero without scrolling, and a Join button in the top bar on phones. Matrix row W-30.

## Root cause

The hero had only an Apply for membership link; the form was on /join.

## Changed files

apps/web/app/HeroJoin.tsx; apps/web/app/page.tsx; apps/web/app/globals.css (hero-join rules); apps/web/components/Header.tsx (bar-join); apps/web/test/pages-signup-office.test.mjs (test 1)

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (part of f18e6ea). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/pages-signup-office.test.mjs test 1, the home page opens with the member sign up form in the hero

## Escalation

None. Web layout only.

## Risk

None identified.

## Rollback

git revert of the W-30 files in f18e6ea. No migration.

## Remaining items

None.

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
not ok 1 - the home page opens with the member sign up form in the hero
    The input did not match the regular expression /Member sign up/. Input:
  expected:
  actual: 'class="dark hero hero-event"><div class="wrap"><div class="hero-copy"><div><div class="eyebrow">Dallas–Fort Worth</div><h1>Where Dallas–Fort Worth business is <em>seen, referred</em> and recorded.</h1></div><d
```

Head: API at 1b15b4f: Test Files  33 passed (33)       Tests  239 passed (239). Web at 1b15b4f with ADMIN_CRED set and the API restarted first: # tests 22 # pass 22 # fail 0.
