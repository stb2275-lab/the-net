# Repair report RR-M73: Business success stories on the phone

Date: 18 December 2026

## Finding

The website added business success stories (website RR-122, bab89e3, S25-0778). The homepage now shows the three newest public success story posts members published, and hides the section when there are none. The member feed got a Success stories filter, backed by GET /v1/social/feed?filter=stories. The phone's home screen had no stories section and its feed had no such filter.

## Status

READY FOR VERIFICATION

## Commits

ccd8ee8, on top of eedbbe6. The website change was merged at 339c79e.

## Baseline commit

eedbbe6. At the baseline the phone has no home-stories section, so end-to-end test 86 fails at its first screen check. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it" and 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Coordinator keep-alive, 18 December 2026 06:21 UTC, named success stories as the next item.

## Expected behavior and source

Source: apps/web/components/HomeDiscover.tsx (HomeStories), apps/web/app/portal/feed/page.tsx and apps/api/src/routes/v1/social.ts.

1. The home screen shows a section called Business success stories with the three newest public success story posts. It is shown to everyone, signed in or not, and hidden when there are none.
2. Each story shows the business name, or the author's name when there is no business, with the date and up to 240 characters of the post. Tapping a story opens its post page.
3. The section has a link to the full feed.
4. The feed has a Success stories filter. Signed-out visitors also see it, next to All, Spotlights and Trending, because the stories are public posts.
5. Wording is in English and Spanish.

## Root cause

The phone was built before the website added success stories.

## Changed files

1. apps/mobile/app/(tabs)/index.tsx
2. apps/mobile/app/(tabs)/feed.tsx
3. apps/mobile/src/lib/strings.ts
4. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the four above. Change limit: 4 files changed, 53 insertions(+), 7 deletions(-).

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 5fd2523d.

## Acceptance tests

New end-to-end test 86, "success stories":
1. Alpha publishes one public and one members-only success story.
2. The API's public stories list holds the public one and not the members-only one.
3. A signed-out visitor's home screen shows as many stories as the API returns, without the members-only story. Tapping the public story opens /social/p/ followed by its id.
4. Signed in, the Success stories feed filter loads filter=stories and shows both stories.
5. Both posts are deleted at the end.

## Commands and results

Builder results:
1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 87 of 87 pass on a fresh database, about 671 seconds. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.
5. The run before it failed only test 86. The test began waiting for the feed response after the click, so it missed the response. The test now waits and clicks together.

## Escalation

None.
