# Repair report RR-M10: blocked members list, find me someone like this, polls and reposts in the mobile app

Date: 17 December 2026

## Finding

These are mobile gaps, checked against the V8 Engineering Source mobile section, which Steven gave as the guide on 17 December 2026. Each one is for a feature that the shared API already serves.

1. A blocked member could not be seen or unblocked in the app. GET /v1/social/blocks (website 40ad538, names fixed at 497faea with migration 0058) had no mobile screen.
2. "Find me someone like this" (GET /v1/matchmaker/like-this) is on the website member page, feed posts and events, but the app did not have it.
3. Posts with a poll showed no options, so members could not vote (POST /v1/social/posts/:id/vote).
4. Reposts showed as an empty card with no link to the original, and members could not repost (POST /v1/social/posts/:id/repost).

## Status

READY FOR VERIFICATION

## Commits

a801c49 (blocked members list) and 2dc9ac7 (like this, polls, reposts), on top of e2252ab. Merge c855c4e brings in website-thenetdfw at 863a11e, which includes 497faea and migration 0058.

## Baseline commit

e2252ab. The baseline has no blocked members section in Settings, /like-this renders the not found screen, and post cards have no poll, repost or like this controls. End-to-end tests 26 and 27, and the Settings step of test 28, fail there. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: "Do it" at 05:43:18 UTC; "Just build it out" at 06:48:30 UTC. The V8 source is the guide at 12:50:49 UTC. "we are not rebuilding anything that dont need it" at 12:56:07 UTC. "Don't ask me for no approvals. Just keep going" at 13:04:17 UTC. Standing approval S-09 covers this work. Development database only.

## Expected behavior and source

Settings shows a "Blocked members" section listing each blocked member's name and the date of the block from GET /v1/social/blocks. Unblock sends POST /v1/social/block with block false, and the member's posts show again.

"Find me someone like this" is offered on every post card, on a member business page and on an event page. It opens /like-this, the same path as on the website, with the eleven refinements the website offers: local, national, same industry, products, services, business partnership, supplier, vendor, subcontractor, professional services and customer opportunities. Each match shows its name, industry, city, verified mark, sponsor label and the API's reasons. Members can view the business, message it through POST /v1/network/message-business, and save it through POST /v1/ecosystem/saved. Guests are offered Sign in. The API's note on sources outside THE NET is shown.

A poll post lists its options with vote counts. A member votes once, and the options then lock.

Members can repost another member's post. The button shows the repost count, and the business the member is acting for is sent. A repost card says "Reposted a post" and links to the original.

All of this is in English and Spanish.

## Root cause

These were not part of RR-M01. The blocked members route was added to the API at 40ad538.

## Changed files

apps/mobile/app/like-this.tsx (new), apps/mobile/app/business/settings.tsx, apps/mobile/app/events/[id].tsx, apps/mobile/app/m/[slug].tsx, apps/mobile/app/_layout.tsx, apps/mobile/src/components/blocks.tsx, apps/mobile/src/lib/strings.ts, apps/mobile/src/lib/types.ts, apps/mobile/test/e2e/app.e2e.mjs, apps/mobile/test/unit/lib.test.mjs (Local is the same word in Spanish, added to the allowed list beside feedLocal)

## Allowed files and change limit

Allowed files: the ten above. Change limit: 10 files, 195 insertions, 6 deletions.

## Fixture version

107d50fa (unchanged). Test 27 makes its own poll post by Alpha Roofing.

## Acceptance tests

All in apps/mobile/test/e2e/app.e2e.mjs.

Test 26 opens like this from Alpha's member page. The number of matches equals the API's, the first match is shown, and every match has reasons. The local refinement gives the API's count. Saving the first match puts it in GET /v1/ecosystem/saved. The like this link is also present on the event page and on feed posts.

Test 27 votes Thursday on a new poll. The API then reports 1 vote and myVote set to that option, and the options are locked. A repost raises the API repost count to 1, the repost is in the member's feed, the repost card shows its label, and the original link opens the poll post.

Test 28, after the existing block steps, finds the blocked member's real name in Settings. Unblock empties the list, GET /v1/social/blocks returns none, and the post returns 200 again.

The accessibility test includes /like-this.

## Commands and results

Builder results: unit 7 pass, typecheck clean, and the web export builds. End-to-end passes 28 of 28 on a fresh thenet_dev migrated through 0058, with the API at website 863a11e. Before 497faea, test 28 failed at the Settings step because names came back as Former member. That was reported to the website thread and fixed there.

## Limits

The API sends match reasons and notes in English only. Request introduction, request quote, create referral and invite to collaborate stay on the website portal pages the API links to.

## Escalation

None.

## Risk

Low. Mobile screens only, using existing API routes.
