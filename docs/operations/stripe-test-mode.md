# Payment integration: Stripe in test mode

THE NET takes card payments through Stripe Checkout, on the TruTech Services Inc Stripe account, in test mode only. Card details are typed on Stripe's own page and never reach THE NET. THE NET stores no card numbers or security codes. Nothing in this document turns on live payments. Live payments stay off until the merchant responsibilities, taxes, fees, settlement and refund policies are configured and approved by the account owner.

Members' own sales do not run through THE NET (Steven, 19 December 2026). Storefronts are a showcase, and member events have free sign-up only. THE NET charges only its own fees: membership dues, sponsorships and tickets to THE NET's own events.

## Server settings

The account owner sets these on the API server. They are never pasted into chat or committed to the repository.

PAYMENTS_LIVE=test

STRIPE_SECRET_KEY is the account's secret key from Stripe test mode, which starts with sk_test_. While PAYMENTS_LIVE is test, the API refuses to start with a live key.

STRIPE_WEBHOOK_SECRET is the signing secret of the test mode webhook endpoint described below, which starts with whsec_.

With these settings missing, every checkout answers 503 payments_not_enabled and the pages say card payments are not switched on.

## Webhook endpoint in Stripe test mode

Endpoint address: the API public address followed by /v1/payments/webhook.

Events to send:

checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded and checkout.session.async_payment_failed, for every checkout.

invoice.paid, invoice.payment_failed, customer.subscription.updated and customer.subscription.deleted, for monthly dues.

The API accepts only events whose signature matches STRIPE_WEBHOOK_SECRET and refuses live mode events. Each event id is applied once, and each renewal invoice is recorded once, so a repeated delivery changes nothing. Every event and its outcome are kept in the stripe_events table.

## What can be paid

Membership dues are a monthly recurring charge (Steven, 19 December 2026 12:26 UTC). The membership office sets up to eight membership levels, each with a price and a line saying who it is for. A level is charged monthly unless the office chooses yearly. While a priced membership drive runs, its amount applies instead. A drive with a one-time amount is a single payment. When no amount is set, the page says so and no checkout opens.

The first dues are paid with the membership application, before the office reviews it.

An approved sponsorship whose tier has a price. A sponsor package includes membership, so a sponsor pays no separate dues.

A paid ticket to one of THE NET's own events.

The amount always comes from THE NET's own records, never from the browser.

## Monthly dues

Dues on a monthly, quarterly or yearly level open Stripe Checkout in subscription mode. Stripe then charges the member's card each period on its own.

When the first payment completes, the payment and the membership are tied to the Stripe subscription. For an application, the membership is tied to it on the day the office approves the application.

Each renewal arrives as invoice.paid. It is recorded as its own paid dues payment, moves the membership's paid through date to the end of the period Stripe charged for, and sends the member an in-app notice. If the membership is not active when a renewal is charged, the renewal is recorded as a refund the office owes.

A failed renewal arrives as invoice.payment_failed. The membership is marked past due and the member is told that Stripe will try the card again.

When the member cancels in Membership and Settings, THE NET tells Stripe to stop the subscription at the end of the period. Resuming before then turns it back on. If Stripe cannot be reached, nothing changes and the member is asked to try again.

When the subscription ends (customer.subscription.deleted), the membership is no longer tied to it. It stays active through its paid through date, and the dues grace job then applies the grace period the office set. A membership the owner canceled ends as canceled, with no grace period.

## Refunds

A paid application that the office turns down is refunded in full. The payment is marked refund due, its Stripe subscription is canceled so the card is not charged again, and the applicant is told. The office refunds the payment in Stripe and records the refund reference in the Admin Console, Applications tab, under Refunds owed. THE NET does not send refunds to Stripe by itself.

A payment that arrives after its application was already decided is also marked refund due.

## What a paid checkout does

Dues make the membership active and extend its paid through date by one period, or to the end of a one-time drive. An application payment is held on the application until the office decides. A ticket is confirmed. The payer gets an in-app notice. The payment shows as Paid on the Payments page with a test label. Test payments are not entered in the association ledger.

## Office controls

Payments can be paused by the office (control payments.paused). While paused, no checkout opens.

Every checkout, payment, renewal and refund is written to the audit log.

## Tests

apps/api/test/payments.test.ts, paid-membership-signup.test.ts, monthly-dues.test.ts and membership-cancellation.test.ts stand in for Stripe's servers and check webhook signatures with Stripe's own library and a local secret. They cover a bad signature, live events, unknown sessions, a repeated event, renewals, a repeated renewal, a failed renewal, cancel and resume, a turned-down applicant and a membership that ends after cancellation.
