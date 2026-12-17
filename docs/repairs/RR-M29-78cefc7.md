# Repair report RR-M29: Discussions, resources, Business Wanted and bartering in the mobile app

Date: 17 December 2026

## Finding

The website's member network page (/portal/network) has four more tabs after One-to-ones, Quotes and Jobs: Discussions, Resources, Business Wanted and Bartering, on /v1/network/discussions, /resources and /exchange. The mobile app had none of them. A member could not start or answer a discussion, share a resource or keep its review date current, post what their business wants, offer a trade, or answer either from the phone. Discussion reply and exchange response notices, and saved discussions, exchange posts, jobs and resources, opened nothing in the app.

## Status

READY FOR VERIFICATION

## Commits

78cefc7, on top of 0298856 (merge of website RR-66 and RR-67 into the mobile branch, after the RR-M28 report bdf5fb9).

## Baseline commit

0298856. At the baseline the member network screen has only three tabs and /business/discussion/<id> and /business/exchange/<id> render the not found screen, so end-to-end test 45 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only.

## Expected behavior and source

The source is the Discussions, Resources and Exchange sections of apps/web/app/portal/network/page.tsx and the matching routes in apps/api/src/routes/v1/network.ts.

Discussions lists every discussion with category, title, author, reply count and last activity. The start form takes one of the ten categories, a title (at least 3 characters) and a message (at least 5), and opens the new discussion. The discussion screen shows the message, the replies in order and a reply form, or a locked notice when the discussion is locked. It has Save.

Resources lists the library with type, category, description, source, owner, usage rights, version, review date and a Review due mark when the review date has come. Each resource opens its link and has Save. The member's own resources have a new review date field. The share form takes title, type, category, an https link, description, source, usage rights, version and review date, all as the API requires.

Business Wanted and Bartering each list open posts with status, business and response count, and the website's explanation. Owners and managers post; bartering also needs what the business offers and what it wants in return; both take an optional estimated value in dollars. The post screen shows details, estimated value, offering and seeking for a trade, the responses, Accept and Decline on sent responses for the posting business, Close for the posting business while open, and a response form once for other member businesses while open. It has Save.

Links: /portal/network with tab discussions, resources, wanted or barter opens that tab; with an id, the quotes, discussions, wanted and barter tabs open that record; tab exchange (the saved list's link) opens Business Wanted; /portal/discussions/<id> and /portal/exchange/<id> (the API's current notice links) open the record. On the Saved screen, discussions and exchange posts open their screens, and jobs and resources open their tabs.

English and Spanish.

## Root cause

Not part of RR-M01.

## Changed files

apps/mobile/app/business/network.tsx, apps/mobile/app/business/discussion/[id].tsx (new), apps/mobile/app/business/exchange/[id].tsx (new), apps/mobile/app/business/saved.tsx, apps/mobile/app/_layout.tsx, apps/mobile/src/components/save.tsx, apps/mobile/src/lib/links.ts, apps/mobile/src/lib/strings.ts, apps/mobile/test/unit/lib.test.mjs, apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the ten above. Change limit: 10 files, 380 insertions, 15 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit: parseLink gives the network tabs for discussions, resources, wanted and barter, Business Wanted for tab exchange, nothing for an unknown tab, the discussion, quote and exchange records for a tab with an id and for /portal/discussions/<id> and /portal/exchange/<id>; routeFor gives the matching screens.

End-to-end test 45:
1. Beta starts a marketing discussion on the phone and lands on it. The API has it with that category and body and no replies.
2. Gamma replies through the API; the phone shows it. Beta replies on the phone, and the API has both replies in order.
3. Beta saves the discussion; the API's saved list has it, and the Saved screen opens it again.
4. Beta shares a checklist with source, public domain rights, version and a review date 90 days out. The API has every field, marks it Beta's own and not Alpha's, and not due. Beta moves the review date to yesterday on the phone; the API marks it due and the phone shows Review due.
5. Alpha posts a Business Wanted with a $600 estimate through the API. Beta opens it on the phone, sees the estimate and responds; the response form goes away, and the API has Beta's response sent. Alpha accepts; the phone then shows the post Matched and the response Accepted.
6. Beta offers a trade on the phone with offering, seeking and $150.25. The API has it as a barter with those terms and 15025 cents, open and owned by Beta. Gamma responds through the API; Beta sees no response form on its own post and accepts Gamma's response on the phone. The API has the post matched and the response accepted, and the post leaves the open barter list.

The accessibility test covers the four new tabs.

## Commands and results

Builder results:
- Unit: 8 pass.
- Typecheck: clean.
- Web export: builds.
- End-to-end: 46 of 46 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh (node --test --test-timeout=600000 test/e2e/app.e2e.mjs).

## Limits

The website has no delete for resources, so the phone has none. The API's GET /v1/ecosystem/saved links exchange posts to /portal/network?tab=exchange, which the website does not have; the phone opens the post itself.

## Escalation

None.
