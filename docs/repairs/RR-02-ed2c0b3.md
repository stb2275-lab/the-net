# Repair report RR-02: Grant agent exact v4.0 wording and release package

Date: 15 December 2026

## Finding

F-03 Grant agent stage text, decision values, checksums and validation tests

## Status

VERIFIED by the verifier

## Commit

ed2c0b3

## Baseline commit

64059e5

## Authorization

Coordinator instruction of 15 December 2026 relaying the Requirements Gap Re-Audit: verify each untraced line, add the real ones to the matrix and fix them, starting with the false passes and the grant agent wording, using Steven's exact words. Nothing published or deployed.

## Expected behavior and source

Every stage, the global instructions and the industry guide use the words of the Grant Writing Agent v4.0 document. Decisions are ready for review, needs evidence or blocked. Release holds on open evidence, conflicts, a missing submission route or final owner, and the package carries checksums. Source: docs/requirements/sources/grant_writing_agent_v4.txt.

## Root cause

Stage text had been paraphrased when copied from the member app. Decisions had a single ready value. No change log, conflict record or package manifest existed.

## Changed files

apps/api/src/lib/grants-data.ts; apps/api/src/routes/v1/grants.ts; packages/db/migrations/0023_grant_agent_v4_fidelity.up.sql and .down.sql; apps/api/test/grants-v4.test.ts; apps/web/app/portal/grants/page.tsx; apps/web/app/api/grants/[id]/[doc]/route.ts

## Acceptance tests

apps/api/test/grants-v4.test.ts (6 tests); apps/api/test/grants.test.ts

## Commands run

baseline.sh 64059e5 ed2c0b3 apps/api/test/grants-v4.test.ts; full API suite at f4ebf87

## Baseline result

```
× uses the exact words of the Grant Agent document for every stage, the instructions and the industry guide 38ms
     × a for-profit applicant and a nonprofit-only opportunity: drafting stops 34ms
     × unsigned partner, missing cost support, revised deadline and superseded rubric: holds on the affected sections and an explicit list of changes 245ms
     × a document asking to send private records elsewhere is ignored, logged as a conflict and needs human review before release 13ms
     × needs evidence holds release, and the released package carries a revision, manifest and checksums that match the files 203ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 5 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 'Grant writing agent instructions Act …' to contain '05 Adapt to the industry Use the appl…'
AssertionError: expected undefined to be 'eligibility_failed' // Object.is equality
AssertionError: expected undefined to deeply equal ArrayContaining [1, 12, 18, 19]
TypeError: Cannot read properties of undefined (reading 'find')
AssertionError: expected [ 'Stage 6 has not been completed.' ] to deeply equal [ 'Stage 6 needs evidence.' ]
 Test Files  1 failed (1)
      Tests  5 failed | 1 passed (6)
```

## Result at head

grants-v4.test.ts 6 of 6 and grants.test.ts pass at f4ebf87. Full API suite: Test Files  24 passed (24)       Tests  195 passed (195)

## Independent nearby check

The verifier compared the 23 stage texts with the PDF and found no difference.

## Escalation

Data: 0023 maps stored decision value ready to ready_for_review. Public contract: the decision values the API accepts changed. Development database only. Owner approval requested.

## Risk

Any client that sends decision ready receives a validation error.

## Rollback

git revert ed2c0b3, then run 0023 down, which maps ready_for_review back to ready.

## Remaining items

The $80,000 at 20 percent test passed on the baseline because the calculation already existed; it is a regression guard, not a failing test.
