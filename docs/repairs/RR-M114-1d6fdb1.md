# RR-M114 Members I choose invites, what to ask each assistant, room whiteboards

## Finding

Website RR-169 changed three things. Event invites gained Members I choose, which finds members by name or business and adds them as removable chips (audit E-09). Each AI assistant now has one line on what to ask it (audit F-23). Each collaboration room now lists its own whiteboards (audit N-08), and the Whiteboard purpose line says so. The phone had no Members I choose invite, no what-to-ask lines and no room whiteboard list.

## Status

READY FOR VERIFICATION

## Commits

1d6fdb1, one commit on top of 2b07262, the merge of website d76eaeb (RR-169) into 6b384d4.

## Baseline commit

2b07262. At the base commit the host screen has no aud-selected choice, so end-to-end test 121 fails there. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/web/components/portal/InviteAudience.tsx, apps/web/app/portal/agents/page.tsx, apps/web/app/portal/rooms/page.tsx and apps/web/app/portal/whiteboard/page.tsx at website d76eaeb, and /mnt/project-files/the-net-platform/website/rr169-wording.md.

1. The host screen's Send instant invites card gains Members I choose. A Find a member box searches the member list (/v1/classroom/members) by name or business. Add, or tapping a match, adds the member as a chip, and tapping a chosen chip removes it. Send stays off until at least one member is chosen, and only the chosen members are sent to the API (userIds). The City box and the industry chips still show only for their own choice.
2. Each assistant on the AI assistants screen shows the website's line on what to ask it.
3. A Room whiteboards card in each room lists the boards made for that room, each opening it on the Whiteboard screen. It also has the website's line on starting a board and a button to the Whiteboard screen.
4. The Whiteboard purpose line adds "Room boards are also inside each room." The earlier copy of the same sentence under it was removed so the line shows once.
5. The partner link guard (migration 0134) is a database rule; the phone only sends the partner link when registering, so nothing changes there.
6. The wording is in English and Spanish.

## Root cause

Website RR-169 relay.

## Changed files

1. apps/mobile/app/business/host/[id].tsx
2. apps/mobile/app/business/agents.tsx
3. apps/mobile/app/business/room/[id].tsx
4. apps/mobile/app/business/whiteboard.tsx
5. apps/mobile/src/components/ui.tsx (ListItem note line, Chip hint)
6. apps/mobile/src/lib/strings.ts
7. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 444f4508.

## Acceptance tests

1. End-to-end test 121 creates a members event and opens it on the host screen. It checks that Send stays off with no member chosen. It adds a member through Find a member, removes the chip, adds the member again from a match, and sends. The result reads "Invites sent: 1. Already invited or opted out: 0." and the API summary shows one invitation.
2. The same test checks that the count of what-to-ask lines matches the agents from the API that have a line, and it reads the marketing assistant's line.
3. It opens a new room and reads the empty Room whiteboards card and the start line. It adds a room board through the API and follows the card to that board on the Whiteboard screen.
4. Test 118 now reads the new Whiteboard purpose line.
5. The full run at this commit is 122 of 122.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 122 of 122 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
