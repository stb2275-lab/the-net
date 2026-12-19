# Repair report RR-225: membership cancellation journey (S25-0847) and payment integration document (S25-0870)

Date: 19 December 2026

## Finding

Register line S25-0847 ("Test the complete member journey: Membership cancellation") is Not built: nothing tested the cancellation journey. Testing it found a defect. A membership the owner canceled went into the dues grace period on the day after its paid through date. Settings then showed "Dues past due since..." and a grace period, and the membership later lapsed as expired instead of ending as canceled. Once it ended, Settings still offered "Resume membership", which the API refuses (nothing_to_resume).

Register line S25-0870 ("Provide: Payment integration documentation") is Not built: docs/operations/stripe-test-mode.md predated application payments, refunds and monthly dues.

## Status

READY FOR VERIFICATION

## Commits

59d39f9, a7bebea (test change only)

## Baseline commit

f62ba5a

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC. Steven, 19 December 2026 03:42 UTC: every section working. Development and preview databases only.

## Expected behavior and source

Migration 0174 replaces app.apply_dues_grace. After its paid through date, a membership with cancel_at_period_end becomes canceled, with grace_until null and no grace period. Unpaid dues without a cancellation keep the grace rule. The migration also moves existing development rows that were canceled at period end and then sat in grace or expired to canceled.

Website, Membership and Settings:
- After canceling: "Canceled. Your membership stays active until the end of the period you paid for, then ends. You can resume before then." (okm membershipCanceled), and "This membership is set to end after <date>." (testid membership-ending).
- After resuming: "Resumed. Your membership continues." (okm membershipResumed).
- After it ends: "Your membership has ended. Your records stay available to download. To come back, pay your dues again above." (testid membership-ended). There is no resume button, and the Pay dues button is offered again.

The member tools stay open until the paid period ends and close after it. "Download my data" shows "Membership canceled".

docs/operations/stripe-test-mode.md is rewritten as the payment integration document. It covers server settings, webhook events (checkout and subscription), what can be paid, monthly dues (renewals, failures, cancel and resume, end of subscription), refunds, what a paid checkout does, office controls and the tests.

## Root cause

The RR-126 grace job did not look at cancel_at_period_end. The settings page showed the resume form for status canceled.

## Changed files

packages/db/migrations/0174_canceled_membership_ends.up.sql, .down.sql; apps/web/app/portal/settings/page.tsx; apps/web/lib/okmsg.ts; docs/operations/stripe-test-mode.md; tests apps/api/test/membership-cancellation.test.ts, apps/web/test/membership-cancellation.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (1 migration).

## Fixture version

d5a8f4ab (sha256 of apps/api/test/helpers.ts, unchanged)

## Acceptance tests

New: apps/api/test/membership-cancellation.test.ts (2; the second is a guard that also passes at base), apps/web/test/membership-cancellation.test.mjs. Existing: dues-grace (API and web), monthly-dues (web), ended-membership-export (web).

## Escalation

None beyond the standing approval.

## Risk

Low. One function body changes. Development rows canceled at period end move from grace or expired to canceled.

## Rollback

git revert a7bebea 59d39f9, then run the 0174 down migration. This restores the old function; rows already moved stay canceled.

## Remaining items

S25-0850 is partly covered: duplicate webhooks and payment failures are tested (payments, monthly-dues); interrupted uploads, AI outages and database interruptions are not.

## Verification packet

Commits: 59d39f9, a7bebea. Baseline: f62ba5a. Fixture: d5a8f4ab.

```
scripts/repairs/baseline.sh f62ba5a a7bebea apps/api/test/membership-cancellation.test.ts   (first test fails at base)
cd apps/api && npx vitest run   (full)
scripts/repairs/webbase.sh f62ba5a a7bebea <out> apps/web/test/membership-cancellation.test.mjs   (fails at base)
```

### Repair session results (not independent)

membership-cancellation.test.ts: the journey test fails at f62ba5a and the guard passes (run/repairs/ev/RR225-baseline.txt); both pass at a7bebea. Full API at a7bebea: 772 of 772 (run/api-full-225.txt). Web membership-cancellation.test.mjs fails at f62ba5a (run/repairs/out/rr225-web.txt) and passes at head. dues-grace, monthly-dues and ended-membership-export web tests pass at head. Migration 0174 down and up run clean on preview. Dev and preview databases are at 0174.
