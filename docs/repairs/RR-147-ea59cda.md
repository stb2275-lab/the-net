# Repair report RR-147: Public search

Date: 18 December 2026

## Finding

S25-0204 public search by business name, industry, location, hashtag, product and service

## Status

READY FOR VERIFICATION

## Commits

ea59cda, 0a2c453

## Baseline commit

77d0d5a

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Coordinator keep-alive note, 18 December 2026 14:37 UTC: move straight on to the next unfinished item.

## Expected behavior and source

A public Search page (/search), linked from the site footer and sitemap (0a2c453 took it back out of the top bar, which must fit on one line at 1440px), with one box for what you need, a City or area box and an industry list. A word or phrase searches member businesses (name, services, story, by the existing directory search), published products and services, and public posts. A search that starts with # searches public posts by that hashtag, and the hashtags found are links. A city or area, or an industry, narrows member businesses (city or service area, industry and its sub-industries); with either set the page covers businesses only, as the product and post searches have no location. Only listed active members, published items and posts published for everyone are shown, through the existing public API routes (GET /v1/businesses, /v1/listings, /v1/social/feed). The member directory (/members) gets a City or area box that is kept with the industry chips. The public feed (/feed) shows each post's hashtags as links and takes ?tag= to list the posts with that hashtag.

## Root cause

The API already searched by name, industry, city, hashtag and product, but the public website had no single search, no location box in the directory and no way to open posts by hashtag.

## Changed files

apps/web/app/search/page.tsx (new); apps/web/app/members/page.tsx; apps/web/app/feed/page.tsx; apps/web/components/Footer.tsx; apps/web/app/sitemap.ts; apps/web/test/public-search.test.mjs. No API or database change.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (6 files, 176 insertions, 9 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/public-search.test.mjs: a new listed member business with a unique name and city, a published service and a public post with a unique hashtag. A visitor opens Search from the site footer and finds the business by name (one result); by its city (business with its city, no products section); the service by a word of its name (with Service, category and business); the post by #hashtag (Posts tagged, one post, no products section); on the public feed the post's hashtag link opens ?tag= with one post; the member directory finds the business by city and keeps the city in the box.

## Escalation

Website pages only. No database, API, outside service or data change. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. New public page and small additions to two public pages; they read only what the public API already returns.

## Rollback

git revert 0a2c453 ea59cda.

## Remaining items

Product and post searches have no location filter (the API keeps no location on them); a location or industry search covers member businesses.

## Verification packet

Commits: ea59cda, 0a2c453. Baseline: 77d0d5a. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/webbase.sh 77d0d5a 0a2c453 OUT apps/web/test/public-search.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
apps/web at 77d0d5a, tests from 0a2c453, API at head
not ok 1 - public search: businesses by name and location, products and services, posts by hashtag
# pass 0
# fail 1
```

Head: At 4db9eca: API 570 of 570, web 126 of 126 in the full run (API restarted before it). RR-150 (66eb089, API only) adds one check to event-partners.test.ts, which passes 8 of 8. In the first full run at ea59cda, two web checks failed and led to 0a2c453 (Search link made the top bar wrap at 1440px) and RR-148 (deal totals past 500 deals); that run then stopped at the 1,700 second limit with no further output, and the remaining files passed when run alone. Type checks clean.
