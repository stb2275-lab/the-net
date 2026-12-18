# Repair report RR-97: Industry communities

Date: 17 December 2026

## Finding

PROMPT 15 industry communities: S25-0509 "Create dedicated industry communities within THE NET."; S25-0510 "Allow administrators to create unlimited industry groups."; S25-0512 to 0516, 0521 to 0523 "Each industry community must have:" industry-specific social feed, business directory, member introductions, industry events, business opportunities, group messaging, referral exchange, industry sponsors; S25-0525 "Provide industry moderators and administrative oversight." (all Not built or Partly built)

## Status

READY FOR VERIFICATION

## Commits

a8d5de1, 1021212

## Baseline commit

4dabd7a

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

Migration 0085 adds industry communities (one association, unique slug, name, description, active or archived) tied to one or more catalog industries, with moderators, members and sponsors. An administrator with communities.manage creates as many as needed at /portal/communities; each gets its own invite-only messaging room with the administrator as host. Members join or leave one or many communities from the list; joining also joins the room. Each community page at /portal/communities/<slug> shows the industry feed (member posts tagged with any of its industries), the business directory for those industries with Introduce and Refer links and what each business wants referred, upcoming events for those industries, open exchange posts and jobs for those industries, the community sponsors, moderators and people. Administrators name moderators (people on an active listed business team, who also become members) and sponsors (current sponsors only), change status and industries, and archive; moderators remove members. Archived communities are hidden from members. Every action is audited.

## Root cause

Industries existed as a catalog, a feed filter and collaboration rooms, but there was no community a member could join with its own feed, directory, events, opportunities, messaging, sponsors and moderators.

## Changed files

packages/db/migrations/0085_industry_communities.up.sql and .down.sql; apps/api/src/routes/v1/communities.ts; apps/api/src/routes/index.ts; apps/web/app/portal/communities/page.tsx; apps/web/app/portal/communities/[slug]/page.tsx; apps/web/components/portal/SideNav.tsx; apps/api/test/industry-communities.test.ts; apps/web/test/industry-communities.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (9 files, 616 insertions, 1 deletion). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/industry-communities.test.ts (5 tests): administrators create communities over catalog industries and members get 403; members join one or many communities and their rooms, and leave; the community page gathers the feed post, directory business, event and barter opportunity for its industry and leaves out other industries; administrators name a moderator and a current sponsor (a non-sponsor gets 400), and a moderator removes a member; archiving hides the community from members. apps/web/test/industry-communities.test.mjs: an administrator creates a community; a member joins, sees the directory and the group messages link, and is named moderator.

## Escalation

None. Migration 0085 adds tables and functions only; no record changed or removed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. New pages and tables; existing feed, directory and rooms unchanged. 1021212 changed only the API test (its sample opportunity is now a barter post closed after the check, so it no longer moves network.test counts).

## Rollback

Migration 0085 down, then git revert 1021212 a8d5de1.

## Remaining items

S25-0517 and 0518 (industry bids and grants) and S25-0526, 0528 and 0529 come next.

## Verification packet

Commits: a8d5de1, 1021212. Baseline: 4dabd7a. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 4dabd7a 1021212 apps/api/test/industry-communities.test.ts
scripts/repairs/webbase.sh 4dabd7a 1021212 OUT apps/web/test/industry-communities.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× administrators create communities over catalog industries; others cannot 14ms
     × members join one or many communities and their messaging rooms, and can leave 4ms
     × the community page gathers the industry feed, directory, events and opportunities 12ms
     × administrators name moderators and current sponsors; a moderator can remove a member 2ms
     × archiving hides a community from members 2ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 5 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected { …(3) } to deeply equal { ok: true, joined: true }
TypeError: Cannot read properties of undefined (reading 'map')
AssertionError: expected 404 to be 400 // Object.is equality
AssertionError: expected 404 to be 200 // Object.is equality
 Test Files  1 failed (1)
      Tests  5 failed (5)

apps/web at 4dabd7a, tests from 1021212, API at head
not ok 1 - an administrator creates an industry community; a member joins it, sees its directory and group messages, and is named moderator
# pass 0
# fail 1
```

Head: API at 37aa8e4: 95 test files, 449 tests passed (446 of 446 at 1021212, plus the 3 RR-98 tests). Web at 37aa8e4: 85 of 87 in the full run; the two failures (team-roles and texas-businesses, untouched) were 429 rate_limited on registration late in the run and pass 2 of 2 alone after an API restart. Web at 1021212: 86 of 86 in the full run. Type check (npx tsc --noEmit -p . in apps/api) clean.
