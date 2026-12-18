# Repair report RR-162: Member-hosted events made clear, with partner businesses

Date: 18 December 2026

## Finding

Owner request 18 December 2026: member-hosted events (workshops members put on and invite other members to) must be clear without explanation, with a real working model, and members must be able to work together on an event

## Status

READY FOR VERIFICATION

## Commits

fa4bdb4

## Baseline commit

f91b2a6

## Authorization

Owner messages 18 December 2026 19:21 to 19:30 UTC relayed by the coordinator: "The events that members put on themselves workshops and things like that where they invite other members is that real clear how that would work", "I don't want just concepts. I want real plausible models that will work.", "Go with tool" (decision card, keep the event tool and add the steps), "Also in the how can members collaborate in a event". Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

1. Host guide. Before the create form a How hosting works panel lists six steps: Create, Publish, Invite, Partner with other members, Check in, Follow up. The event screen shows Your event, step by step, each step marked Done or with the next action and a link to it. 2. Door check-in. POST /v1/events/:id/attendees/:regId/check-in lets the host check a confirmed person in by name from the door list. Others get 403, an unknown registration 404, a registration that is not confirmed 400 ticket_not_confirmed, and a second check-in answers alreadyCheckedIn true and changes nothing. Attendance points are awarded once. 3. Follow-up consent. Register and I'm in carry the box "The host may follow up with me after the event (shares my name and email with the host).", off by default. Ticking it records a consent record and the registration becomes a CRM lead for the host. After the event the Follow up list shows people who came and agreed, each with Open in my CRM (attendees rows carry crmContactId only when consent was given). 4. Partners. A host can invite other member businesses to partner on any event, members-only included, and can find a business by name. The partner sees Partner events with a note on what accepting means, then Accept and partner or Decline. On a members event a partner gets only email, social and other links (400 members_event_channel otherwise), and embeds stay public only. Every partner registration lands on the host's one list, and the host sees counts per partner and per link. A member who opens a partner link sees "Shared with you by <partner>, a partner business on this event." and a second box, off by default, letting that partner follow up. When ticked, a consent record naming the partner is kept and the member also becomes a lead in the partner's CRM ("Registered through your link for <title>, hosted by <host>, on <date>"). Without it the partner gets counts only. GET /v1/event-partners/link/:token/partner?eventId= names the partner for the form. Partner notices now say partner on instead of add to your website.

## Root cause

The website had no way for a host to check people in (only the phone scan existed), never asked members for follow-up consent on I'm in, had no follow-up step, explained none of the steps, and limited partner businesses to public events with no lead for the partner. A members workshop therefore had no clear way for other members to help fill it. The partner picker also listed only the first 50 businesses.

## Changed files

packages/db/migrations/0131_event_partner_members (event_registrations.partner_followup_consent; app.event_link_live allows member channels on members events; app.event_embed public only; app.event_link_partner; app.registration_lead adds the partner lead); apps/api/src/routes/v1/events.ts (door check-in, followupConsent on respond, crmContactId, partnerFollowupConsent, partnerConsentText); apps/api/src/routes/v1/event-partners.ts (members events, member channels, partner lookup, notice wording); apps/web/app/portal/events/page.tsx (HowHosting, HostSteps, DoorList, FollowUp, partner panel, search, Partner events tab); apps/web/app/events/[id]/page.tsx (shared-by line, consent boxes); apps/web/components/portal/Kit.tsx (Act id); tests below.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (12 files, 497 insertions, 40 deletions; migration 0131). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/event-door-checkin.test.ts (3): consent on I'm in, door check-in rules, follow-up CRM link with Registered and Attended, waitlisted and canceled cannot be checked in. apps/api/test/event-partner-members.test.ts (3): partner on a members event gets member links only, no public embed, the link names the partner, a member who agrees becomes a lead for host and partner while one who does not gives the partner counts only, and partner consent without a link records nothing. apps/api/test/event-partners.test.ts updated for the new notice wording. apps/web/test/event-host-flow.test.mjs: the whole flow in a browser, from guide and partner search, through partner accept and social link, member registration through the link with both boxes, door check-in and the follow-up row, to the partner CRM activity. apps/web/test/add-to-my-site.test.mjs updated for the button label Accept and partner.

## Escalation

Code and a development database migration only. Consent boxes are off by default and the partner only receives contact details for people who tick its box. Nothing published, deployed, charged or sent. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Medium. It changes the registration lead trigger and opens partner links on members events. The API tests cover host and partner leads, consent required, members-only channel limits and that embeds stay public.

## Rollback

git revert fa4bdb4 and run the 0131 down migration.

## Remaining items

Phone app and member app are matching (told 19:45 UTC). Steven put the Build your website button on hold.

## Verification packet

Commits: fa4bdb4. Baseline: f91b2a6. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh f91b2a6 fa4bdb4 apps/api/test/event-door-checkin.test.ts apps/api/test/event-partner-members.test.ts apps/api/test/event-partners.test.ts; scripts/repairs/webbase.sh f91b2a6 fa4bdb4 out/rr162-web.txt apps/web/test/event-host-flow.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× only the host invites, and only member businesses in standing; partners approve for themselves 101ms
     × I'm in with follow-up records consent; without it records none; consent can be added later 64ms
     × the host checks people in by name; nobody else can; the follow-up list links the CRM contact 6ms
     × a waitlisted or canceled registration that was never checked in cannot be checked in 142ms
     × the host invites a partner to a members event; the partner accepts and gets member links only 24ms
     × a member who agrees becomes a lead for host and partner; one who does not gives the partner counts only 59ms
     × partner consent without a partner link records nothing 99ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 7 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected { …(4) } to match object { followup_consent: true, …(1) }
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected 404 to be 400 // Object.is equality
AssertionError: {"error":"event_not_public","message":"Only public events can be placed on partner websites."}: expected 400 to be 201 // Object.is equality
AssertionError: expected '' to contain 'Registered through your link for Part…'
AssertionError: expected 0 to be greater than or equal to 1
 Test Files  3 failed (3)
      Tests  7 failed | 7 passed (14)
--- web ---
apps/web at f91b2a6, tests from fa4bdb4, API at head
not ok 1 - a member hosts a workshop with a partner business, from invite to follow-up
  ---
  location: '/tmp/basetree/apps/web/test/event-host-flow.test.mjs:31:1'
  failureType: 'testCodeFailure'
  error: |-
    locator.innerText: Timeout 30000ms exceeded.
    Call log:
    [2m  - waiting for getByTestId('how-hosting')[22m
    
  code: 'ERR_TEST_FAILURE'
  name: 'TimeoutError'
  stack: |-
    TestContext.<anonymous> (/tmp/basetree/apps/web/test/event-host-flow.test.mjs:42:53)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 32109.408479
```

Head: At fa4bdb4: API 598 of 598 and website 133 of 134 in the full run; the one failure (weekly-promotion) was the login rate limit late in the run and passes alone after an API restart.
