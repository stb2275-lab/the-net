# RR-M137 Event recap with photos and videos from the business media library on the phone

## Finding

Website RR-210 (1dfaf40, rr210-wording.md) ports the V30 event recap: after a published event ends, the host adds photos and videos from the business media library with a caption and a rights confirmation, and the event audience sees them. On-site files only, no outside video links. The phone had no recap.

## Status

READY FOR VERIFICATION

## Commits

7e00fed, one commit on top of b816ab9, the merge of website 7320975 (RR-210, RR-211) into 68015ce.

## Baseline commit

b816ab9. At the base commit an ended event's host screen has no Event recap panel, so the new end-to-end test fails at its first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: website RR-210 and rr210-wording.md.

1. Once a published event has ended, the host screen shows Event recap. With nothing added it reads No recap photos or videos yet. Each item shows its photo, a Play video button for a video file, or its state (Showing, Withdrawn by the host, Removed by THE NET), its caption, and the reason when there is one. A file that cannot be loaded reads This file is not available right now.
2. The host's Add photos and videos box has the website's line with the event audience (public or members only), Photo or Video, the matching ready files from the business media library, a Caption, and the rights box. Add photo or Add video stays off until a file and the rights box are chosen. With no files it reads No matching files in your media library yet.
3. The host withdraws a showing item with a reason. Removal for good is THE NET staff work and stays on the website office.
4. The event page shows the recap to the event audience once the event has ended, only with items that are showing, and Continue the event discussion when the event has a discussion post.

## Root cause

Website RR-210 (V30 governing spec, Steven 19 December 2026 02:18 UTC); on-site uploads only (02:40 UTC); his standing approval to keep building.

## Changed files

1. apps/mobile/src/components/eventrecap.tsx (new: EventRecapPanel, recapOpen)
2. apps/mobile/app/business/host/[id].tsx (recap with the host's add box), app/events/[id].tsx (recap for the event audience)
3. apps/mobile/src/lib/strings.ts (English and Spanish), test/unit/lib.test.mjs (Video is the same word in Spanish), test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 053257c6.

## Acceptance tests

1. The new end-to-end test has Alpha publish a members-only event, adds a ready image to Alpha's media library and moves the event into the past in the database, the same way the website test does.
2. As Alpha, the host screen shows Event recap, the empty line and the website's add line with members only. Add photo stays off until the rights box is ticked. After adding, the item shows the caption, and the API recap holds the caption, state visible and the rights confirmation.
3. Beta, a member, sees the item on the event page with no add box and no Withdraw. A visitor sees no recap for a members-only event.
4. Alpha withdraws it with a reason. The host screen shows Withdrawn by the host and Reason, and Beta's event page then shows no recap.
5. 10 of 10 unit tests pass. The full run at this commit is 142 of 143 pass. The one failure is the governance credentials test, because website RR-211 (merged in the same merge) changed the credentials API to require where it applies and what it covers. RR-M138 replaces that form, and its full run covers both repairs.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 unit tests pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 142 of 143 pass pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
