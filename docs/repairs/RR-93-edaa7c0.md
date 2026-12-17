# Repair report RR-93: Share Scoreboard on the public website with a plain explanation

Date: 17 December 2026

## Finding

Steven, 17 December 2026 20:42:41 UTC: "it has to make sense inside the portal that's what's being done", and 20:43:56 UTC: "I think the scoreboard should be outside the portal of the individuals, don't you? So it's seen by everybody on the website."

## Status

READY FOR VERIFICATION

## Commits

edaa7c0

## Baseline commit

fbc359d

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Steven 17 December 2026 20:43:56 UTC as quoted.

## Expected behavior and source

GET /v1/spotlight/scoreboard/public, no sign-in, rate limited 60 a minute: listed member businesses of the network for the month, ranked by shares given (ties by members featured, then name), each with name, page slug, shares given, members featured and shares received; no post links, reach or ids. Website /scoreboard shows "What a share is and how the ranking works" and the ranking with links to member pages and a button to record a share in the portal; Scoreboard is in the top menu, the footer and the sitemap. The portal Share Scoreboard shows the same explanation and links to the public page. The top bar spacing between 961 and 1360 pixels was tightened so the extra menu item keeps it on one line.

## Root cause

The scoreboard existed only inside the member portal and did not say what a share is or how the ranking works.

## Changed files

apps/api/src/routes/v1/spotlight.ts; apps/web/app/scoreboard/page.tsx; apps/web/components/ShareExplained.tsx; apps/web/app/portal/scoreboard/page.tsx; apps/web/components/Header.tsx; apps/web/components/Footer.tsx; apps/web/app/sitemap.ts; apps/web/app/globals.css; apps/api/test/public-scoreboard.test.ts; apps/web/test/public-scoreboard.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (10 files, 138 insertions, 4 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/public-scoreboard.test.ts: two shares by a new member show it with given 2, members featured 1, received 0 and only the five public fields; a business without a membership is left out; the featured business with no shares given is not listed; order by shares given. apps/web/test/public-scoreboard.test.mjs: a visitor follows Scoreboard in the top menu to /scoreboard, sees the explanation, as many rows as the API, the first leader first, and the portal button; the portal page shows the explanation and the link to the public page. apps/web/test/sidebar-referral.test.mjs (existing) passes: the top bar stays on one line at 1440, 1280, 1100, 1024 and 961 pixels.

## Escalation

None; no data change. Publishing the website still waits for Steven. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Business names and counts of listed members become visible to visitors, as the member directory already shows the names.

## Rollback

git revert edaa7c0.

## Remaining items

None known.

## Verification packet

Commits: edaa7c0. Baseline: fbc359d. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh fbc359d edaa7c0 apps/api/test/public-scoreboard.test.ts
scripts/repairs/webbase.sh fbc359d edaa7c0 OUT apps/web/test/public-scoreboard.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× ranks listed members by shares given, for visitors, without links, reach or ids 181ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 200 // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed (1)

apps/web at fbc359d, tests from edaa7c0, API at head
not ok 1 - visitors open the Share Scoreboard from the menu and see the ranking with its explanation
# pass 0
# fail 1
```

Head: API at edaa7c0: 90 test files, 436 tests passed. Web at edaa7c0: 83 of 83 passed. RR-90 alone at f29f5c9: web 80 of 80, API 432 of 432. Type check (npx tsc --noEmit -p . in apps/api) clean.
