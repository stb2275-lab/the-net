# Repair report RR-M31: Classroom and mentorship in the mobile app

Date: 17 December 2026

## Finding

The website's Classroom page (/portal/classroom) has four tabs on /v1/classroom: Courses, Courses I teach, Levels and Mentorship. It also shows the member's own points and level, and opens one course with ?id=. The mobile app had none of this. A member could not take a course, answer a quiz, earn a certificate, build or submit their own course, see how points are earned, or ask for or give mentorship from the phone. Course published notices (/portal/classroom?id=) and mentorship notices (/portal/classroom?tab=mentors) opened the website instead of the app.

## Status

READY FOR VERIFICATION

## Commits

c2dff76, on top of d7a11d4 (RR-M30 report).

## Baseline commit

d7a11d4. At the baseline /business/classroom and /business/course/<id> render the not found screen, so end-to-end test 47 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it"; 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. Development database only. Steven's rule that there is no Skool-style leaderboard holds: the phone shows only the member's own points and the office's level and point tables, never a ranking of members.

## Expected behavior and source

The source is apps/web/app/portal/classroom/page.tsx and apps/api/src/routes/v1/classroom.ts.

Classroom is in the My Business menu.

The top card shows the member's points, level number and name, and the points needed for the next level, or that the top level is reached.

Courses lists published courses with category, instructor, lesson count, opening level and the member's progress.

Courses I teach lists the member's own courses with their status, and has the create form: title (3 or more characters), summary (10 or more), one of the 14 categories, who can take it, and opening level 1 to 9. It notes that an approver publishes it. Creating a course opens it.

The course screen shows category, status, instructor and summary, a locked notice when the member's level is below the opening level, the certificate number and date when earned, and Save when published. Each module lists its lessons with type, done mark and quiz score, release date or locked mark, text and media link. An open lesson in a published course has Mark complete, or the quiz questions with one choice each and Submit answers. The server scores quizzes, and a score below 70 percent is shown and not completed. Finishing the last lesson shows the certificate number. The course's editor adds modules, and adds text, video, document or audio lessons (a video, document or audio lesson needs an https link). A draft course can be sent for approval. As on the website, quizzes are not authored on the phone.

Levels lists the office's levels with their points, and how points are earned with the daily caps.

Mentorship lists accepting mentors with topics and open places, and has Ask with the member's goals. The Offer to mentor form takes topics, capacity 1 to 10 and accepting. Your mentorships shows the other person, status, the member's role, goals and milestones. The mentor has Accept and Decline on requests, and either side adds a milestone to an active mentorship.

Links: /portal/classroom with tab courses, mine, levels or mentors opens that tab, tab leaders opens Levels, and ?id=<course> opens the course. Saved courses open on the phone.

English and Spanish.

## Root cause

Not part of RR-M01.

## Changed files

apps/mobile/app/business/classroom.tsx (new), apps/mobile/app/business/course/[id].tsx (new), apps/mobile/app/(tabs)/business.tsx, apps/mobile/app/_layout.tsx, apps/mobile/app/business/notifications.tsx (comment only), apps/mobile/app/business/saved.tsx, apps/mobile/src/components/save.tsx, apps/mobile/src/lib/links.ts, apps/mobile/src/lib/strings.ts, apps/mobile/test/unit/lib.test.mjs, apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the eleven above. Change limit: 11 files, 360 insertions, 10 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged).

## Acceptance tests

Unit: parseLink gives the Classroom tabs, Levels for tab leaders, the course for ?id=<uuid>, and nothing for a bad id. routeFor gives /business/classroom?tab= and /business/course/<id>.

End-to-end test 47:
1. The points card matches GET /v1/classroom/points/me.
2. Beta creates a grants course on the phone and lands on it. The API has it as a draft at level 1 with Beta as editor.
3. Beta adds a module, a text lesson and a video lesson on the phone. Add stays disabled for the video until the https link is given, and the API has both lessons with body and link.
4. A quiz is added through the API. Beta sends the course for approval on the phone (API pending), and the admin publishes it.
5. Beta's course published notice links /portal/classroom?id=<course>. Tapping it on the phone opens the course, shown as Published.
6. Beta completes both lessons. Submit is disabled until the quiz question is answered. A wrong answer shows Score 0%, needs 70%. The right answer completes the course and shows the certificate number. The API has quiz score 100, the certificate number matches the public check (with the course title), and the points card shows the API's new points. The course row shows 3 done of 3.
7. Levels shows as many level and rule rows as the API returns, including Lesson completed: 2 points, up to 40 a day.
8. Gamma offers to mentor through the API, and Beta asks from the phone; Gamma's mentorships has the request. Beta offers to mentor on the phone with capacity 3; the API shows 3 open places. Alpha asks Beta through the API. Beta sees the request with its role, accepts and adds a milestone on the phone, and Alpha's mentorship is active with that open milestone.

The accessibility test covers the four Classroom tabs.

## Commands and results

Builder results:
- Unit: 8 pass.
- Typecheck: clean.
- Web export: builds.
- End-to-end: 48 of 48 on a fresh thenet_dev with RATE_LIMIT_MAX=3000, run with bash /home/user/run/fresh-e2e.sh.

## Limits

Level names come from the office's settings and show as entered. Course approval, level and point rule settings, and point adjustments are office tasks and stay on the website. Mentor private notes, ending a mentorship and marking milestones done are API actions the website does not offer either, so the phone matches the website and leaves them out.

## Escalation

None.
