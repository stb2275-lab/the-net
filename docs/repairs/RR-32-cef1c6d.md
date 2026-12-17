# Repair report RR-32: Digital business card with revocable QR link and contact exchange

Date: 17 December 2026

## Finding

B-08

## Status

READY FOR VERIFICATION

## Commits

cef1c6d, dbb0866

## Baseline commit

81b5aa4

## Authorization

Source MBP 20 (Master Build Prompts v4, prompt 20): give each business a digital card with a revocable QR link, opt-in contact fields, services and introduction request; preview public and member views; resolve the QR code against current permissions on every scan; let both parties approve a contact exchange; save approved contacts with their originating meeting and a reminder. Acceptance: scan a card as a guest and a member, neither sees hidden fields, revoking the link disables both views. Also C21 03. Audit Section 15 lists B-08 as not built. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Expected behavior and source

Owners and managers set a card with name, title, phone, email and address, and choose for each field and the website who sees it: everyone, members, only after a contact exchange, or nobody; services can be shown. The card row is readable only by the business; every scan goes through app.card_view, which checks the link is on and the business in standing and returns only the fields for that viewer. Preview of the guest, member and exchange views. QR download. Revoking turns the link off for everyone; a new link replaces it and the old one stays dead. Save contact gives a vCard with only the viewer fields. A member business in standing asks to exchange contacts with where and when they met; the card business approves or declines and the requester may withdraw; approval saves each side in the other CRM (source qr, meeting in the detail) with a follow-up task in three days, once. Ask for an introduction uses the existing introductions flow. Pages /portal/card (sidebar under My page) and /c/[token]. Exchange rows link to a member page only while it is live (dbb0866, found by the link crawl). Matrix row B-08 (status left to the verifier).

## Root cause

Only a static QR to the member page existed (B-05); no card, field audiences or contact exchange.

## Changed files

packages/db/migrations/0042_business_cards.up.sql and .down.sql; apps/api/src/routes/v1/cards.ts; apps/api/src/routes/index.ts; apps/web/app/portal/card/page.tsx; apps/web/app/c/[token]/page.tsx; apps/web/app/api/card/[token]/route.ts; apps/web/app/api/card-qr/route.ts; apps/web/components/portal/SideNav.tsx; apps/web/app/globals.css; apps/api/test/cards.test.ts; apps/web/test/business-card.test.mjs

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: the committed size (14 files, 654 insertions, 5 deletions). A further attempt stays inside these files unless the change is escalated first.

## Fixture version

4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)

## Acceptance tests

apps/api/test/cards.test.ts (5 tests); apps/web/test/business-card.test.mjs (owner sets audiences, guest and member scans, vCard contents, exchange approval, CRM entry, no member page link once the business leaves standing, link off for guest and member)

## Escalation

Data and contract: 0042 (business_cards, card_exchanges, app.card_view, app.save_card_exchange), /v1/cards. Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don't need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.

## Risk

Low. Private contact values never leave the database except through app.card_view for the permitted viewer. A scan counter is kept per link.

## Rollback

git revert dbb0866 cef1c6d, then run 0042 down.

## Remaining items

When the requesting business has no card, the card owner receives the requesting person name and sign-in email, which the request form states. The browser test grants its test business a free membership through the admin route, ends it during the test to check links, and leaves the preview card with a fresh active link.

## Verification packet

Commits: cef1c6d, dbb0866. Baseline: 81b5aa4. Fixture: 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report).

Commands for the verifier, from a fresh worktree:

```
scripts/repairs/baseline.sh 81b5aa4 dbb0866 apps/api/test/cards.test.ts; webbase.sh 81b5aa4 dbb0866 with apps/web/test/business-card.test.mjs
cd apps/api && npx vitest run
cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)
```

Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.

### Repair session results (not independent)

Baseline:

```
× only owners and managers set the card; each field has its own audience 9ms
     × a guest and a member scan the card and neither sees hidden fields 3ms
     × a contact exchange needs the card business to approve; approval saves both contacts with the meeting and a follow-up 3ms
     × revoking the link disables both views; a new link works and the old one stays dead 6ms
     × the card row with private values is not readable by other members directly 2ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 5 ⎯⎯⎯⎯⎯⎯⎯
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected undefined to match object { Object (business, personName, ...) }
AssertionError: expected 404 to be 403 // Object.is equality
AssertionError: expected 404 to be 403 // Object.is equality
 Test Files  1 failed (1)
      Tests  5 failed (5)
--- web ---
apps/web at 81b5aa4, tests from dbb0866, API at head
not ok 1 - a member business card shows each audience only its fields, exchanges contacts with approval, and turns off with its link
# pass 0
# fail 1
```

Head: API at dbb0866: 40 test files, 281 tests passed. Web at dbb0866 with ADMIN_CRED set, REGISTER_LIMIT_PER_HOUR=40 on the API host and the API restarted first: 33 tests, 33 passed, 0 failed.
