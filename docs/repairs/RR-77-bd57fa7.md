# Repair report RR-77: Saved contact segments in the CRM

Date: 17 December 2026

## Finding

S25-0430 "Provide: Contact segmentation" (Partly built: tag filters built; saved segments not built)

## Status

READY FOR VERIFICATION

## Commits

bd57fa7

## Baseline commit

07a5ee5

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

A business saves a contact search (text, tag, owner, source; at least one) under a name that is unique in the business, ignoring case. The segment list shows each segment with its current contact count, worked out when it is read. GET contacts with segmentId applies the saved filter, and a search typed on top narrows it. The segment creator or an owner or manager deletes it. Another business cannot read the segments (403) or use a segment id against its own contacts (404). On /portal/crm the Contacts panel searches by text, tag and source, offers Save this search as a segment, shows segment chips with counts, opens a segment from its chip with what it filters on, and deletes it.

## Root cause

Contact search existed by text and tag only in the request; nothing stored a named search.

## Changed files

packages/db/migrations/0074_crm_segments.up.sql and .down.sql (crm_segments with row level security: read with CRM read, insert by CRM writers as themselves, delete by creator or owner or manager); apps/api/src/routes/v1/crm.ts (GET/POST /:businessId/segments, DELETE /:businessId/segments/:segmentId, segmentId on GET contacts); apps/web/app/portal/crm/page.tsx; apps/api/test/crm-segments.test.ts; apps/web/test/crm-segments.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (6 files, 197 insertions, 9 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/crm-segments.test.ts: empty filter gives segment_empty; a tag plus source segment saves; a same name in other case gives segment_name_taken; segment list gives All VIP 2 and VIP from events 1; contacts by segment give Ava, and Ava and Ben; q=Ben narrows to Ben; another business gets 403 on the list and 404 on the id; delete removes it and the id then gives 404. apps/web/test/crm-segments.test.mjs: search by tag and source on /portal/crm shows the one matching contact; saving shows a chip with count 1; the chip opens the segment with its filter text and the same contact; Delete segment removes the chip and the API no longer lists it.

## Escalation

Data: one new table; no existing rows changed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. A segment stores a filter only; counts and lists come from the contacts the reader can already see.

## Rollback

git revert bd57fa7 and migrate down 0074.

## Remaining items

The search form offers text, tag and source; owner is supported by the API but has no field on the page yet.

## Verification packet

Commits: bd57fa7. Baseline: 07a5ee5. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 07a5ee5 bd57fa7 apps/api/test/crm-segments.test.ts
scripts/repairs/webbase.sh 07a5ee5 bd57fa7 OUT apps/web/test/crm-segments.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× saves a filter, counts and lists its contacts, and deletes it 26ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 'Not Found' to be 'segment_empty' // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed (1)

apps/web at 07a5ee5, tests from bd57fa7, API at head
not ok 1 - a contact search is saved as a segment, reopened and deleted
# pass 0
# fail 1
```

Head: API at 43edb21: 77 test files, 412 tests passed. Web at 43edb21 (web unchanged by RR-78): 69 tests passed, 0 failed.
