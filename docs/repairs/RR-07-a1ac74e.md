# Repair report RR-07: Share reach stored, listed and totaled

Date: 15 December 2026

## Finding

F-11 Share log has no reach field

## Status

VERIFIED by the verifier

## Commit

a1ac74e

## Baseline commit

10e60cd

## Authorization

Coordinator instruction of 15 December 2026 relaying the Requirements Gap Re-Audit: verify each untraced line, add the real ones to the matrix and fix them, starting with the false passes and the grant agent wording, using Steven's exact words. Nothing published or deployed.

## Expected behavior and source

Log a share with post link, platform and reach; rows newest first showing platform, date and reach; a notice on how reach is measured. Source: Spotlight Network Website Layout Plan, Share Scoreboard.

## Root cause

The shares table (0014) had no reach column, and no route or page accepted reach.

## Changed files

packages/db/migrations/0027_share_reach.up.sql and .down.sql; apps/api/src/routes/v1/spotlight.ts; apps/api/test/share-reach.test.ts; apps/web/app/portal/scoreboard/page.tsx

## Acceptance tests

apps/api/test/share-reach.test.ts

## Commands run

scripts/repairs/baseline.sh 10e60cd a1ac74e apps/api/test/share-reach.test.ts; full API suite and web suite at ec8aea0

## Baseline result

```
× stores reach with the share, lets the poster update it, and totals given and received reach 34ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 201 to be 400 // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed (1)
```

## Result at head

share-reach.test.ts passes. Full API suite: Test Files  27 passed (27)       Tests  200 passed (200)

## Independent nearby check

spotlight.test.ts share scoreboard tests still pass, so recording a share without reach works as before.

## Escalation

None. New optional field, new list and update routes; no stored data changed.

## Risk

Reach is member entered. The page says it comes from the platform and is never estimated.

## Rollback

git revert a1ac74e, then run 0027 down.

## Remaining items

None.
