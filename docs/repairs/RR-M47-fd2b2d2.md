# Repair report RR-M47: payments in the mobile app

Date: 17 December 2026

## Finding

The website has /portal/payments, served by GET /v1/payments and POST /v1/payments/checkout. It lists card payments for membership dues, sponsorships and event tickets. When card payments run in Stripe test mode, it also offers tickets still owed for payment.

Stripe returns the payer to /portal/payments?paid=<id>, which shows what happened to that payment.

The phone had no payments screen, so the history and that return link opened nothing on the phone.

## Status

READY FOR VERIFICATION

## Commits

fd2b2d2, on top of a35ce29 (RR-M46 report).

## Baseline commit

a35ce29. At the baseline there is no /business/payments route, so end-to-end test 63 fails at its first phone step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only. Card payments stay in Stripe test mode; no live payment path was added.

## Expected behavior and source

Sources: apps/web/app/portal/payments/page.tsx, PayButton.tsx, actions.ts, and apps/api/src/routes/v1/payments.ts (GET /, GET /?businessId=, POST /checkout).

My Business has Payments.

1. The website's note says card details are typed on Stripe's own page and never reach THE NET.
2. A notice gives the mode from the API:
   - Test mode: Stripe test mode, no real money moves.
   - Off: card payments are not turned on yet, and the membership office records payments made another way.
3. With test mode on, Event tickets to pay lists each ticket owed with date, ticket, quantity and amount. Pay for ticket asks the API for a checkout. The app opens the URL only if it starts with https://checkout.stripe.com/. Otherwise it says Stripe did not open a checkout and no payment was taken.
4. Payment history lists the member's own payments plus the business's payments (owner or manager only), without duplicates and newest first. Each shows date, status (Started, Waiting for Stripe, Paid, Not completed, Failed), test, purpose and description, amount, and the period for dues.
5. With ?paid=<id>, the screen shows Payment received, or Thank you while Stripe confirms, the same as the website.
6. Links: /portal/payments and /portal/payments?paid=<id> open this screen.

English and Spanish.

## Root cause

Website feature without a phone screen.

## Changed files

1. apps/mobile/app/business/payments.tsx (new)
2. apps/mobile/app/(tabs)/business.tsx
3. apps/mobile/app/_layout.tsx
4. apps/mobile/src/lib/links.ts
5. apps/mobile/src/lib/strings.ts
6. apps/mobile/test/unit/lib.test.mjs
7. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the seven above. Change limit: 7 files, 184 insertions, 1 deletion.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit test:
1. /portal/payments?paid=<uuid> and /portal/payments parse to payments.
2. routeFor gives /business/payments.

End-to-end test 63, as Beta. The test server has no Stripe keys, so the mode is off.

1. Alpha publishes a members event with a $45 Dinner ticket.
   - Beta's registration for 2 is refused with 400 payments_not_enabled.
   - The API mode is off, and nothing is owed for that event.
   - A dues checkout is refused with 503 payments_not_enabled.
2. Two card payment rows are written to the development database, as the Stripe webhook would leave them:
   - a paid dues payment for Beta's business for December 2026;
   - a not completed ticket payment for Beta.
3. On the phone:
   - The off notice shows, with no tickets to pay and no Pay button.
   - The history has as many cards as the API's member and business lists together, both rows included.
   - The newest row reads Event ticket, Not completed · test, $90.
   - The next row reads Membership dues, Paid · test, "$50 · Dec 1, 2026 to Jan 1, 2027".
4. ?paid=<dues id> shows Payment received with "Membership dues <tag>, $50, is paid." ?paid=<ticket id> shows Thank you with "Stripe is confirming ...".

The accessibility test now also covers /business/payments.

## Commands and results

Builder results:
1. Unit: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 64 of 64 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh.

The first run failed test 63, which expected a paid ticket to be held while payments are off. The API refuses it (payments_not_enabled), and the test now checks that refusal.

## Limits

1. The test-mode path (tickets owed and the Pay button opening Stripe) is not run end to end. The test server has no Stripe test keys, and checkout.stripe.com cannot be reached from this environment. Stripe test keys are Steven's to provide.
2. The dues and sponsorship pay buttons stay on the website's Settings and Sponsors pages, the same as on the website. The phone lists those payments in the history.

## Escalation

None.
