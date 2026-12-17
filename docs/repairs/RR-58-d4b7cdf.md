# Repair report RR-58: Follow state read with a Follow button on the member page; members cancel their own event registration from the event page and the events list

Date: 17 December 2026

## Finding

Mobile app thread asks: member cancels own event registration on the website; follow state read and Follow button on /m/[slug]

## Status

READY FOR VERIFICATION

## Commits

d4b7cdf

## Baseline commit

135258f

## Authorization

Mobile app thread, 17 December 2026 (after RR-M15): asked for (1) a website action for a member to cancel their own event registration, on the event page and in Portal, Events (POST /v1/events/registrations/:id/cancel already existed with no website button), and (2) a read of follow state, for example GET /v1/social/following?targetType=business&targetId=..., with a Follow button on the public member page /m/[slug]. Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don't ask me for no approvals. Just keep going." Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

GET /v1/social/following?targetType=user|business&targetId=<uuid> returns targetType, targetId, following (true only when the signed-in member follows it; false when signed out) and followers (count of follow rows for the target). The public member page /m/[slug] shows the follower count and a Follow button for a signed-in member, which reads Following once followed and unfollows on the next press; a signed-out visitor gets a Follow link to sign in that returns to the page. GET /v1/events?mine=true now carries myRegistrationId and myRegistrationStatus for each event (the plain list does not). The event page shows Cancel my registration under "You are registered" for a confirmed, waitlisted or pending payment registration not yet checked in, with the event cancellation policy beside it. Portal, Events, Calendar shows a Cancel button under Signed up. Both use the existing POST /v1/events/registrations/:id/cancel, which only cancels the member's own registration (404 for anyone else), requests a refund for a paid ticket, marks any invite declined and moves the waitlist up.

## Root cause

Not a defect in existing code: the cancel route and follow write route existed, but the website had no cancel control, and no route read follow state, so the website and apps could not show whether a member already follows a business.

## Changed files

apps/api/src/routes/v1/social.ts (GET /following); apps/api/src/routes/v1/events.ts (myRegistrationId and myRegistrationStatus on mine=true); apps/web/app/m/[slug]/page.tsx (follower count, Follow and Following button, Flash); apps/web/app/events/[id]/page.tsx (Cancel my registration); apps/web/app/portal/events/page.tsx (Cancel under Signed up); apps/api/test/follow-state-and-cancel.test.ts; apps/web/test/follow-and-cancel.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (7 files, 158 insertions, 7 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/follow-state-and-cancel.test.ts: "reports following and the follower count, before and after follow and unfollow" (signed out never following; host does not follow its own business by default) and "gives the member's own registration id, which cancels the registration" (plain list has no field; another member gets 404; after cancel the event leaves mine=true and confirmed returns to 0). apps/web/test/follow-and-cancel.test.mjs: Follow and Following on /m/[slug] change the API state and the count, signed-out Follow links to /login?next=; Cancel my registration on the event page and Cancel in Portal, Events each clear the registration.

## Escalation

Contract: one new read route (GET /v1/social/following) and two new fields on GET /v1/events?mine=true. No data change. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Read only route over follows, which are already readable to everyone under row security; cancel uses the existing route and its checks.

## Rollback

git revert d4b7cdf.

## Remaining items

The cancel route itself does not refuse a registration that was already checked in; the website hides the button in that case. Mobile app and member app told the designs.

## Verification packet

Commits: d4b7cdf. Baseline: 135258f. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 135258f d4b7cdf apps/api/test/follow-state-and-cancel.test.ts
scripts/repairs/webbase.sh 135258f d4b7cdf <out file> apps/web/test/follow-and-cancel.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× reports following and the follower count, before and after follow and unfollow 7ms
     × gives the member's own registration id, which cancels the registration 33ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: {"message":"Route GET:/v1/social/following?targetType=business&targetId=000f3f4c-15c5-419f-9de2-115484e01220 not found","error":"Not Found","statusCode":404}: expected 404 to be 200 // Object.is equality
AssertionError: expected { …(32) } to match object { …(2) }
 Test Files  1 failed (1)
      Tests  2 failed (2)

Web at 135258f:
apps/web at 135258f, tests from d4b7cdf, API at head
not ok 1 - the member page shows follow state and the Follow button follows and unfollows
not ok 2 - a member cancels their own registration from the event page and from Portal, Events
# pass 0
# fail 2
```

Head: API at d4b7cdf: 64 test files, 385 tests passed. Web at d4b7cdf with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 and LOGIN_LIMIT_PER_15_MIN=60 on the API host and the API restarted first: 55 tests, 54 passed, 1 failed in the full run (site crawl, test 30); site.test.mjs rerun alone and together with follow-and-cancel and add-to-my-site: all passed (YouTube embed host blocked by this container, as before).
