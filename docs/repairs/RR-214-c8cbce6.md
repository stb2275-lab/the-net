# Repair report RR-214: click test recheck P2-W02 remainder and P2-W07

Date: 19 December 2026

## Finding

Click test pass 2 recheck at a9e2173 (/mnt/project-files/the-net-click-test/pass-2-findings.md, recheck heading):
P2-W02 remainder: on an ended event the step list still said "Live. Members can see it and register" and "Send invites to fill the room", and the partner invite was still offered.
P2-W07: Admin console Testimonials said "Received Friday, December 18" for a testimonial sent Saturday, December 19 at 3:18 AM Central.

## Status

READY FOR VERIFICATION

## Commits

c8cbce6

## Baseline commit

a9e2173

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." Steven, 19 December 2026 03:42 UTC: "Make sure every section is properly built out, 100% properly working, makes sense, adds up." Development and preview databases only; nothing published or deployed.

## Expected behavior and source

P2-W02: once the end time passes, the member event step list reads "Ended. It stays on the events calendar and your page as a past event.", "Invites are closed because the event has ended." and, with no co-hosts, "No co-hosts on this event." The host step list reads "Ended. Sign-up is closed.", "Invites are closed because the event has ended." and, with no partners, "No partner businesses on this event." The partner search and partner invite form are hidden on ended events, as on canceled and completed ones.
P2-W07: received_at is a date column written in Central time. The page now prints it as a calendar date with no time zone shift, and falls back to created_at in Central time.

## Root cause

W02: the step text keyed only on status, and the partner forms only hid for canceled and completed. W07: the date-only value came through as midnight UTC and was printed in Central time, one day early.

## Changed files

apps/web/app/portal/events/page.tsx; apps/web/components/portal/TestimonialReview.tsx; test apps/web/test/click-test-pass2.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (no migration). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

d5a8f4ab (sha256 of apps/api/test/helpers.ts, unchanged)

## Acceptance tests

Extended: apps/web/test/click-test-pass2.test.mjs (step list on the ended event, no partner search, received date equals today in Central time). Existing: event-host-flow, event-recap.

## Escalation

None beyond the standing approval.

## Risk

Low. Display only.

## Rollback

git revert c8cbce6.

## Remaining items

None from the website recheck.

## Verification packet

Commits: c8cbce6. Baseline: a9e2173. Fixture: d5a8f4ab.

```
scripts/repairs/webbase.sh a9e2173 c8cbce6 <out> apps/web/test/click-test-pass2.test.mjs   (fails at base)
```

### Repair session results (not independent)

Web click-test-pass2.test.mjs fails at a9e2173 on "Received Friday, December 18" (run/repairs/out/rr214-web.txt) and passes at c8cbce6; event-host-flow and event-recap pass at head. No API or database change, so the full API run at a9e2173 (747 of 747) stands.
