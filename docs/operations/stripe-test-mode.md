# Card payments in Stripe test mode

THE NET takes card payments through Stripe Checkout in test mode only, on the TruTech Services Inc Stripe account. Card details are typed on Stripe's own page and never reach THE NET. Nothing on this page turns on live payments.

## Server settings

The account owner sets these on the API server. They are never pasted into chat or committed to the repository.

PAYMENTS_LIVE=test

STRIPE_SECRET_KEY is the account's secret key from Stripe test mode, which starts with sk_test_. The API refuses to start with a live key while PAYMENTS_LIVE is test.

STRIPE_WEBHOOK_SECRET is the signing secret of the test mode webhook endpoint described below, which starts with whsec_.

## Webhook endpoint in Stripe test mode

Endpoint address: the API public address followed by /v1/payments/webhook.

Events to send: checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed.

The API accepts only events whose signature matches STRIPE_WEBHOOK_SECRET and refuses live mode events. Each event is applied once.

## What can be paid

Membership dues, at the membership drive amount while a priced drive runs, otherwise at the price of the member's membership type. When neither amount is set, the page says the amount is not set and no checkout opens.

An approved sponsorship whose tier has a price.

A paid event ticket the member registered for.

## What a paid checkout does

Dues extend the membership paid through date by one period, or to the end of a one-time drive. A ticket is confirmed. The payer gets an in-app notice. The payment shows as Paid on the Payments page with a test label. Test payments are not entered in the association ledger.
