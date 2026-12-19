# RR-M143 Link a CRM contact to a member business on the phone

## Finding

Website RR-218 (7b500d9, rr218-wording.md) ports V30 0054: owners and managers say by hand which member business a CRM contact belongs to (PUT /v1/crm/:businessId/contacts/:id/member-link), contacts carry manualMemberLink, and only a hand-made link can be removed. The phone contact page had no Member business panel. Starting a Spotlight from a contact is for THE NET's office staff on the website, so the phone has no such button.

## Status

READY FOR VERIFICATION

## Commits

57ddbba, one commit on top of 66f8dfb, the merge of website ad7f64d (RR-218) into a3a2a02.

## Baseline commit

66f8dfb. At the base commit the phone contact page has no contact-member-link panel, so the new end-to-end test fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: website RR-218 and rr218-wording.md.

1. A contact that is not linked shows Member business with the website's line that THE NET never guesses from a name or email, a Find the member business field and Find. Each match has Link; the member's own business is not offered. With no match it reads No member business matches that name.
2. A linked contact reads This contact is with <business>. with the business linked to its member page, then Your team linked it by hand. or THE NET linked it. Only a hand-made link has Remove this link.
3. After linking the panel says Linked to the member business. and after removing Link removed.
4. The API refusals show the website's sentences in English and Spanish. Only owners and managers see Find, Link and Remove.

## Root cause

Website RR-218 (V30 governing spec, Steven 19 December 2026 02:18 UTC); his standing approval to keep building.

## Changed files

1. apps/mobile/src/components/memberlink.tsx (new: MemberLink)
2. apps/mobile/app/business/contact/[id].tsx (panel on the contact page)
3. apps/mobile/src/lib/strings.ts (English and Spanish, mlk*), test/e2e/app.e2e.mjs (new test)

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 053257c6.

## Acceptance tests

1. The new end-to-end test makes a CRM contact for Beta. The contact page shows the panel and its line; a search with no match shows the no-match sentence, and a search for Beta's own name offers no Link.
2. Linking Gamma shows the linked sentence, Gamma's name as a link and Your team linked it by hand. The API reads linkedBusinessId Gamma and manualMemberLink true, and a second link answers member_link_exists.
3. Remove shows Link removed., the search returns, and the API reads null and false. Linking Beta's own business answers own_business.
4. 10 of 10 unit tests pass. The full run at this commit is 149 of 149 pass.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 unit tests pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 149 of 149 pass pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
