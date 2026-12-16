# Repair report RR-24: Profile QR code opened a page that does not exist

Date: 16 December 2026

## Finding

W-03 (verifier, CONFIRMED, medium, present before RR-23). Matrix row W-38.

## Status

READY FOR VERIFICATION

## Commits

a1fde9e (fix and test), b0699b6 (shared administrator session in the web test fixture, see Remaining items)

## Baseline commit

eb9fd11

## Authorization

Verifier finding W-03 of 16 December 2026, 18:37 UTC. GET /v1/pages/:businessId/qr.png encodes PUBLIC_WEB_URL/b/{slug}?src=qr, and apps/web has no /b route. Fix it through a repair report with a test that decodes the QR target and fetches it, and hide the QR download under the same standing rule as the page link.

## Expected behavior and source

The downloaded QR code holds PUBLIC_WEB_URL/m/{slug}?src=qr, and that address opens the member page. The profile offers Download my QR code only when the membership is active, past due or in grace, the same rule as View my page (RR-23).

## Root cause

apps/api/src/routes/v1/pages.ts built the QR address with /b/, but the website serves member pages at /m/. No test decoded the image.

## Changed files

apps/api/src/routes/v1/pages.ts; apps/web/app/portal/profile/page.tsx; apps/web/test/qr-code-target.test.mjs (new); apps/web/package.json and pnpm-lock.yaml (jsqr and pngjs as web dev dependencies, used only to decode the QR code in the test); scripts/requirements/matrix_data.py and the built matrix (row W-38); b0699b6: apps/web/test/admin-login.mjs

## Allowed files and change limit

Allowed files: the changed files listed above. Change limit: a1fde9e is 8 files, 72 insertions, 3 deletions. b0699b6 changes one test fixture file. A further attempt stays inside these files unless escalated first.

## Fixture version

API fixture 4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged). The web fixture apps/web/test/admin-login.mjs changed in b0699b6.

## Acceptance tests

apps/web/test/qr-code-target.test.mjs, 2 tests:
1. For a business in standing, the profile offers the QR download. The image comes back as image/png and decodes with jsQR. The decoded address has the path /m/{slug} and src=qr, and that path opens with 200 and shows the business name.
2. For a new member who is approved but unpaid, the profile offers no QR download.

## Escalation

Contract: the address inside the QR image changes from /b/ to /m/. No endpoint, field or data changes. Any QR code printed before this fix points at a page that never existed, so no working link is lost.

## Risk

None identified.

## Rollback

git revert a1fde9e. No migration.

## Remaining items

b0699b6: the web suite now has more administrator tests than the 20 sign-ins per 15 minutes the API allows. Full runs failed with rate_limited, including the leaderboard and referral tracking tests. admin-login.mjs now shares one signed-in, two-step-verified session across all test files through a file in the temp folder, with a lock file so only one file signs in at a time. A stale lock is removed after 60 seconds. The sign-in limit itself is unchanged. No test assertions changed. Codes printed before this fix still point at /b/ and need to be downloaded again.

## Verification packet

Commits: a1fde9e, b0699b6. Baseline: eb9fd11. Fixture: 4265e3cd.

The baseline needs the API at the base commit, because the fault is in the API. Run the base API from a worktree at eb9fd11 on the port the web build uses, then:

```
scripts/repairs/webbase.sh eb9fd11 a1fde9e OUT apps/web/test/qr-code-target.test.mjs
cd apps/web && ADMIN_CRED=<administrator credential file> npm test
```

### Repair session results (not independent)

Baseline:

```
apps/web and apps/api at eb9fd11 (API from a worktree), tests from a1fde9e
not ok 1 - the profile QR code decodes to the member page and that page opens
  expected: '/m/preview-studio'
  actual: '/b/preview-studio'
not ok 2 - the QR download is not offered while the public page is not live
  error: 'no QR download for an approved unpaid member'
  expected: true
  actual: false
# pass 0
# fail 2
```

Head at b0699b6: web 25 of 25, run twice back to back without restarting the API. API 239 of 239 at a1fde9e, with a clean typecheck.
