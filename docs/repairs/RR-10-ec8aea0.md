# Repair report RR-10: Story sections edited in English or Spanish

Date: 15 December 2026

## Finding

F-05 Spanish story sections cannot be edited on the website

## Status

VERIFIED by the verifier with one limitation: the locale field was checked by reading the code

## Commit

ec8aea0

## Baseline commit

c2309a4

## Authorization

Coordinator instruction of 15 December 2026 relaying the Requirements Gap Re-Audit: verify each untraced line, add the real ones to the matrix and fix them, starting with the false passes and the grant agent wording, using Steven's exact words. Nothing published or deployed.

## Expected behavior and source

Eleven story sections in English and Spanish, editable by the member. Source: Master Build Prompts, Story Studio.

## Root cause

The profile editor read and posted locale en only.

## Changed files

apps/web/app/portal/profile/page.tsx; apps/web/test/profile-spanish.test.mjs

## Acceptance tests

apps/web/test/profile-spanish.test.mjs, run against next start with the API running

## Commands run

Baseline: profile page file from c2309a4 with every other file at ec8aea0, next build and next start, then node --test test/profile-spanish.test.mjs. Head: npm test in apps/web.

## Baseline result

```
Baseline: apps/web/app/portal/profile/page.tsx as of c2309a4, all other files at ec8aea0
    TestContext.<anonymous> (file:///home/claude/the-net/apps/web/test/profile-spanish.test.mjs:21:10)
# pass 0
# fail 1
```

## Result at head

Web suite at ec8aea0: # pass 9 # fail 0

## Independent nearby check

The English view shows the Spanish text beside each section, and the English form still posts locale en.

## Escalation

None. Web page only.

## Risk

None identified.

## Rollback

git revert ec8aea0.

## Remaining items

The public member page language switch is outside this finding.
