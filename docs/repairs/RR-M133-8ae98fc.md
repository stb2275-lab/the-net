# RR-M133 CRM Conversation inbox and the website catalog and report wording on the phone

## Finding

Website RR-203 (119f0dc, rr203-wording.md) ports the V30 CRM Conversation inbox: a business links a member conversation its person is in to a CRM contact and keeps private, encrypted team notes and a status on it, while only the people in the conversation read its messages. Website RR-202 (2aa7074, rr202-wording.md) makes the appointment workflow items run, marks every catalog item tied to members' own sales Not offered on THE NET (click test M-05 and website W-11), and writes 1 report in the singular. The phone had no inbox and wrote 1 reports.

## Status

READY FOR VERIFICATION

## Commits

8ae98fc, two commits on top of cffcde5, the merge of website ffe6823 (RR-201, RR-202, RR-203) into 7351a69: code f69c78b and test fix 8ae98fc.

## Baseline commit

cffcde5. At the base commit the phone conversation screen has no CRM link and the CRM has no Conversation inbox tab, so the new end-to-end test fails at the first step. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: website RR-202, RR-203 and their wording files.

1. CRM, under More in Contacts and deals, has Conversation inbox with the website's line. An owner, manager or sales rep opens it for one conversation from Messages (Link this conversation to a CRM contact and keep team notes), searches their contacts, picks one, ticks the website's confirmation and links it.
2. Linked conversations list with the All, Open, Waiting, Resolved and Archived filters, each row with the contact, the team note count, the date and the status. A chosen link shows Open the CRM contact, the status choice with Save status, the conversation for a participant (You and Them, with Open the full conversation and a message box to the people in it) or the website's private line for anyone not in it, and Team notes with the website's line, Save team note and the archived line.
3. The contact page links to Linked conversations and team notes for that contact. Website links /portal/crm?tab=inbox with conversation or inboxContact open the same view.
4. The Member-to-Member Revenue card and the network tally write 1 report in the singular. The automations catalog already shows the API's statuses and notes, so the RR-202 catalog changes reach the phone from the API; the metric detail lines on Numbers come from the API too.

RR-201 (a policy position approved by a second administrator) is an office control the phone does not have.

## Root cause

Website RR-202 and RR-203 (V30 governing spec, Steven 19 December 2026 02:18 UTC; members' own sales off THE NET, 02:24 UTC); his standing approval to keep building.

## Changed files

1. apps/mobile/src/components/crminbox.tsx (new: InboxTab)
2. apps/mobile/app/business/crm.tsx (Conversation inbox tab), app/conversation/[id].tsx (link from Messages), app/business/contact/[id].tsx (link from the contact)
3. apps/mobile/src/lib/links.ts (inbox links), app/business/revenue.tsx and src/components/blocks.tsx (1 report)
4. apps/mobile/src/lib/strings.ts (English and Spanish), test/unit/lib.test.mjs, test/e2e/app.e2e.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 053257c6.

## Acceptance tests

1. The new end-to-end test creates a contact in Beta's CRM and a conversation with Alpha, in which Alpha writes. From the conversation, the link opens the inbox for it; the Link button stays off until a contact is picked and the confirmation is ticked; linking gives one thread in the API for that conversation and contact.
2. The conversation shows Alpha's message as Them. A team note is saved, shows as You, is the only note the API returns, and never appears in the conversation's messages read as Alpha.
3. Status Waiting shows on the row and in the API; Archived shows the website's archived line and removes the note box.
4. From the contact page, the link shows exactly that contact's one linked conversation, and the Archived filter lists it.
5. Two older tests follow the website: the CRM tab groups test lists Conversation inbox first under Contacts and deals, and the governance test records the policy position's writer as another person in the database before the one fixture administrator approves it, since RR-201 refuses approval by the writer. The click test test now checks every trigger the API marks not offered reads Not offered on THE NET with the API's note, the two order triggers among them.
6. Unit tests: the inbox links are parsed and built. Unit tests: 10 of 10 pass. The full run at this commit is 136 of 138 pass at f69c78b. The two that failed (the governance member tabs test and the CRM tab groups test) expected the website as it was before RR-201 and RR-203; 8ae98fc updates them and both pass on re-run with the sign-in test, 3 of 3.

## Commands and results

Builder results:

1. Unit tests: 10 of 10 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 136 of 138 pass at f69c78b. The two that failed (the governance member tabs test and the CRM tab groups test) expected the website as it was before RR-201 and RR-203; 8ae98fc updates them and both pass on re-run with the sign-in test, 3 of 3 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms.

## Escalation

None. Office and admin work stays on the website.
