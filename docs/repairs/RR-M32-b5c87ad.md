# Repair report RR-M32: Government bids in the mobile app

Date: 17 December 2026

## Finding

The website's Government bids page (/portal/bids, GET and POST /v1/ecosystem/bids, POST /v1/ecosystem/bids/:id) lets a member business track public contract opportunities from first look to award: totals, open and closed pursuits, a checklist and status per bid, an add form and the official sources. The mobile app had none of it.

## Status

READY FOR VERIFICATION

## Commits

b5c87ad, on top of 384408a (merge of website RR-69 attempt 2 and RR-70 into the mobile branch, after the RR-M31 report 36a5671).

## Baseline commit

384408a. At the baseline /business/bids renders the not found screen, so end-to-end test 48 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only.

## Expected behavior and source

The source is apps/web/app/portal/bids/page.tsx and the government bids routes in apps/api/src/routes/v1/ecosystem.ts.

Government bids is in the My Business menu and is private to the member's business. A card shows open pursuits, those due in the next 14 days, the number awarded and the awarded value entered.

Open pursuits (watching or preparing) and Closed list each bid with:
- status, title, agency, level, solicitation number, NAICS and set-aside,
- response due in Central time, questions due date, estimated value and award amount,
- the solicitation link and notes,
- the seven checklist items,
- the seven statuses, an award amount field and Update.

The API refuses Awarded without an amount, and the phone shows its words.

Add an opportunity takes:
- title and agency,
- one of seven levels,
- solicitation number,
- NAICS of 2 to 6 digits,
- one of thirteen set-asides,
- response and questions due dates and times in Central time (a date with no time is 17:00 Central),
- an https link to the solicitation,
- estimated value in dollars,
- notes.

Saving returns to Open pursuits.

Where to find bids lists the same six official sources as the website, and notes that automatic SAM.gov search needs a key and the hosted platform.

The checklist items come from the API in English. The phone shows Spanish wording for the seven known items and the API's text for any other. Links to /portal/bids with tab open, closed, add or sources open that tab. English and Spanish.

## Root cause

Not part of RR-M01.

## Changed files

apps/mobile/app/business/bids.tsx (new), apps/mobile/app/(tabs)/business.tsx, apps/mobile/app/_layout.tsx, apps/mobile/src/lib/links.ts, apps/mobile/src/lib/strings.ts, apps/mobile/test/unit/lib.test.mjs, apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the seven above. Change limit: 7 files, 205 insertions, 5 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit: parseLink gives the bids tabs for /portal/bids and ?tab=sources. routeFor gives /business/bids?tab=.

End-to-end test 48:
1. Save is disabled while NAICS has 1 digit. Beta then adds a city bid with solicitation number, NAICS 722320, Texas HUB, response due at 14:00 Central in 5 days, a questions date with no time, link, $250,000.50 and notes. The API has every field. The response is due at 20:00 UTC and the questions at 23:00 UTC that day, and the status is watching.
2. The open count matches the API. The row shows agency, level, number, NAICS, set-aside and the estimate.
3. Beta ticks two checklist items and sets Preparing; the API has exactly those two done and preparing.
4. Awarded with no amount shows the API's message. With $240,000 the API has it awarded at 24000000 cents with the checklist kept.
5. The awarded count and total match the API, and Closed shows the award.
6. Sources lists six links.
7. Alpha's token cannot read Beta's bids.

The accessibility test covers the bids, add and sources tabs.

## Commands and results

Builder results:
- Unit: 8 pass.
- Typecheck: clean.
- Web export: builds.
- End-to-end: 49 of 49 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh.

## Limits

Automatic search of SAM.gov needs a SAM.gov key and the hosted platform, as on the website.

## Escalation

None.
