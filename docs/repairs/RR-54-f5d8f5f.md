# Repair report RR-54: Objectionable content filter on posts and comments: block terms refused, review terms held for moderators, terms list and removal

Date: 17 December 2026

## Finding

App store review requirement for user-generated content (Apple App Review Guideline 1.2, filtering objectionable material), found by the mobile app thread; posts and comments did not pass through the prohibited terms check that storefront listings use

## Status

READY FOR VERIFICATION

## Commits

f5d8f5f

## Baseline commit

9701216

## Authorization

Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don't ask me for no approvals. Just keep going." Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Post bodies and poll options (new posts and edits) and comments (new and edited) are checked against prohibited_terms with whole-word matching, as listings are. A block term refuses the request with 400 prohibited_content and the message "This text contains words that are not allowed on THE NET. Edit it and try again."; nothing is saved. A review term on a post being published or scheduled, or on a comment, saves the item as removed (out of the feed, the post page and the comment list), opens a moderation report under the author with the matched terms, sends the author "Your post is waiting for review" or "Your comment is waiting for review", and returns status held_for_review. A draft is not held until it is published. The author cannot republish a held post by editing it. A moderator restore from the existing queue publishes the item (posts keep or receive a published time). Moderators (products.moderate) can list terms (GET /v1/listings/moderation/prohibited-terms) and remove one (DELETE with the term); members get 403. On the website feed, a refused post shows the reason and a held post shows a waiting-for-review notice.

## Root cause

prohibitedCheck lived inside listings.ts and was called only when a listing was submitted. social.ts saved post and comment text without any check. There was no way to see or remove a term.

## Changed files

apps/api/src/lib/prohibited.ts (new: prohibitedCheck moved from listings.ts, screenText, holdForReview); apps/api/src/routes/v1/listings.ts (import, GET and DELETE terms); apps/api/src/routes/v1/social.ts (POST and PUT posts, POST comments, PATCH comments); apps/api/src/routes/v1/moderation.ts (post restore sets published_at when empty); apps/web/app/portal/feed/page.tsx (refused and held notices); apps/api/test/content-filter.test.ts (new); apps/web/test/content-filter.test.mjs (new)

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (7 files, 229 insertions, 15 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/content-filter.test.ts: "refuses a post or comment with a block term and saves nothing"; "holds a post with a review term out of the feed until a moderator restores it"; "a draft with a review term stays a draft, and is held when it is published"; "moderators list and remove terms; members cannot"; "holds a comment with a review term, new or edited, and a restore shows it". apps/web/test/content-filter.test.mjs: in the portal feed a block term shows the refusal and a review term shows the waiting-for-review notice, neither post appears in the feed, and the queue has the held post.

## Escalation

No migration. Contract: POST /v1/social/posts and PUT /v1/social/posts/:id may now return 400 prohibited_content or status held_for_review; POST /v1/social/posts/:id/comments now returns status (published or held_for_review); PATCH /v1/social/comments/:id may return held_for_review; new GET and DELETE /v1/listings/moderation/prohibited-terms. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Held items use the existing removed status and the existing moderator restore. The list of terms is empty until moderators add terms.

## Rollback

git revert f5d8f5f.

## Remaining items

The filter matches the terms moderators add; no outside classifier is used. Messages and event descriptions are not screened by this change.

## Verification packet

Commits: f5d8f5f. Baseline: 9701216. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 9701216 f5d8f5f apps/api/test/content-filter.test.ts; webbase.sh 9701216 f5d8f5f with apps/web/test/content-filter.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× refuses a post or comment with a block term and saves nothing 16ms
     × holds a post with a review term out of the feed until a moderator restores it 8ms
     × a draft with a review term stays a draft, and is held when it is published 12ms
     × moderators list and remove terms; members cannot 8ms
     × holds a comment with a review term, new or edited, and a restore shows it 14ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 5 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 201 to be 400 // Object.is equality
AssertionError: expected 'published' to be 'held_for_review' // Object.is equality
AssertionError: expected 'published' to be 'held_for_review' // Object.is equality
TypeError: undefined is not iterable (cannot read property Symbol(Symbol.iterator))
AssertionError: expected undefined to be 'held_for_review' // Object.is equality
 Test Files  1 failed (1)
      Tests  5 failed (5)
--- web ---
apps/web at 9701216, tests from HEAD, API at head
not ok 1 - the feed refuses a block term and holds a review term for moderators
# pass 0
# fail 1
```

Head: API at f5d8f5f: 60 test files, 377 tests, 376 passed; the one failure (grants-complete.test.ts scanner timing, 11 ms) passed when run alone. Web at f5d8f5f with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 51 tests, 51 passed, 0 failed (LOGIN_LIMIT_PER_15_MIN=60 on the API host) (YouTube embed host blocked by this container, as before).
