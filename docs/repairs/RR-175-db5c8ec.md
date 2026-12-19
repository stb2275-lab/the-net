# Repair report RR-175: Ready member campaigns for the network office

Date: 18 December 2026

## Finding

C21-0306 (Community Platform Specification, Prompt 14): create onboarding, renewal, inactive-member and member-retention campaigns

## Status

READY FOR VERIFICATION

## Commits

db5c8ec, fa6da9f

## Baseline commit

0404ef9

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build". Hourly build routine 00:51 UTC Dec 19: next unfinished register line.

## Expected behavior and source

Admin, Member campaigns shows four ready campaigns. Onboarding: members who joined in the last 30 days (first paid day, or approval day when not yet paid). Renewal: dues paid through a date in the next 30 days, complimentary members left out. Inactive members: active members where no one at the business signed in for 60 days. Retention: dues late or in the grace days. Each shows how many businesses are in it now with the first 50 listed and the reason, how many were sent it in the last 30 days, an editable notice title, message and link inside THE NET, and Send. Send puts the notice in front of each business owner and manager inside THE NET (event membership.campaign); no email or text is sent. One Send reaches up to 200 businesses, newest members first, and says how many are still to send. A business gets the same campaign at most once in 30 days. Reading needs members.read with a verified sign-in; editing and sending need members.message.

## Root cause

Register line C21-0306 was not built: the platform had dues reminders, the Getting started checklist and the retention agent, but no ready campaigns the office could run for onboarding, renewal, inactive members or retention.

## Changed files

packages/db/migrations/0138_member_campaigns.up.sql and .down.sql (member_campaigns, member_campaign_sends, app.member_campaign_audience, notification default membership.campaign); apps/api/src/routes/v1/member-campaigns.ts (GET /v1/admin/member-campaigns, PUT /:key, POST /:key/send); apps/api/src/routes/index.ts; apps/web/components/portal/MemberCampaigns.tsx (new); apps/web/app/portal/admin/page.tsx (tab campaigns); apps/web/lib/okmsg.ts; apps/api/test/member-campaigns.test.ts; apps/web/test/member-campaigns.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (9 files; migration 0138). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/member-campaigns.test.ts: members get 403; each audience holds the right business and not a settled one; the retention reason reads Dues are late; the audience function refuses a member; the list shows at most 50; the message edits and an outside link is refused; a member cannot send; Send gives the renewal member exactly one notice with the edited title and link and none to the settled member; the sent business leaves the audience. apps/web/test/member-campaigns.test.mjs: four panels, a newly approved member listed in Onboarding, message saved, Send shows Sent to N businesses, the member has the notice, and the member leaves the list.

## Escalation

Dev only. In-platform notices only; nothing published, deployed, charged, emailed or texted. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. New tables, function, routes and admin tab; nothing existing changes.

## Rollback

git revert fa6da9f db5c8ec, then migrate down 0138.

## Remaining items

Next register lines to be picked from the verifier register.

## Verification packet

Commits: db5c8ec, fa6da9f. Baseline: 0404ef9. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 0404ef9 fa6da9f apps/api/test/member-campaigns.test.ts; /tmp/webbase-full.sh 0404ef9 fa6da9f out/rr175-web.txt apps/web/test/member-campaigns.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× works out each audience and keeps members out 9ms
     × the office edits the message and sends it once, as a notice to owners and managers 3ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: {"message":"Route PUT:/v1/admin/member-campaigns/renewal not found","error":"Not Found","statusCode":404}: expected 404 to be 200 // Object.is equality
 Test Files  1 failed (1)
      Tests  2 failed (2)
--- web ---
apps/web at 0404ef9, tests from fa6da9f, API at head
not ok 1 - member campaigns: audience, message and send
  ---
  location: '/tmp/basetree/apps/web/test/member-campaigns.test.mjs:28:1'
  failureType: 'testCodeFailure'
  error: |-
    locator.waitFor: Timeout 30000ms exceeded.
    Call log:
    [2m  - waiting for getByTestId('campaign-onboarding') to be visible[22m
    
  code: 'ERR_TEST_FAILURE'
  name: 'TimeoutError'
  stack: |-
    TestContext.<anonymous> (/tmp/basetree/apps/web/test/member-campaigns.test.mjs:35:110)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 31564.592524
```

Head: At db5c8ec: API 612 of 613 in the full run; member-campaigns checked the 50-row list for a member that other test files had pushed down, fixed in fa6da9f to read the whole audience, and passes. Website 140 of 146 at fa6da9f; crm-marketing, sponsorship-join, spotlight-schedule, team-roles, texas-businesses and weekly-promotion were rate limits late in the run and pass alone after an API restart.
