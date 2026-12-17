# Repair report RR-86: Questions from member pages, Spotlight pages and QR scans become CRM leads

Date: 17 December 2026

## Finding

S25-0403 "Integrate leads from: Member storytelling pages", S25-0404 "Integrate leads from: Spotlight pages" (Not built: page inquiries do not create CRM leads) and S25-0412 "Integrate leads from: QR-code scans" (Partly built: a scan of the member page QR code is not turned into a CRM lead)

## Status

READY FOR VERIFICATION

## Commits

f4a7cb8

## Baseline commit

3f2b7db

## Authorization

Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed. Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".

## Expected behavior and source

Anyone can ask a member business a question from its storytelling page (/m/<slug>), from a Spotlight page (/spotlight/ask/<id>, linked "Ask <business> a question" on every Spotlight), or after scanning the member page QR code (the QR code already opens /m/<slug>?src=qr). The form takes name, email, question and the checkbox "I agree that this business may contact me about this question. This is not consent to marketing messages." POST /v1/pages/inquiries (public, 5 per hour per address; slug or featureId, via page or qr) calls app.capture_page_inquiry (0079, security definer): the business must be in standing and listed, and a Spotlight must be published, expired or archived, have its interview and show on the website. It records page_inquiries, makes or reuses a CRM contact (source directory with detail Storytelling page, qr with Member page QR code, or spotlight with Spotlight page; tags page inquiry plus unverified guest, or signed-in member when signed in; email and text consent off), adds a note and a reply task due in a day, and notifies the business leads (event page.inquiry). The same question from the same email on the same Central day is recorded once. Members of the business cannot ask their own business, and the website hides the form from them. GET /v1/pages/:businessId/inquiries and the Inquiries tab "From my pages" are for owners, managers and sales representatives, each with Open in CRM.

## Root cause

The member page and Spotlight pages had no way to ask the business anything, and the QR code only opened the page, so none of these visits could become a CRM lead.

## Changed files

packages/db/migrations/0079_page_inquiries.up.sql and .down.sql; apps/api/src/routes/v1/pages.ts (POST /inquiries, GET /:businessId/inquiries); apps/web/components/AskBusiness.tsx; apps/web/app/m/[slug]/page.tsx; apps/web/app/spotlight/ask/[id]/page.tsx; apps/web/components/SpotlightList.tsx; apps/web/app/portal/inquiries/page.tsx; apps/api/test/page-inquiries.test.ts; apps/web/test/page-inquiries.test.mjs.

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (10 files, 318 insertions, 3 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/page-inquiries.test.ts: a storytelling page question without consent is 400; with consent 202 with the sent message, twice, one row (profile, page, not signed in) with the consent text; the contact is source directory, Storytelling page, tags page inquiry and unverified guest, no email or text consent, owned by the owner; the note and the reply task "Reply to question from Pat Visitor (Storytelling page)" exist; one notice linking /portal/inquiries?tab=pages. A signed-in person asking with via qr makes a qr contact (Member page QR code, signed-in member) recorded with their user id. An archived Spotlight question makes a spotlight contact (Spotlight page) tied to the feature; a draft Spotlight and an unknown page are 404, slug and featureId together are 400, and the business owner asking their own business is 404. The owner lists the three questions newest first with the Spotlight headline; someone outside the business gets 403 and reads no rows. apps/web/test/page-inquiries.test.mjs: a visitor opens /m/<slug>?src=qr, sends a question and sees the sent message; the owner does not see the form on their own page, sees the question under Inquiries, From my pages, marked Member page QR code and Not verified, opens it in the CRM, and the API shows one contact with source qr.

## Escalation

Data: new table page_inquiries in the development database; no record is changed or removed. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. A new public write route, rate limited and refused unless the business is listed; no marketing consent is recorded.

## Rollback

git revert f4a7cb8 and run the 0079 down migration.

## Remaining items

No reply email is sent to the visitor (email sending is not connected); the business replies from its own email. The website test covers the member page and QR path; Spotlight page questions are covered by the API test, because a published Spotlight needs the scheduled publication run.

## Verification packet

Commits: f4a7cb8. Baseline: 3f2b7db. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 3f2b7db f4a7cb8 apps/api/test/page-inquiries.test.ts
scripts/repairs/webbase.sh 3f2b7db f4a7cb8 OUT apps/web/test/page-inquiries.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× a storytelling page question is a CRM lead with a note, a reply task and a notice, recorded once a day 6ms
     × a question after a QR scan is a qr lead; a signed-in member is marked signed in 31ms
     × a Spotlight page question is a spotlight lead; drafts, unknown pages and the business itself are refused 4ms
     × only owners, managers and sales reps read the questions 2ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 400 // Object.is equality
AssertionError: expected 404 to be 202 // Object.is equality
AssertionError: expected 404 to be 202 // Object.is equality
TypeError: Cannot read properties of undefined (reading 'map')
 Test Files  1 failed (1)
      Tests  4 failed (4)

apps/web at 3f2b7db, tests from f4a7cb8, API at head
not ok 1 - a question from the storytelling page after a QR scan becomes a CRM lead the business can open
# pass 0
# fail 1
```

Head: API at f4a7cb8: 83 test files, 423 tests passed. Web at f4a7cb8: 76 tests passed, 0 failed. Type check (npx tsc --noEmit -p . in apps/api) clean.
