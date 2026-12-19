# Repair report RR-M39: testimonials, portfolio projects and team on My Profile in the mobile app

Date: 17 December 2026

## Finding

The website's My Profile page, /portal/profile, also lets a member business:

1. Add a testimonial with the giver's name, relationship, words, any material connection, date received and how permission was given, and see each testimonial's review status.
2. Keep a portfolio of completed projects: add, edit and remove each one, with completion date, city, client name only when the client agreed to be named, an https link, who can see it and its order on the page.
3. See its team and CRM roles. The owner adds a person by the email of their THE NET account as manager, sales representative or assistant, changes a role, and removes a person.

RR-M38 brought My Profile to the phone without these three parts.

## Status

READY FOR VERIFICATION

## Commits

0c03bcd, on top of 6390db1 (RR-M38 report).

## Baseline commit

6390db1. At the baseline My Profile has no testimonial form, so end-to-end test 55 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only.

## Expected behavior and source

Sources:
1. apps/web/app/portal/profile/page.tsx and apps/web/app/portal/profile/team.tsx.
2. POST /v1/pages/:id/testimonials, GET /v1/pages/:id/edit, and GET, POST, PUT and DELETE /v1/pages/:id/projects in apps/api/src/routes/v1/pages.ts.
3. GET, POST and DELETE /v1/businesses/:id/team in apps/api/src/routes/v1/businesses.ts (website RR-83).

On the phone, below the story sections:

1. Testimonials lists each one with Waiting for review, Approved or Not approved. The add form takes the six website fields with the six relationships. An employee or partner testimonial is stopped until the material connection is described. The note on review and the FTC Endorsement Guides, 16 CFR Part 255, is shown in the website's words.
2. Portfolio and completed projects lists each project with who can see it. Edit project opens the same fields as the website, with Save project and Remove project. A client name without the consent switch is stopped, and a link must start with https://. Dates are written year-month-day.
3. Team and CRM roles lists each person with their role, and marks the member as you. The owner sees the email field, the three assignable roles, Add or change role, and Remove beside each person other than the owner. Others see that only the owner adds or removes people. The five role descriptions and the account note are in the website's words.

English and Spanish.

## Root cause

Not part of RR-M01. RR-M38 listed these as the next phone repair.

## Changed files

1. apps/mobile/src/components/profileextra.tsx (new)
2. apps/mobile/app/business/profile.tsx
3. apps/mobile/src/lib/strings.ts
4. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the four above. Change limit: 4 files, 303 insertions, 2 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

End-to-end test 55, as Beta:

1. An employee testimonial without a material connection is stopped with the phone's message. With the connection it is sent for review. GET /v1/pages/:id/edit has it pending with relationship employee, the connection and received date 2026-12-10. The phone shows Waiting for review.
2. Gamma gets 403 adding a testimonial to Beta's page.
3. The admin approves it through the API. After reload the phone shows Approved.
4. A project with a client name and no consent is stopped. An http link is stopped. With consent, an https link and Members only, it is added. GET /v1/pages/:id/projects has every field as entered with sort 0.
5. The project is edited to a new summary, Only my business and order 5. The API has those values. Gamma gets 403 reading Beta's project list.
6. The team shows Beta as you and Owner. Beta adds Gamma's account as Assistant. The phone and the API show Gamma as assistant, Gamma's own team read gives myRole assistant, and Gamma can now read Beta's project list (200). Gamma as assistant gets 403 adding a person.
7. An email with no account is refused with an error message.
8. Remove takes Gamma off the team. The API no longer lists Gamma, and Gamma gets 403 on Beta's project list again.
9. The project is removed from the phone and is gone from the API.

The accessibility test already covers /business/profile, which now includes these panels.

## Commands and results

Builder results:
1. Unit: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 56 of 56 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh.

## Limits

1. Page photos and video stay on the website until file storage is set up.
2. Testimonial review stays with the network team in the admin area.

## Escalation

None.
