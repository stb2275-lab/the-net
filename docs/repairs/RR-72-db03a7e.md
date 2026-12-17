# Repair report RR-72: Feed composer: post type, audience, language, link, poll choices and scheduling

Date: 17 December 2026

## Finding

V8 feed editor (apps/web/app/portal/feed/editor.tsx and action-fields.tsx in the V8 source): the website feed composer wrote only plain members-only updates; a member could not choose a post type (announcement, success story, business opportunity, collaboration, referral request, promotion, tip, job, community, poll), post to the public website, choose Spanish, add a link, make a poll or schedule a post, though POST /v1/social/posts accepted all of these

## Status

READY FOR VERIFICATION

## Commits

db03a7e

## Baseline commit

6944687

## Authorization

Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don't ask me for no approvals. Just keep going." Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

The feed composer has Post type (Update, Announcement, Success story, Business opportunity, Collaboration, Referral request, Promotion, Tip or lesson, Job opening, Community, Poll), Who sees it (Members, or Everyone on the public website), Category and Language (English, Spanish). Under "Add a link, poll choices or a scheduled time": an https link, six poll choice boxes (two to six used for a Poll) and a Central publish time. Buttons: Save as draft (opens My posts, Drafts), Schedule (needs a time; opens My posts, Scheduled) and Post. A poll with fewer than two choices and Schedule without a time are refused with a reason. Photo, video, product demo and introduction video types are left out because they need an upload, and uploads need a storage service that is not active.

## Root cause

The composer was written as a single text box calling the API with fixed kind text and visibility members.

## Changed files

apps/web/app/portal/feed/page.tsx; apps/web/test/feed-composer.test.mjs (new); apps/web/test/content-filter.test.mjs (button name Post).

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (3 files, 106 insertions, 10 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/web/test/feed-composer.test.mjs: a public Spanish success story with a link is published and read back from the API with kind, visibility, locale, link and status; a poll with two choices is created with both choices; a one-choice poll is refused with "at least two choices"; Schedule without a time is refused; Schedule with a Central time three days ahead at 9:30 AM opens My posts, Scheduled, and the API reads it back as scheduled for that Central time (the test then deletes it). content-filter.test.mjs still passes with the renamed Post button.

## Escalation

None. No data or contract change. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. The page sends fields the API already validates; public posts still pass the public-publishing pause control and the content filter.

## Rollback

git revert db03a7e.

## Remaining items

Photo and video posts on the website wait for a storage service (outside service).

## Verification packet

Commits: db03a7e. Baseline: 6944687. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/webbase.sh 6944687 db03a7e <out file> apps/web/test/feed-composer.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
API not changed.

Web at 6944687:
apps/web at 6944687, tests from db03a7e, API at head
not ok 1 - post types, audience, link, poll and schedule from the feed composer
# pass 0
# fail 1
```

Head: API not changed since 1824fe0 (73 test files, 406 tests passed). Web at db03a7e with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 and LOGIN_LIMIT_PER_15_MIN=60 on the API host and the API restarted first: 67 tests, 66 passed, 1 failed (daily-dashboard: the CRM page body matched /404/ inside a test contact number stamp; fixed in the test at 948c020, which then passes; YouTube embed host blocked by this container, as before).
