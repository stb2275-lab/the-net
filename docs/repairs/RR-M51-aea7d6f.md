# Repair report RR-M51: Share Kit in the mobile app

Date: 17 December 2026

## Finding

On the website, a member business uses the Share Kit at /portal/share (/v1/share-kit). It shows approved material about member businesses, ready to share on the member's own accounts.

The website keeps three separate counts:
1. Kit uses (intent only).
2. Posts the member confirms with the public link.
3. Clicks on the business's tracked link.

The featured business can withdraw its own item.

The phone had no Share Kit.

## Status

READY FOR VERIFICATION

## Commits

aea7d6f. It sits on top of fbac916 (RR-M50 report) and cb1c0fb (merge of website RR-90 to RR-97).

## Baseline commit

cb1c0fb. At the baseline there is no /business/share-kit route, so end-to-end test 67 fails at its first phone step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only.

## Expected behavior and source

Sources: apps/web/app/portal/share/page.tsx, ShareKit.tsx and actions.ts, and apps/api/src/routes/v1/share-kit.ts. The endpoints used are GET /items, POST /items/:id/link, POST /items/:id/intent and POST /items/:id/withdraw. Recording a post uses POST /v1/spotlight/shares with itemId.

My Business has Share Kit.

1. The screen shows the website's note: THE NET never posts for the member and never asks for social passwords.
2. Each approved item shows its title, "About <business>" or "About your business", its type and its caption. It also shows "Your share link", which reads "Made when you first copy or share" until the tracked link exists.
3. Copy caption makes the tracked link once and copies the caption with the link. Copy link copies the link. Download opens the approved https asset. Each one logs its intent.
4. Share opens the device share sheet and logs native_share. Where the device has none, the LinkedIn, Facebook, X and Email buttons show, as on the website. Each opens the channel's own share page and logs a channel intent only.
5. Counts read "N kit uses · N confirmed posts · N tracked clicks", followed by "(your business)", or "(all members)" for the featured business's own item.
6. For another member's item, "I posted it" records the post with where it was posted and the public https link.
7. For the business's own item, "Withdraw permission" shows the website's explanation, takes an optional reason and withdraws the item.
8. Links: /portal/share opens this screen.

English and Spanish.

This commit also changes the Spanish of three RR-M50 strings (wfIntro, wfYours, wfNoBiz) from the tú form to the usted form used by the rest of the app.

## Root cause

Website feature without a phone screen.

## Changed files

1. apps/mobile/app/business/share-kit.tsx (new)
2. apps/mobile/app/(tabs)/business.tsx
3. apps/mobile/app/_layout.tsx
4. apps/mobile/package.json (expo-clipboard ~58.0.4, added with EXPO_OFFLINE=1 npx expo install)
5. pnpm-lock.yaml
6. apps/mobile/src/lib/links.ts
7. apps/mobile/src/lib/strings.ts
8. apps/mobile/test/unit/lib.test.mjs
9. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the nine above. Change limit: 9 files, 272 insertions, 6 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit test: /portal/share parses to shareKit, and routeFor gives /business/share-kit.

End-to-end test 67. Alpha adds a photo about itself, and Beta adds a graphic about itself. Both are approved by that act. Then, as Beta:

1. Alpha's item shows "About <Alpha> · Photo" with the caption and "Made when you first copy or share", and has no withdraw button. The number of item cards equals the API's.
2. Copy caption shows "Caption copied with your link." The API now has a tracked link /s/<16 characters>. The card shows that link, and the clipboard holds "caption link".
3. Copy link puts the same link on the clipboard. The link is made only once.
4. With no device share sheet, Share shows the channel buttons. Tapping LinkedIn logs a channel intent. The stats API then has exactly channel linkedin 1, copy_caption 1 and copy_link 1, with 0 confirmed posts and 0 clicks for your business.
5. Beta records a LinkedIn post. The API's shares include it, featuring Alpha.
6. One request to /v1/share-kit/go/<token> returns the asset URL.
7. After a reload, the API counts are 3, 1 and 1, and the phone shows "3 kit uses · 1 confirmed posts · 1 tracked clicks (your business)".
8. Beta's own graphic shows "About your business · Graphic" and "(all members)", with no "I posted it".
9. Beta withdraws it with a reason. It leaves the kit, and the library API has the withdrawal reason and time.

The accessibility test now also covers /business/share-kit.

## Commands and results

Builder results:
1. Unit: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 68 of 68 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh.

Two earlier runs failed test 67:
1. The card remounted when its counts changed, which cleared the Saved notice. It is now keyed by item id.
2. The library API returns withdrawn as {at, reason}, not true.

The LinkedIn share page opens in a popup that the test closes. The container network refuses www.linkedin.com, which does not affect the result.

## Escalation

None.
