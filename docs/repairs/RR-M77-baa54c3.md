# Repair report RR-M77: Academy and Community pages on the phone

Date: 18 December 2026

## Finding

Two public website pages had no screen on the phone: the Academy page (/academy), which lists the course subjects, and the Community page (/community), which lists what the network offers between meetings and its nine levels. Links to either page from notices opened nothing on the phone.

## Status

READY FOR VERIFICATION

## Commits

baa54c3, on top of 76605d0.

## Baseline commit

76605d0. At that commit the phone has no discover-academy button, so end-to-end test 89 fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it" and 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09. On 18 December 2026 the verifier wrote at 08:20 UTC: "Keep going with your next item."

## Expected behavior and source

Source: apps/web/app/academy/page.tsx and apps/web/app/community/page.tsx.

1. Academy opens from Discover. It shows the website's heading and wording, the fourteen course subjects in the website's order, and the note that the first courses open with the founding class. A signed-in member with a business also gets a button to their Classroom.
2. Community opens from Discover. It shows the website's heading and wording and the six things the network offers: feed, classroom, calendar, members and map, levels, and resource library. The feed, classroom, calendar, and members and map cards open the matching phone screens. It also lists the nine levels from New Member to Founders Circle. A signed-out visitor gets Join the community, which opens the website's join page.
3. /academy and /community links open the new screens.
4. Spanish wording uses usted.

## Root cause

The phone had matched the website's working pages first. These two pages hold no data, so they had been left for later.

## Changed files

1. apps/mobile/app/academy.tsx (new)
2. apps/mobile/app/community.tsx (new)
3. apps/mobile/app/(tabs)/discover.tsx
4. apps/mobile/src/lib/links.ts
5. apps/mobile/src/lib/strings.ts
6. apps/mobile/test/e2e/app.e2e.mjs
7. apps/mobile/test/unit/lib.test.mjs

## Allowed files and change limit

Allowed files: the seven above. Change limit: 7 files changed, 187 insertions(+), 4 deletions(-).

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts e25392a5.

## Acceptance tests

New end-to-end test 89, "academy and community pages":
1. Academy shows 14 subjects, including Government contracting, and the founding class note. The Classroom button opens /business/classroom.
2. Community shows 6 features and the nine levels in order. There is no join button for a member. The Calendar card opens /events.
3. A signed-out visitor sees Join the community on Community and no Classroom button on Academy.

The axe accessibility pass now includes /academy and /community. The unit link test maps both paths.

## Commands and results

Builder results:
1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 90 of 90 pass on a fresh database, about 699 seconds. Run with bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None.
