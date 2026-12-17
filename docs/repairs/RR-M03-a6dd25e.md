# Repair report RR-M03: My Business features in the mobile app

Date: 17 December 2026

## Finding

Open items named in RR-M01: S25-0537 and S25-0538 (My Business in the app lacks the CRM, storefront, analytics and AI assistants) and S25-0552 (long lists in the app have no paging).

## Status

READY FOR VERIFICATION

## Commits

a6dd25e and the README and report commit after it, on top of merge f33452c, which brings in website-thenetdfw 8468ed4 (CORS methods PATCH, PUT and DELETE, needed by the web preview of the app).

## Baseline commit

f33452c. At the baseline the My Business menu has no CRM, Storefront, Business numbers or AI assistants entries, those routes render the not found screen, and the feed and directory load one fixed page with no Load more. The four new acceptance tests below and the extended route test fail there.

## Authorization

25-prompt specification Prompts 9 and 16 (S25-0537, S25-0538, S25-0552). Steven, 17 December 2026 05:43:18 UTC: "Do it". Steven, 17 December 2026 06:48:30 UTC: "Just build it out." Standing approval S-09. Development database only. No live AI calls: the AI provider stays off.

## Expected behavior and source

CRM uses /v1/crm/:biz/contacts (search, limit, offset), /contacts/:id (timeline, tasks, opportunities), POST /contacts with the API's duplicate check, POST /activities, GET, POST and PATCH /tasks, and GET /reports for the pipeline totals (owners and managers only; other roles see no totals). Storefront uses GET /v1/listings?manage=true, POST /v1/listings and POST /v1/listings/:id/publish, so publishing runs the same membership, prohibited terms and review checks as the website. Business numbers use /v1/revenue-reports/metrics by period (today, week, month, quarter, year, all time), /v1/growth-advisor and /v1/monthly-reports with the report shown section by section. AI assistants use /v1/agents, /v1/agents/:key/context, and GET, POST and DELETE /v1/agents/:key/chat; with the provider off the app says so and the Send button stays disabled. Paging: feed and listings by offset, CRM contacts by offset, the directory by the API's nextCursor. English and Spanish wording.

## Root cause

RR-M01 shipped the member-facing screens first; the business tools were listed as open.

## Changed files

apps/mobile/app/(tabs)/business.tsx, apps/mobile/app/(tabs)/discover.tsx, apps/mobile/app/(tabs)/feed.tsx, apps/mobile/app/_layout.tsx, apps/mobile/app/business/crm.tsx, apps/mobile/app/business/contact/[id].tsx, apps/mobile/app/business/store.tsx, apps/mobile/app/business/numbers.tsx, apps/mobile/app/business/report/[id].tsx, apps/mobile/app/business/agents.tsx, apps/mobile/app/business/agent/[key].tsx, apps/mobile/src/lib/usePaged.ts, apps/mobile/src/lib/crm.ts, apps/mobile/src/lib/types.ts, apps/mobile/src/lib/strings.ts, apps/mobile/test/e2e/app.e2e.mjs, apps/mobile/test/e2e/fixture.mjs, apps/mobile/test/unit/lib.test.mjs, apps/mobile/README.md

## Allowed files and change limit

Allowed files: apps/mobile only, the files above. Change limit: 19 files, 800 insertions, 20 deletions.

## Fixture version

f2083e64 (sha256 prefix of apps/mobile/test/e2e/fixture.mjs). The fixture adds 30 CRM contacts for Beta Bakery, 30 public feed posts by Gamma Insurance, and builds this month's monthly reports through POST /v1/monthly-reports/generate, all through the real API.

## Acceptance tests

apps/mobile/test/e2e/app.e2e.mjs: test 13 CRM (25 contacts on the first page, Load more brings the rest and matches the API count; search opens a contact with Call and Email; a call is logged and the API timeline has kind call; a task with a due date is added and the API has it open with that date; Mark done sets it done in the API; a new contact opens its screen and the API has source manual; a second contact with the same email shows the duplicate notice and nothing is saved). Test 14 Storefront (draft with Status: Draft and $150; Publish gives Published and the public API lists it with priceCents 15000 and kind service; Take down gives Taken down and the public API no longer lists it). Test 15 Business numbers (Total business received for this month and all time equals the API value; the Growth Advisor summary and finding count equal the API; the owner report opens with as many sections as the API report). Test 16 AI assistants (list count equals the API; off notice shown; Send disabled; Show what the assistant can see equals the API context). Test 17 Load more (feed shows 25 then more; the directory, with the real API asked for pages of two, shows 2 then more with no business repeated). Test 19 route check now includes the seven new routes. Unit test 7 checks offset paging; unit test 6 checks both languages carry the same keys.

## Commands and results

Builder results: `pnpm test` in apps/mobile 7 pass; `pnpm typecheck` clean; `expo export` for web, Android and iOS succeed; end-to-end 19 of 19 pass on a fresh thenet_dev migrated through 0052 with the API at f33452c (script used: drop and recreate thenet_dev, migrate, insert the the-net association, start the API with CORS_ORIGINS including http://localhost:8081, `pnpm export:web`, then `node --test test/e2e/app.e2e.mjs`). Without 8468ed4 the CRM test fails at Mark done because the browser preflight blocks PATCH; installed phone apps do not use CORS.

## Escalation

None. The CORS change was made by the website thread (8468ed4) with its own test.

## Risk

Low. Mobile screens only. Field labels in Business numbers and monthly reports come from the API in English, so they show in English when the app is set to Spanish.
