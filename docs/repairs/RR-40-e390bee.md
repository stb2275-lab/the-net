# Repair report RR-40: Spotlight of the Month management: scheduling panel from the member profile, statuses, 24 months ahead, automatic publication and archiving, Spotlight History

Date: 17 December 2026

## Finding

P-01

## Status

READY FOR VERIFICATION

## Commits

e390bee

## Baseline commit

35971be

## Authorization

25-prompt specification Prompt 02 (S25-0045 to S25-0065: Spotlight of the Month management integrated with the CRM; Make Spotlight of the Month button on every eligible member's CRM profile; scheduling panel with member, title, featured business, cover photograph, introduction video, business story, featured products, featured services, publication date, expiration date, website visibility, mobile app visibility, social media distribution settings and approval status; schedule up to 24 months ahead; no overlapping months unless an administrator authorizes more than one; draft, pending approval, scheduled, published, expired and archived; automatic publication at the scheduled time; automatic archiving of the previous spotlight without deleting content or analytics), S25-0588, S25-0841 to S25-0844, S25-0894, C21-0167, C21-0168, C21-0353, CH-0028. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

A Make Spotlight of the Month button on each member in the Member Database and on CRM contacts linked to a member business, shown only to people who hold spotlight.manage; it opens the Admin console Spotlight panel with that member chosen. The panel records member, spotlight title, business story, approved interview, cover photograph link, introduction video link, featured products and featured services (the member's published listings), publication and expiration date and time in Central time (default: start of the month to start of the next), show on the website, show in the mobile app, social channels and message (recorded settings; nothing is posted automatically), and, for publishers, authorization for more than one member that month. Months from the current one up to 24 months ahead. Statuses: draft, pending approval, scheduled, published, expired, archived, withdrawn. Managers save and send for approval; only spotlight.publish holders approve, and only after the member consented to the interview; approval schedules it. Editing a scheduled spotlight sends it back for approval; published, expired and archived ones cannot be edited. The worker (every five minutes) publishes scheduled spotlights whose time has come, archives earlier published or expired spotlights with their content kept and notifies the featured business; spotlights past their expiry become expired. The public list (website, or ?channel=app for the app) shows published spotlights by their visibility switches; /spotlight shows the current spotlight with cover, featured products and services, and a Spotlight History list of published, expired and archived spotlights. The schedule panel lists every spotlight with status, times, visibility and social settings, with Send for approval, Approve and schedule, Return to draft and Withdraw. The earlier one-step Publish call is kept and now approves and schedules. Existing rows were migrated: publication at the start of their month, expiry at the start of the next; published rows for future months became scheduled.

## Root cause

Spotlight features had draft, published and withdrawn only, one per month by a unique key, no panel fields beyond story and video, and became visible by month comparison with no publication job or archive.

## Changed files

packages/db/migrations/0048_spotlight_schedule.up.sql and .down.sql; apps/api/src/routes/v1/spotlight.ts; apps/api/src/worker.ts; apps/web/app/portal/admin/page.tsx; apps/web/app/portal/database/page.tsx; apps/web/app/portal/crm/page.tsx; apps/web/components/SpotlightList.tsx; apps/api/test/spotlight-schedule.test.ts; apps/web/test/spotlight-schedule.test.mjs; apps/web/app/portal/monthly-reports/page.tsx (wording only: reports are built early on the 1st, not at 6 a.m. Central)

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (11 files, 450 insertions, 52 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/spotlight-schedule.test.ts (4 tests: every panel field saved, 25 months refused, listings of another business refused; submit, approve refused to a manager without publish, refused before consent, scheduled not public, edit returns to pending; month taken unless a publisher authorizes and the other spotlight is also shared; publication at the scheduled time through the sync job, previous spotlight archived with headline and story intact, one notification, app channel, expiry, history shows expired and archived, no edit after publication). apps/api/test/spotlight.test.ts (existing, still passes). apps/web/test/spotlight-schedule.test.mjs (button on the member profile opens the panel with the member chosen, every field filled, sent for approval, approved, schedule row shows statuses and settings, stored values checked, not public before its time).

## Escalation

Data and contract: 0048 (status values, unique month key replaced by a checked rule, new columns, read policy now includes expired and archived, write policy requires spotlight.publish for scheduled and published, notification event spotlight.published, existing rows migrated), routes GET /features/history, /features/admin, /features/can, /features/listings/:businessId, PATCH /features/:id, POST /features/:id/status, GET /features?channel. Worker queue spotlight.sync. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Medium. The publish call now schedules instead of publishing on the spot; publication happens at the publication time (immediately if that time has passed). The home page shows the first published spotlight rather than filtering by month.

## Rollback

git revert e390bee, then run 0048 down (rows created with allow_multiple for the same month must be withdrawn first because the unique month key returns).

## Remaining items

The cover is a link, not an upload. Social distribution is stored as settings; posting to outside platforms needs their accounts and app review. Spotlight analytics beyond existing share records are not added. The member app has its own version (R-47).

## Verification packet

Commits: e390bee. Baseline: 35971be. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 35971be e390bee apps/api/test/spotlight-schedule.test.ts; webbase.sh 35971be e390bee with apps/web/test/spotlight-schedule.test.mjs (restart the API first: interview requests allow 5 per day per address)
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× the scheduling panel saves every field; 24 months ahead is the limit; products and services must be the featured business's own 29ms
     × draft, pending approval and scheduled; only a publisher approves, and only after the member consents 6ms
     × one spotlight a month unless a publisher authorizes more than one 22ms
     × publishes at the scheduled time, archives the spotlight it replaces with content kept, expires at the end, and keeps all of them in Spotlight History 3ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected undefined to be 'too_far_ahead' // Object.is equality
AssertionError: expected 404 to be 200 // Object.is equality
AssertionError: expected undefined to be 'month_taken' // Object.is equality
 Test Files  1 failed (1)
      Tests  4 failed (4)
--- web ---
apps/web at 35971be, tests from e390bee, API at head
not ok 1 - an administrator schedules Spotlight of the Month from the member profile with every panel field; it stays hidden until its time
# pass 0
# fail 1
  error: |-
    locator.click: Timeout 30000ms exceeded.
    [2m  - waiting for getByTestId('make-spotlight').first()[22m
  name: 'TimeoutError'
```

Head: API at e390bee: 48 test files, 319 tests passed. Web at e390bee with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 39 tests, 39 passed, 0 failed (YouTube embed host blocked by this container, as before).
