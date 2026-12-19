# RR-M102 THE NET Social links on the phone

## Finding

Website RR-157 (S25-0202) makes THE NET Social its own public page at /social. Old /feed links now redirect there with their q, tag and before query, and the footer, homepage, search page and sitemap link to /social. The phone opened plain /feed as its Social tab, but it did not recognize /social. It also dropped the search or hashtag carried on a /feed link.

## Status

READY FOR VERIFICATION

## Commits

dbaff64, one commit on top of a43e47e, the merge of website 7af4157 (RR-156 report and RR-157) into 28d9d9c.

## Baseline commit

a43e47e. At this commit https://thenetdfw.com/social opens nothing on the phone, and /feed?tag=dallas opens the Social tab without the hashtag, so the new link unit assertions fail. The builder did not run the baseline for this report.

## Authorization

Steven, 17 December 2026:

1. 05:43:18 UTC: "Do it."
2. 13:04:17 UTC: "Don't ask me for no approvals. Just keep going."

This falls under standing approval S-09.

## Expected behavior and source

Source: apps/web/app/social/page.tsx and apps/web/app/feed/page.tsx.

1. A /social or /feed link with no search opens the phone's Social tab.
2. A link with tag=<hashtag> opens Search on posts with that hashtag, the same posts the website lists. The tag is lower-cased and the leading # is dropped, as on the website.
3. When a link has both tag and q, the tag wins, matching the website's page.
4. A link with q=<words> opens Search with those words.
5. A malformed tag is ignored.

## Root cause

Website RR-157 landed after the phone's last merge.

## Changed files

1. apps/mobile/src/lib/links.ts
2. apps/mobile/test/unit/lib.test.mjs

## Allowed files and change limit

Only files under apps/mobile, plus this report and one attempt-log row. No API, database or website file changed.

## Fixture version

fixture.mjs sha256 566d3720 (unchanged). app.e2e.mjs sha256 starts 11e139c1.

## Acceptance tests

1. The link unit test checks five links:
   1. /social opens the Social tab.
   2. /social?tag=Dallas opens Search for #dallas.
   3. /feed?tag=dallas&q=roof opens Search for #dallas.
   4. /social?q=roof opens Search for roof.
   5. A tag with a space falls back to the Social tab.
2. It also checks that the Search route for #dallas is /search?q=%23dallas.

## Commands and results

Builder results:

1. Unit tests: 8 pass (cd apps/mobile && pnpm test).
2. Typecheck: clean (npx tsc --noEmit -p .).
3. Web export: builds (pnpm export:web).
4. End-to-end: 111 of 111 pass on a fresh database. The run used bash /home/user/run/fresh-e2e.sh with a per-file limit of 1,500,000 ms. That run was at eb5fb6b (RR-M101). This repair changes only links.ts and its unit test, so the builder did not repeat the end-to-end run; the unit tests above were run on this commit.

## Escalation

None. Office and admin work stays on the website.
