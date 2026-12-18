# Repair report RR-M91: Website public links open the matching phone screens

Date: 18 December 2026

## Finding

Several public website addresses had no entry in the phone's link map (apps/mobile/src/lib/links.ts):

1. /feed, /members and /events.
2. /exchange and /exchange/ask/<listing>, the "Ask about this" link on every Business Exchange card.
3. /login and /forgot-password.
4. /like-this?kind=&id=.

The phone screens for these exist, except Ask about this. The QR scanner and notifications could not open these addresses. A link that opened the app from outside went to the path as written, so an address whose phone path differs, such as /members or /login, reached the not found screen.

## Status

READY FOR VERIFICATION

## Commits

cc6be79, on top of 2c4aa26.

## Baseline commit

2c4aa26. At this commit /exchange/ask/<id> has no screen, so end-to-end test 104 fails at its first check, and the new unit test lines fail. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09. The coordinator asked at 13:35 UTC on 18 December for open phone items until new website items land.

## Expected behavior and source

Source: apps/web/app/feed, members, events, exchange/page.tsx, exchange/ask/[id]/page.tsx, login, forgot-password and like-this.

1. The link map sends /feed to the Social tab, /members to Discover, /events to Events, and /exchange to Products and Services. The phone's Products and Services lists the same published listings from GET /v1/listings.
2. /exchange/ask/<id> opens a new screen with that product or service, the business's name and the same listing card as Products and Services. Signed out, the card has the visitor question form (POST /v1/ecosystem/listings/:id/guest-inquiries). Signed in as another business, it has the member form. The screen links to the member page, to Find me someone like this and to Products and Services.
3. /login opens sign-in, and /forgot-password opens sign-in on the reset link form.
4. /like-this opens the matchmaker for the five kinds it supports. Any other kind is refused.
5. A new app/+native-intent.tsx sends every link that opens the app through the same map. An address the map does not know is left unchanged.
6. The wording is in English and Spanish.

## Root cause

The link map was built screen by screen from notices and QR codes. These public pages never sent notices, so they were not added.

## Changed files

1. apps/mobile/src/lib/links.ts
2. apps/mobile/app/exchange/ask/[id].tsx (new)
3. apps/mobile/app/+native-intent.tsx (new)
4. apps/mobile/app/_layout.tsx
5. apps/mobile/src/lib/strings.ts
6. apps/mobile/test/unit/lib.test.mjs
7. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the seven above. Change limit: 7 files changed, 129 insertions(+), 1 deletion(-).

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 1c34de0c.

## Acceptance tests

Unit test lib.test.mjs checks the new mappings:

1. /feed, /events, /members, /exchange and /exchange/ask/<id> parse to their screens, and a bad listing id is refused.
2. /login and /forgot-password parse to sign-in, the second to the reset form.
3. /like-this with a supported kind parses to the matchmaker, and an unknown kind is refused.
4. routeFor gives the phone path for each.

New end-to-end test 104, "Business Exchange ask link on the phone":

1. Beta publishes a public service.
2. A visitor with no session opens /exchange/ask/<id> and sees "From" with the business name and the visitor form, with no member form. The visitor sends a question, and it appears in the API's guest inquiries for Beta with the same name, listing and message.
3. On Gamma's session the card has the member form and no visitor form.
4. The member page link opens /m/<Beta's slug>, and Find me someone like this opens /like-this with the listing id.
5. The service is unpublished afterward. The screen is in the axe accessibility route list.

## Commands and results

Builder results:

1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 105 of 105 pass on a fresh database, in about 780 seconds. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

The native link handler runs only in the iOS and Android builds, so the end-to-end run on the web export covers the map it uses, not the handler itself.

## Escalation

None.
