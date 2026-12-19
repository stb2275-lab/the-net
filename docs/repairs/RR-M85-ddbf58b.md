# Repair report RR-M85: Room tasks on the phone

Date: 18 December 2026

## Finding

Website RR-141 (b844b49, C21-0211, migration 0118) added task assignments to collaboration rooms. GET /v1/spotlight/rooms/:id/plans now also returns the tasks, a summary and the people in the room. Tasks are added with POST /v1/spotlight/rooms/:id/tasks and changed with POST /v1/spotlight/rooms/:id/tasks/:tid.

1. A person in the room adds a task with a title, a person in the room to do it and an optional due date.
2. The person assigned, the person who added it or the room host marks it done or reopens it.
3. The person who added it or the host reassigns an open task.
4. A task past its due date is labeled Overdue. Each change is written to the room history, and the person assigned is told in the app.

The phone's room screen had milestones and meetings but no tasks.

## Status

READY FOR VERIFICATION

## Commits

ddbf58b, on top of 2c7a9ce, the merge of website b844b49 (RR-141).

## Baseline commit

2c7a9ce. At this commit the phone has no task-summary, so end-to-end test 98 fails at its first screen check. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/api/src/routes/v1/room-plans.ts and apps/web/app/portal/rooms/page.tsx.

1. The room screen shows Tasks after Milestones, with "(n) of (m) tasks done" or "No tasks yet".
2. Each task shows its title and status (Open, Overdue or Done). It also shows who it is for ("you" for the viewer), the due date, who added it, and who finished it and when.
3. Mark done or Reopen shows when the API allows the viewer to mark the task. Reassign shows when the API allows the viewer to reassign it, and lists the people in the room.
4. Add task has a title, the people in the room to choose from and an optional due date. The phone checks the title, the person and the date format before sending.
5. The room history names the task steps in words.
6. The wording is in English and Spanish.

## Root cause

The phone was built before website RR-141.

## Changed files

1. apps/mobile/src/components/roomplans.tsx
2. apps/mobile/src/lib/strings.ts
3. apps/mobile/test/e2e/app.e2e.mjs

## Allowed files and change limit

Allowed files: the three above. Change limit: 3 files changed, 94 insertions(+), 2 deletions(-).

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts bbea48bc.

## Acceptance tests

New end-to-end test 98, "room tasks on the phone":

1. Beta makes an open project room and Gamma joins through the API. The phone shows "No tasks yet" and one person choice for each person the API lists.
2. A task without a person is refused on the phone.
3. "Draft the flyer" for Gamma, due yesterday in Central time, shows Overdue and "For (Gamma's name)". The API's assignee, due date, status and canReassign match.
4. "Book the venue" for Beta, with no due date, shows Open and "For you", and the summary reads "0 of 2 tasks done".
5. Reassigning the flyer to Beta shows "For you", and the API's assignee is Beta.
6. Marking the venue done shows Done and who did it, and the summary reads "1 of 2". Reopening it brings back "0 of 2" and the API status open.
7. The history shows each task step, and its number of rows equals the API's.

## Commands and results

Builder results:

1. Unit tests: 8 pass.
2. Typecheck: clean.
3. Web export: builds.
4. End-to-end: 99 of 99 pass on a fresh database, in about 735 seconds. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None.
