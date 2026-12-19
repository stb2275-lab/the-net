# Repair report RR-M68: CRM Texas businesses tab on the phone

Date: 18 December 2026

## Finding

The website's CRM has a Texas businesses tab (/portal/crm?tab=texas), built on Steven's 16 December 2026 ask "in the CRM make sure we can market all buisness in the texas area". Owners and managers load a business list from a CSV file, save regions, choose businesses by state, county, city, ZIP, NAICS, name, region or list, add them to Prospecting, mark do not contact and download the list for mail or ads. The phone had none of this.

## Status

READY FOR VERIFICATION

## Commits

0fe6f3e, on top of 8dcf929 (RR-M65 to RR-M67 reports).

## Baseline commit

8dcf929. At the baseline the CRM has no crm-tab-texas tab and /business/crm?tab=texas opens the contacts tab, so end-to-end test 81 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it" and 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Coordinator keep-alive, 18 December 2026 02:13 UTC: move on to the next unfinished items.

## Expected behavior and source

Source: apps/web/app/portal/crm/texas.tsx and apps/api/src/routes/v1/crm-texas.ts.

1. Four counts: businesses loaded (the sum of the API's list sources), businesses matching the filter, counties in the list and saved regions.
2. Load a list, for owners and managers: the website's note on the Texas Comptroller file, a CSV file chosen on the phone, a list name and the right-to-use confirmation. The website's checks and messages, in the same order: no file, no confirmation, no list name, a file over 4 MB, and a file with no business name column, which lists the file's columns. The API's import preview runs first and the commit second, and the result reads "Loaded N new businesses and refreshed N. N rows were skipped".
3. Saved regions with Show and, for owners and managers, Delete, and a new region from comma lists of counties, cities and 3 to 5 digit ZIP prefixes, with at least one place required.
4. The filter: state, county or county code, city, ZIP codes or prefixes, NAICS code or prefix, name contains, saved region and list. Clear resets it.
5. Results: an empty state for no list and for no match, county chips when more than one county matches, Add all N to Prospecting, Download CSV (the API's own export, which never holds do-not-contact businesses), the note that nothing is sent from here, each business with list name, address, county, NAICS and In Prospecting, Add to Prospecting, and Do not contact with a required reason. Pages of 50 with Previous 50, Next 50 and "Showing a to b of n".
6. The Do not contact list with reasons and Remove the mark.
7. Every team member sees the list. Loading, regions, Prospecting, marks and the download are for owners and managers, as the API enforces.
8. /portal/crm?tab=texas opens the tab. Wording is in English and Spanish (usted).

## Root cause

The phone's CRM did not have the website's Texas businesses tab.

## Changed files

1. apps/mobile/src/components/crmtexas.tsx (new)
2. apps/mobile/app/business/crm.tsx
3. apps/mobile/src/lib/links.ts
4. apps/mobile/src/lib/strings.ts
5. apps/mobile/test/unit/lib.test.mjs
6. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the six above. Change limit: 6 files, 476 insertions, 5 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts e0ef5c88.

## Acceptance tests

Unit test: /portal/crm?tab=texas opens the tab and routeFor writes it.

New end-to-end test 81, "Texas businesses in the CRM on the phone":
1. The matching count equals the API total, with the no list state when the business has none.
2. Load with no file, then without the confirmation, then without a list name, each shows the website's message. A file with only Person and Email columns is refused with "Columns in the file: Person, Email."
3. A Comptroller-style file of four rows, one repeated, loads 3 new businesses with 1 skipped. The API total rises by 3, the card count matches, a 9 digit ZIP is stored as 76102-1234 with county 220 and NAICS 323111, and the card shows that address.
4. City Plano matches the API's count.
5. A ZIP prefix of 75 is refused. A region of counties 043 and 057 is saved, which the API confirms, and Show lists exactly the API's businesses for that region.
6. One business is added to Prospecting, shows In Prospecting, and the API agrees.
7. Do not contact without a reason is refused. With a reason the business moves to the Do not contact list with the reason, leaves the API's list and the phone shows no match.
8. Add all on the region adds the rest, with the message "1 were already there and 0 are marked do not contact".
9. The CSV download is business-list.csv and byte for byte the API's export for the region, without the marked business.
10. The mark is removed, which the API confirms, and the region is deleted.

The accessibility test also covers the Texas businesses tab.

## Commands and results

Builder results:
1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 82 of 82 pass on a fresh database, about 615 seconds. Run with bash /home/user/run/fresh-e2e.sh, with a per-file limit of 1,500,000 ms.

## Escalation

None.
