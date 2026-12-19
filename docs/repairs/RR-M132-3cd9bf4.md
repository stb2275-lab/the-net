# RR-M132 Program underwriting and named refused fields on the phone

## Finding

Website RR-197 (d14bd98, 0a3dd72; rr195-199-wording.md) adds program underwriting from the sponsor plan: the office records a term for one sponsor behind the Incubator, one Academy category or the Tax Credit Workforce program, the program page names the sponsor while the term runs, and the sponsor reads what the program did during the term. Website RR-196 (457dbfd) makes every save say whether it worked and names the fields the API refused, and gives the Brand Kit color hint. The phone showed neither.

## Status

READY FOR VERIFICATION

## Commits

3cd9bf4, two commits on top of acf8a71, the merge of website dedd945 (RR-196, RR-197, RR-199, RR-200) into d8dffeb: code 5abf5bc and test fix 3cd9bf4.

## Baseline commit

acf8a71. At the base commit the phone Incubator, Workforce and Academy pages name no underwriter, Sponsorship has no Programs you underwrite panel, and a refused email on a new CRM contact reads only the API's general sentence, so the new end-to-end test fails at the first underwriter line. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: website RR-196 and RR-197 and rr195-199-wording.md.

1. While a term runs, the Incubator reads "The Incubator is underwritten by <sponsor> through <Month D, YYYY>.", the Tax Credit Workforce page reads "The Tax Credit Workforce program is underwritten by ...", and the Academy category heading reads "The <category> category is underwritten by ...". The sponsor's name opens its member page. The line comes from the public GET /v1/spotlight/sponsors/underwriters and is hidden when no term runs.
2. On Sponsorship, the owner or a manager of an underwriting business reads Programs you underwrite with the website's line, each term with what it covers, the dates and Active or Withdrawn, and for an active term the report (So far this term or End-of-term report, the dates, counted from THE NET records) with the website's measure labels. The panel is hidden for a business with no term.
3. When the API refuses fields it names them: "Some fields are missing or invalid. Check these: email." The Brand Kit color message is the website's hint, "Write the color as # and six letters or numbers, such as #1F6F50."

Recording and withdrawing terms stay with the office on the website. RR-196's office forms (committees, awards, policy items, group purchases) and RR-199's placement wording check are office controls the phone does not have, so nothing changes there. RR-200 is a website and API fix only.

## Root cause

Website RR-196 and RR-197 (sponsor plan Section 9 item 6, Steven 19 December 2026 03:30 UTC) and the click-test findings; his standing approval to keep building.

## Changed files

1. apps/mobile/src/components/underwriting.tsx (new: useUnderwriters, UnderwriterLine, ProgramUnderwriter, UnderwritingSide with the term report)
2. apps/mobile/app/incubator/index.tsx, app/workforce.tsx, app/academy.tsx (underwriter lines), app/business/sponsorship.tsx (Programs you underwrite)
3. apps/mobile/src/lib/format.ts (longDay), src/lib/api.ts (ApiError keeps the refused fields), src/lib/errors.ts (refused fields named)
4. apps/mobile/src/lib/strings.ts (English and Spanish), test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 053257c6.

## Acceptance tests

1. The new end-to-end test has the office record Incubator, Workforce and Academy category terms for Gamma. A visitor reads each line with the exact words and the long end date, exactly one Academy category carries a line, and the sponsor name opens Gamma's member page.
2. Gamma's owner reads Programs you underwrite with three terms, the Incubator term Active with a So far this term report that has as many measures as the API report and the API's application count, and the Workforce and Academy terms with their measure labels. Beta, with no term, sees no panel. All three terms are withdrawn when the test ends.
3. A CRM contact with the email "not an email" shows "Some fields are missing or invalid. Check these: email."
4. The Brand Kit test reads the new color hint. The Products page and Search tests now read the API with the browser's own session: the fixture token they used in RR-M131 is signed out by an earlier test and reads as a visitor, so those two tests still failed in a full run after 2a375c6; 3cd9bf4 fixes that for RR-M131 too.
5. Unit tests: 10 of 10 pass. The full run at this commit is 137 of 137 pass.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 137 of 137 pass pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
