# Repair report RR-M74: Products and Services and sponsored placements on the phone

Date: 18 December 2026

## Finding

Website RR-124 (8e617d3, S25-0789, S25-0340, S25-0342, S25-0343) made three changes:

1. It added a public Products and Services page, built on GET /v1/listings with kind as a comma list.
2. It shows approved sponsored placements, labeled Sponsored, on these pages: home, feed, events, members, Spotlight, industry communities and products. Each placement counts a click through /v1/governance/ads/:id/click.
3. It added three ad places (spotlight, communities, products) to placements and sponsor agreements.

The phone had none of these. It had no products screen, it showed no sponsored placements, and its ads form offered only the five older places.

## Status

READY FOR VERIFICATION

## Commits

2ed74be, on top of 83cd134 (merge of website 0ce0d21: RR-124 and RR-125).

## Baseline commit

83cd134. At that commit the phone has no /products screen and no discover-products button, so end-to-end test 87 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it" and 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Coordinator keep-alive, 18 December 2026 02:13 UTC: move on to anything the website adds. The website thread told the phone about RR-124 at 06:41 UTC.

## Expected behavior and source

Source: apps/web/app/products/page.tsx, apps/web/components/SponsoredSlot.tsx, apps/web/app/api/ad/[id]/route.ts, apps/web/app/portal/governance/page.tsx and apps/api/src/routes/v1/governance.ts.

1. A public Products and Services screen at /products is opened from Discover.
2. It lists up to 60 published items, with the same All, Products and Services groups as the website, plus a search.
3. Each item uses the phone's existing product card, which offers a question form for members and visitors.
4. Each item also has a link to its business page and to Find me someone like this.
5. When nothing matches, it says so in the website's words.
6. Sponsored placements show on Home (home), the feed (feed), Events (events), Discover under the directory (directory_footer), Spotlight (spotlight), the public communities screen (communities) and Products (products).
7. Each placement is labeled Sponsored and shows nothing when no placement is running.
8. Tapping a placement opens the API's click link. The link counts one click per visitor per day and goes on to the sponsor's link.
9. The ads form on Governance offers the three new places with the website's names.
10. /products links from notices open the new screen.
11. Wording is in English and Spanish.

## Root cause

The phone was built before website RR-124.

## Changed files

1. apps/mobile/app/products.tsx (new)
2. apps/mobile/src/components/sponsored.tsx (new)
3. apps/mobile/app/(tabs)/index.tsx
4. apps/mobile/app/(tabs)/feed.tsx
5. apps/mobile/app/(tabs)/discover.tsx
6. apps/mobile/app/events/index.tsx
7. apps/mobile/app/spotlight.tsx
8. apps/mobile/app/communities.tsx
9. apps/mobile/src/components/govmore.tsx
10. apps/mobile/src/lib/links.ts
11. apps/mobile/src/lib/strings.ts
12. apps/mobile/test/e2e/app.e2e.mjs
13. apps/mobile/test/unit/lib.test.mjs

## Allowed files and change limit

Allowed files: the thirteen above. Change limit: 13 files changed, 172 insertions(+), 9 deletions(-).

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 8337f7f2.

## Acceptance tests

New end-to-end test 87, "products page and sponsored placements":

1. Gamma publishes a service. An administrator approves one products placement and one Spotlight placement for Gamma.
2. From Discover, the Products and Services screen shows as many items as GET /v1/listings?limit=60.
3. The Services group shows as many items as the API's service, consultation and custom quote list.
4. A search for the new service shows exactly that item and a link to Gamma's page.
5. The products placement shows, labeled Sponsored. Before the tap, ad_clicks has no row for it. After the tap opens the click link, it has one.
6. The Spotlight screen shows the Spotlight placement and not the products one.
7. The Governance ads form offers spotlight, communities and products. The products chip reads "Products and services page."
8. Both placements are ended at the end of the test.

The axe accessibility pass now includes /products. The unit link test now maps /products to the new screen.

## Commands and results

Builder results:
1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 88 of 88 pass on a fresh database, about 679 seconds. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None.
