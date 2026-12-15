# Repair report RR-06: Positive current month Spotlight check restored

Date: 15 December 2026

## Finding

F-13 Spotlight test no longer checks that a published feature is public

## Status

VERIFIED by the verifier

## Commit

f4ebf87

## Baseline commit

ae97f99

## Authorization

Coordinator instruction of 15 December 2026 relaying the Requirements Gap Re-Audit: verify each untraced line, add the real ones to the matrix and fix them, starting with the false passes and the grant agent wording, using Steven's exact words. Nothing published or deployed. F-13 raised by the Audit Playbook Compliance Review.

## Expected behavior and source

The suite publishes a current month feature and asserts it is listed, and asserts a future month feature is not. Source: playbook Verifier rule on weaker assertions.

## Root cause

64059e5 replaced the positive assertion with a negative one when the month rule was added.

## Changed files

apps/api/test/spotlight.test.ts

## Acceptance tests

apps/api/test/spotlight.test.ts, test a published current month feature is public (F-13)

## Commands run

baseline.sh ae97f99 f4ebf87 apps/api/test/spotlight.test.ts; mutation run with the public list changed to month < current month, against the new and the old test file

## Baseline result

```
Test Files  1 passed (1)
      Tests  8 passed (8)

The behavior was already correct, so the new test passes on the baseline code. Mutation evidence:
Mutation: public feature list changed from month <= current month to month < current month
     × a published current month feature is public (F-13) 49ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
      Tests  1 failed | 7 passed (8)

Same mutation, test file as of ae97f99:
      Tests  7 passed (7)
```

## Result at head

spotlight.test.ts 8 of 8 pass at f4ebf87.

## Independent nearby check

The mutation that hides current month features fails the new test and passes the old test file.

## Escalation

None. Test only.

## Risk

None.

## Rollback

git revert f4ebf87.

## Remaining items

None.
