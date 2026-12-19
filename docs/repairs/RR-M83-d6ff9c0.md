# Repair report RR-M83: Weekly Promotion on the phone

Date: 18 December 2026

## Finding

Website RR-138 (df6def3, C21-0163, matching member app R-137) added a weekly business promotion. Weeks run Monday to Sunday, Central time.

1. The owner or a manager of a member business asks to be featured for this week or one of the next eleven, with an optional note of up to 200 characters.
2. A business asks once per week, and it can withdraw a request until the business is featured.
3. The office makes the week, features up to five businesses in good standing that asked, and publishes it.
4. During a published week, Home shows the theme, the note and each featured business with its page and a ready post to copy. Nothing is posted for anyone.
5. Only the business and the office see requests. The routes are /v1/promotions/requests, /v1/promotions/requests/:id/withdraw and /v1/promotions/current.

The phone had neither the requests screen nor the week on My Business.

## Status

READY FOR VERIFICATION

## Commits

d6ff9c0, on top of ba19702, the merge of website df6def3 (RR-138).

## Baseline commit

ba19702. At this commit the phone has no menu-promotion, so end-to-end test 96 fails at its first screen check. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/api/src/routes/v1/promotions.ts, apps/web/app/portal/promotion/page.tsx, apps/web/components/portal/WeeklyPromotion.tsx and apps/web/app/portal/page.tsx.

1. My Business has a Weekly Promotion entry that opens /business/promotion. A link to /portal/promotion opens the same screen.
2. For the owner or a manager, the screen shows Ask to be featured. The week choices are the API's twelve Mondays, each shown as a range to Sunday, without the weeks the business already asked for. There is an optional note and Ask for this week. Anyone else reads that the owner or a manager asks.
3. Your requests lists each request with its week and its status (Asked, Featured or Withdrawn) and the note. An Asked request has Withdraw.
4. During a published week, My Business shows "This week's business promotion", as the website's Home does. It shows the theme, the week, the note, and each featured business with View page and Copy a post, which copies the API's post exactly. It also says that nothing is posted for the member.
5. The office's weeks stay on the website with the other office work.
6. The wording is in English and Spanish.

## Root cause

The phone was built before website RR-138.

## Changed files

1. apps/mobile/app/business/promotion.tsx (new)
2. apps/mobile/src/components/weeklypromotion.tsx (new)
3. apps/mobile/app/(tabs)/business.tsx
4. apps/mobile/app/_layout.tsx
5. apps/mobile/src/lib/links.ts
6. apps/mobile/src/lib/strings.ts
7. apps/mobile/test/unit/lib.test.mjs
8. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the eight above. Change limit: 8 files changed, 188 insertions(+), 1 deletion(-).

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts b9f92cb8.

## Acceptance tests

The unit test adds /portal/promotion to the link checks. The accessibility check adds /business/promotion to its route list.

New end-to-end test 96, "weekly promotion on the phone":

1. The API gives Beta's owner 12 weeks to choose from, and the phone shows 12 choices and no requests.
2. Next week is asked for with a note. The API's request matches, the row reads Asked with the note, and 11 choices remain.
3. Withdraw makes the API status withdrawn and the row Withdrawn, and the week is a choice again.
4. This week is asked for. The office makes the week, features Beta and publishes it through the API. Beta's row then reads Featured, with no Withdraw.
5. My Business shows the theme and the note, and the same number of featured businesses as the API. Copy a post puts the API's post on the clipboard, and that post holds /m/(slug). View page opens Beta's page.
6. When the office unpublishes the week, the API's current week is null and My Business no longer shows it. Clean-up removes the feature.

## Commands and results

Builder results:

1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 97 of 97 pass on a fresh database, in about 723 seconds. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None.
