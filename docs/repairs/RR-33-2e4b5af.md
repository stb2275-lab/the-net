# Repair report RR-33: Share kit with intent, confirmed posts and tracked clicks kept apart

Date: 17 December 2026

## Finding

S-14

## Status

READY FOR VERIFICATION

## Commits

2e4b5af

## Baseline commit

26391d0

## Authorization

Source MBP 07 (Master Build Prompts v4, prompt 07): on published items, provide copy caption, copy link, download approved assets and native share where supported; members complete the post on their own account; fallback when native sharing is unavailable; never request social passwords, trigger engagement actions or require members to share; log share intent separately from member-confirmed posts; track outbound clicks only through approved destination links; expiration and withdrawal remove the item from the active feed and disable its share assets. Acceptance: approve and publish, share manually, distinguish intent, confirmed posting and tracked clicks; withdraw and verify assets and tracking link are disabled. Audit Section 15 lists S-14 as not built. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Share Kit page lists items that are approved, not withdrawn, not taken down and whose business is in standing, to active members only. Each item has Copy caption (with the tracked link), Copy link, Download (the approved asset), and Share (native share when the device has it, otherwise LinkedIn, Facebook, X and email share pages with the tracked link). Each kit button logs an intent row; a post counts only when the member records its public link (existing shares, now refused for an item that can no longer be shared); each member business gets one tracked link per item whose clicks are counted and sent to the approved destination. The featured business sees counts across all sharers, a sharer its own. The featured business withdraws an item with an optional reason: it leaves the library for other members, the Event Gallery and the kit, and its tracked links answer 404. Row security keeps a sharer intents and links from other members. Sidebar link Share Kit under Members; Withdrawn tag in the Content Library. Matrix row S-14 (status left to the verifier).

## Root cause

Shares could be recorded, but there was no kit, no intent log, no tracked links and no withdrawal.

## Changed files

packages/db/migrations/0043_share_kit.up.sql and .down.sql; apps/api/src/routes/v1/share-kit.ts; apps/api/src/routes/v1/spotlight.ts; apps/api/src/routes/index.ts; apps/web/app/portal/share/page.tsx, ShareKit.tsx, actions.ts; apps/web/app/s/[token]/route.ts; apps/web/app/portal/library/page.tsx; apps/web/components/portal/SideNav.tsx; apps/api/test/share-kit.test.ts; apps/web/test/share-kit.test.mjs

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (13 files, 431 insertions, 4 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/share-kit.test.ts (4 tests); apps/web/test/share-kit.test.mjs (copy link and caption checked on the clipboard, download points at the approved asset, channel fallback carries the tracked link, tracked link redirects and counts, recorded post, counts shown apart, featured business withdraws, link answers 404, item gone from the kit)

## Escalation

Data and contract: 0043 (library_items withdrawn columns, share_intents, share_links, app.item_shareable, app.item_owner, app.share_click), /v1/share-kit, POST /v1/spotlight/shares now refuses an item that can no longer be shared, GET /v1/spotlight/library hides withdrawn items from other members. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Nothing is posted to any social network; channel buttons open the network own share page in the member browser. Tracked links only ever send to the item approved https destination.

## Rollback

git revert 2e4b5af, then run 0043 down.

## Remaining items

Download opens the approved asset at its stored https address; THE NET does not host the files (file storage needs an S3-compatible bucket). Item expiration dates are not part of this change; withdrawal covers removal. The two-business spotlight approval workflow is a separate row (P-07).

## Verification packet

Commits: 2e4b5af. Baseline: 26391d0. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 26391d0 2e4b5af apps/api/test/share-kit.test.ts; webbase.sh 26391d0 2e4b5af with apps/web/test/share-kit.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× lists only approved items to active members 7ms
     × keeps share intent, confirmed posts and tracked clicks apart 4ms
     × another member cannot read the sharer intents or links directly 2ms
     × only the featured business withdraws; withdrawal disables the kit, the tracked link and new confirmed posts 6ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
TypeError: Cannot read properties of undefined (reading 'map')
TypeError: .toMatch() expects to receive a string, but got undefined
AssertionError: expected 404 to be 403 // Object.is equality
 Test Files  1 failed (1)
      Tests  4 failed (4)
--- web ---
apps/web at 26391d0, tests from 2e4b5af, API at head
not ok 1 - the share kit separates intent, confirmed posts and tracked clicks, and withdrawal disables it
# pass 0
# fail 1
```

Head: API at 2e4b5af: 41 test files, 285 tests passed. Web at 2e4b5af with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 34 tests, 34 passed, 0 failed.
