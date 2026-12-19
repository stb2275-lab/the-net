# RR-M119 Academy on the phone: categories, instructors, live class and quiz builder

## Finding

Website RR-179 gave the Academy 20 categories and 35 THE NET starter courses with quizzes. It added Apply to teach (as an individual or for a member business, with categories, credentials and a disclosure), office approval by category, a Taught by or Presented by THE NET line on each course, a live class link from Events, four statements an instructor confirms before sending a course in, and a quiz typed on screen. The phone had 14 categories, let any member create a course, showed the instructor's name only and took quizzes only through the API. Course creation on the phone now fails with instructor_required.

## Status

READY FOR VERIFICATION

## Commits

acaa92b, one commit with RR-M119 and RR-M120, on top of be3c8f8, the merge of website 98c0dc1 (RR-175 to RR-179) into 74d9fd3.

## Baseline commit

be3c8f8. At the base commit the Classroom has no Teach tab and Courses I teach shows the course form to every member, so end-to-end test 47 (classroom) fails at teach-first, and the Academy page still shows the fourteen subjects and the empty card. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/api/src/routes/v1/classroom.ts, packages/db/migrations/0139 to 0141 and apps/web/app/portal/classroom/page.tsx, apps/web/app/academy/page.tsx, apps/web/lib/academy.ts at website 98c0dc1.

1. Categories follow the website's 20, in its order and with its names, in English and Spanish. The Courses tab has All plus one chip per category (?category=) and the education-only line.
2. Each course shows who teaches it from the API's teacher record: Presented by THE NET, Taught by name, Taught by name of business, or Taught by name, a THE NET partner.
3. New Teach in the Academy tab: How teaching works (four steps), the instructor profile with its status, office note, approved categories, credential checks and courses, and the apply or update form (as myself or for a member business the member owns or manages, name, bio, experience, website, categories, disclosure, three credentials). A suspended instructor sees the website's line instead of the form.
4. Courses I teach shows the create form only to an approved instructor, with only the approved categories; otherwise it shows Apply to teach first. The free access label and the approval note use the website's new words.
5. The course screen shows the office note on a returned course, the live class with a button to its event, the four statements before Send for approval (sent as confirm), the confirmation date, and the teacher panel (business, bio, checked credentials with the date, disclosure, education-only line).
6. Editors link a live class to a coming event that is not canceled (POST /courses/:id/live). The lesson form adds Quiz with the quiz text box and the website's help line (quizText), and the media kinds read Video link, Document link and Audio link.
7. The public Academy page lists the published courses by category with the teacher line and lesson count, and Teach in the Academy opens the Teach tab, or sign-in for a visitor.
8. Notice links /portal/classroom?tab=teach and ?cat=<key> open the matching phone tab. The office's Instructor applications tab stays on the website.

## Root cause

Coordinator relay at 02:01 UTC on December 19 (website RR-179 to match on the phone).

## Changed files

1. apps/mobile/src/lib/academy.ts, src/components/academyteach.tsx, src/components/courseextra.tsx (new)
2. apps/mobile/app/business/classroom.tsx, app/business/course/[id].tsx, app/academy.tsx, app/business/networking.tsx
3. apps/mobile/src/lib/links.ts, src/lib/strings.ts
4. apps/mobile/test/unit/lib.test.mjs, test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 444f4508.

## Acceptance tests

1. End-to-end test 47 (classroom): Beta sees Apply to teach first, applies on the phone with two categories, a disclosure and a credential, and the API record is compared. The office approves Grant writing and checks the credential through the API. The phone then shows Approved to teach and Checked, offers only the approved category, shows the teacher line, checked credential and disclosure, adds a quiz typed on screen, links a live class, refuses to send until the four statements are ticked, sends, and the API shows the attestation and the parsed quiz. The rest of the test (publish, completion, certificate, mentorship) runs as before.
2. Test 89 (academy and community): the public Academy lists every published course from the API, a starter course reads Presented by THE NET with its lesson count, and Teach in the Academy opens the Teach tab, or sign-in for a visitor.
3. Test 126 (new): the category chips filter the list to the API's courses with the teacher line, and an empty category shows the website's line.
4. Unit tests: two new link checks for ?tab=teach and ?cat=. Unit tests: 10 of 10 pass. The full run at this commit is 127 of 127.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 127 of 127 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
