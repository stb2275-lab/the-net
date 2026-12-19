# Repair report RR-227: Spotlight views, inquiries and conversions (C21-0186)

Date: 19 December 2026

## Finding

Register line C21-0186 (Prompt 08, Spotlight of the Month): "Track views, inquiries and conversions." Status Not built; evidence "spotlight views, inquiries and conversions not tracked". Questions from a Spotlight page were already stored (page_inquiries, page 'spotlight', feature_id since RR-86), but visits to a Spotlight story were not counted, and nobody could see visits, questions or deals that came from a Spotlight.

## Status

READY FOR VERIFICATION

## Commits

877cde0, 7df2aef

## Baseline commit

cf2cd68

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC. Steven, 19 December 2026 13:24 UTC: "finish building this thing all the way out so every single feature will work." Migration 0175 adds a check value and a function only; no records are changed or removed.

## Expected behavior and source

Database (0175_spotlight_results):
- page_views kind 'spotlight' (ref_id is the Spotlight feature).
- app.spotlight_results(feature) returns views, views7 (last 7 Central days), visitors, questions, questions7, wonDeals and wonValueCents. Only the featured business's owner or manager, or staff with spotlight.manage, may call it; anyone else gets 42501.
- A deal counts as won from the Spotlight when the business marks a CRM opportunity won for a contact who first asked through that Spotlight, and the win came after the question.

API:
- POST /v1/pages/views {kind: 'spotlight', featureId} counts a visit to a Spotlight shown on the website (published, expired or archived, show_web, with an interview), once per visitor per Central day. Bots and the business's own people are not counted (204 without a row). An unknown feature is 404; a slug with kind spotlight is 400.
- GET /v1/spotlight/features/results?businessId= lists the business's Spotlights that ran, each with results (owner or manager only; others 403).
- GET /v1/spotlight/features/admin adds results to each Spotlight that ran.

Website:
- Each Spotlight story on /spotlight and the home page sends one view (components/ViewBeacon kind spotlight, app/api/view).
- /portal/interviews panel "Your Spotlight results" (testid spotlight-results, rows spotlight-result): "N visits (N in the last 7 days) · N questions · N deals won", with "worth $X" when a deal was won, and a link to the questions. Explainer: "Visits count each visitor once a day on the website. Your own team is not counted. Questions are the ones people sent from your Spotlight page. Deals won are deals you marked won in your CRM for someone who first asked through your Spotlight."
- Office Spotlight tab row: "N visits, N questions, N deals won." (testid spotlight-admin-results).

## Root cause

Not built. View counting covered member pages, showcase items, sponsor pages and events, but not Spotlight stories, and no results view existed.

## Changed files

packages/db/migrations/0175_spotlight_results.up.sql, .down.sql (new); apps/api/src/routes/v1/pages.ts, spotlight.ts; apps/web/components/ViewBeacon.tsx, components/SpotlightList.tsx, app/api/view/route.ts, app/portal/interviews/page.tsx, app/portal/admin/page.tsx; tests apps/api/test/spotlight-results.test.ts (new), apps/web/test/spotlight-results.test.mjs (new).

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size, one migration.

## Fixture version

d5a8f4ab (sha256 of apps/api/test/helpers.ts, unchanged)

## Acceptance tests

New: apps/api/test/spotlight-results.test.ts (3 tests), apps/web/test/spotlight-results.test.mjs. Existing: spotlight, spotlight-wording, spotlight-schedule, spotlight-crm-source, event-analytics, page-inquiries (API); spotlight-schedule (web).

## Escalation

None.

## Risk

Low. A new view kind and a read-only function. Revenue figures are information only: the deal value is what the business entered in its own CRM.

## Rollback

git revert 7df2aef 877cde0, then migrate down 0175 (removes spotlight view rows only).

## Remaining items

The phone has no Spotlight results screen yet (phone thread told).

## Verification packet

Commits: 877cde0, 7df2aef. Baseline: cf2cd68. Fixture: d5a8f4ab.

```
scripts/repairs/baseline.sh cf2cd68 7df2aef apps/api/test/spotlight-results.test.ts   (fails at base)
cd apps/api && npx vitest run   (full)
scripts/repairs/webbase.sh cf2cd68 7df2aef <out> apps/web/test/spotlight-results.test.mjs   (fails at base)
```

### Repair session results (not independent)

spotlight-results.test.ts fails at cf2cd68 (expected 400 to be 204; run/repairs/ev/RR227-baseline.txt) and passes at head. Full API at 7df2aef: 776 of 776 (run/api-full-227.txt). Web spotlight-results.test.mjs fails at cf2cd68 (run/repairs/out/rr227-web.txt) and passes at head.
