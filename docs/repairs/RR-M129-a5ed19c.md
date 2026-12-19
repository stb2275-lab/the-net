# RR-M129 Click test pass 1: signed-out My Business screens and the event row dot

## Finding

The click-test thread's pass 1 of the phone (09a9b1e, /mnt/project-files/the-net-click-test/pass-1-findings.md) found M-01: signed out, /business/crm, library, numbers, profile and store crash on a missing business, and bids, network, networking, introductions, shares and bring-three ask the API with businessId=undefined, instead of going to Sign in. It also found M-03: event rows with no place start with a dot (" · Oak Cliff Catering").

## Status

READY FOR VERIFICATION

## Commits

a5ed19c, one commit on top of b88a0d2.

## Baseline commit

b88a0d2. At the base commit, signed out, /business/crm throws "Cannot read properties of null (reading 'id')" and /business/bids requests businessId=undefined, so the new end-to-end test fails there. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: click test pass 1 findings M-01 and M-03.

1. Every My Business screen except Settings shows Sign in when signed out, with a Sign in button, and loads nothing. Settings stays open signed out as before (language, sign in).
2. Screens that work on one business (the ones that used the selected business directly or already said no business) say No business when the signed-in person has none, before loading anything.
3. Event rows join the place (or Online) and the host with a dot only between them.

Not changed here: M-02 (Register and follow-up on a member event) was fixed by RR-M126 after the tested commit. M-04 (/community one-tap RSVP) and M-05 (workflow catalog storefront checkout lines) are the website's own wording, which the website thread was asked to change; the phone will match it. M-06 (GET /v1/pages/by-slug answers 404 when a member has no published story page) is the same request the website's member page makes, and the phone treats it as no story.

## Root cause

Click test pass 1 (findings file above); Steven's standing approval to keep building.

## Changed files

1. apps/mobile/src/components/membergate.tsx (new: withMember)
2. every screen under apps/mobile/app/business except settings.tsx (default export wrapped in withMember)
3. apps/mobile/src/components/blocks.tsx (EventCard place and host line), test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 053257c6.

## Acceptance tests

1. The new end-to-end test opens 15 My Business screens and a CRM contact signed out: each shows Sign in, the button opens sign in, no request carries businessId=undefined or an undefined id, and no page error is thrown. Settings shows no gate.
2. A signed-in person with no business sees No business on CRM, Storefront, Government bids and Shares, and Notifications opens normally.
3. On Events, no row's place and host line starts with a dot.
4. Unit tests: 10 of 10 pass. The full run at this commit is 134 of 134.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 134 of 134 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
