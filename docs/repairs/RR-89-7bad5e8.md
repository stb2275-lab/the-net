# Repair report RR-89: My Numbers counts page views, visitors and the other activity figures

Date: 17 December 2026

## Finding

PROMPT 14 My Numbers tracking lines: S25-0480 "Track: Business profile views", S25-0481 "Track: Unique visitors", S25-0485 "Track: Post engagement", S25-0486 "Track: Product views", S25-0487 "Track: Service inquiries", S25-0488 "Track: Website clicks" (Partly built), S25-0493 "Track: Event registrations", S25-0494 "Track: Event attendance", S25-0495 "Track: CRM leads", S25-0496 "Track: Qualified opportunities" (Partly built)

## Status

READY FOR VERIFICATION

## Commits

7bad5e8

## Baseline commit

7fc41e2

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

Views: 0082 page_views keeps one row per visitor per Central day per public member page (/m/slug) or public showcase item (/exchange/ask/id), with a one-way daily code made from a server key, the day, the connection address and the browser name; the address itself is never stored. POST /v1/pages/views {kind profile with slug, or listing with listingId} answers 204; search engines, link previews, empty browser names and the business's own people are not counted; an unknown or unlisted page or an unpublished item answers 404. The website sends it from a ViewBeacon on those two pages through /api/view. Only the business's own people can read its rows. My Numbers (/v1/revenue-reports/metrics, records, CSV, /portal/numbers) gains an Activity group of ten figures with definitions and records: Profile views, Unique visitors (different visitors a day, summed over the days), Product and service views, Service inquiries (member inquiries, guest inquiries and page questions, with the split), Website clicks (tracked link clicks, bots left out), Event registrations (confirmed people for events the business organized), Event attendance (people checked in), CRM leads (contacts added), Qualified opportunities (opened in the period and won, or open at 40 percent or higher), Social media engagement (reactions and published comments on the business's posts, with the split). All dates in Central time.

## Root cause

My Numbers showed revenue and networking figures only; nothing recorded page or showcase views, and the existing inquiry, click, event, lead, opportunity and post records were not counted by period.

## Changed files

packages/db/migrations/0082_page_views.up.sql and .down.sql; apps/api/src/routes/v1/pages.ts (POST /views); apps/api/src/lib/revenue-metrics.ts (Activity group); apps/web/app/api/view/route.ts; apps/web/components/ViewBeacon.tsx; apps/web/app/m/[slug]/page.tsx; apps/web/app/exchange/ask/[id]/page.tsx; apps/web/app/portal/numbers/page.tsx; apps/api/test/page-views-activity.test.ts; apps/api/test/revenue-metrics.test.ts (29 metrics, 30 CSV lines); apps/web/test/page-views.test.mjs; apps/web/test/revenue-page.test.mjs (29 metrics).

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (13 files, 322 insertions, 5 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/page-views-activity.test.ts: the same browser twice counts once; a second browser counts; Googlebot and an empty browser name do not; the owner signed in does not; another signed-in member does; an item view counts once; unknown page 404, listing without id 400, archived item 404; today's figures read Profile views 3, Product views 1, Unique visitors 3. Hand counts for 2026-01-01 to 2026-03-31 on a fresh business: Profile views 2, Product views 2, Unique visitors 3 (April view left out), Service inquiries 2 with "1 from members, 0 from guests, 1 from your pages" (December inquiry left out), Website clicks 2 (bot click left out), Event registrations 3 (canceled left out), Event attendance 2, CRM leads 2 (November left out), Qualified opportunities 2 (40 percent open and won; 20 percent and lost left out), Social media engagement 3 "2 reactions, 1 comments" (removed comment left out); records rows checked for views, visitors, inquiries, attendance, opportunities and engagement; CSV includes the new rows; another member gets 403. apps/web/test/page-views.test.mjs: a new member's page opened twice by one browser and once by another, its item opened once, and the owner's own visit give Profile views 2, Product views 1, Unique visitors 2 on My Numbers under Activity, with the definition, all ten rows present, and the item listed in the records.

## Escalation

Data: one new table in the development database; no record is changed or removed. A one-way daily visitor code is kept, never the address. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Views are written by a public, rate-limited route (60 a minute per address) to one table with no other effect.

## Rollback

git revert 7bad5e8 and run the 0082 down migration.

## Remaining items

Views of a member's own website outside THE NET are not tracked; Website clicks counts THE NET tracked links. Showcase items have no public detail page other than /exchange/ask, so product views count that page.

## Verification packet

Commits: 7bad5e8. Baseline: 7fc41e2. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 7fc41e2 7bad5e8 apps/api/test/page-views-activity.test.ts
scripts/repairs/webbase.sh 7fc41e2 7bad5e8 OUT apps/web/test/page-views.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× counts a visitor once a day, leaves out bots and the business itself, and refuses unknown pages 6ms
     × match hand counts for January to March 2026 and list their records 49ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 204 // Object.is equality
 Test Files  1 failed (1)
      Tests  2 failed (2)

apps/web at 7fc41e2, tests from 7bad5e8, API at head
not ok 1 - page and showcase views are counted once per visitor and shown under Activity in My Numbers
  expected: 2
  actual: 0
# pass 0
# fail 1
```

Head: API at 7bad5e8: 86 test files, 430 tests passed. Web: 79 of 79 passed (revenue-page.test.mjs metric count updated from 19 to 29 with the reason, then 2 of 2). Type check (npx tsc --noEmit -p . in apps/api) clean.
