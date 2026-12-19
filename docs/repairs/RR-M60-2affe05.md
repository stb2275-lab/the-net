# Repair report RR-M60: About THE NET on the phone

Date: 18 December 2026

## Finding

The website's public /about page describes THE NET as a business network ecosystem. It covers six points: by application, visibility first, revenue members report, private by default, a working community, and members buy from members. The phone had no About screen, and links to /about did not open on the phone.

## Status

READY FOR VERIFICATION

## Commits

2affe05, on top of a38f4e3. a38f4e3 merges website RR-107 and RR-108 into the branch. RR-M59 is at 9e7c1fc.

## Baseline commit

a38f4e3. At the baseline Discover has no discover-about button, so end-to-end test 75 fails at its About step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026: 05:43:18 UTC "Do it" and 13:04:17 UTC "Don't ask me for no approvals. Just keep going." Standing approval S-09.

## Expected behavior and source

Source: apps/web/app/about/page.tsx.

1. A new screen at /about works with or without a session.
2. It shows the website's eyebrow, headline and lede, and the six points with the website's English wording, word for word. The wording is also in Spanish (usted).
3. A visitor sees the apply button, which opens the website's /join. Signed-in members do not see it.
4. "Contact the office" opens /contact.
5. Discover has an About THE NET button.
6. The link /about opens the screen.

## Root cause

The phone's public screens did not yet include About.

## Changed files

1. apps/mobile/app/about.tsx (new)
2. apps/mobile/app/(tabs)/discover.tsx
3. apps/mobile/app/_layout.tsx
4. apps/mobile/src/lib/links.ts
5. apps/mobile/src/lib/strings.ts
6. apps/mobile/test/unit/lib.test.mjs
7. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the seven above. Change limit: 7 files, 60 insertions, 5 deletions.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 30d42cd3.

## Acceptance tests

Unit test: /about parses to its screen, and routeFor returns /about.

End-to-end test 75 is extended. It is now named "Event Gallery, About THE NET and the membership office form".
1. Signed-in member:
   1. Discover opens /about, which shows the headline and six points.
   2. "Private by default" has its text.
   3. There is no apply button.
   4. "Contact the office" opens /contact.
2. A visitor with no session sees the apply button on /about.

The accessibility test now also covers /about.

## Commands and results

Builder results:
1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 76 of 76 pass on a fresh database, run with bash /home/user/run/fresh-e2e.sh.

## Escalation

None.
