"""Repair reports RR-132 to RR-135, plus attempt log rows."""
import os, re
REPO = '/home/claude/the-net'; R = '/home/claude/run/repairs'; DATE = '18 December 2026'
def ev(n):
    p = os.path.join(R, n); return open(p).read().strip() if os.path.exists(p) else 'Not recorded'
def web(n, keep):
    """Lines of a web baseline file for the named test numbers, long page dumps cut."""
    out = []; take = False
    for l in ev(n).splitlines():
        m = re.match(r'(not ok|ok) (\d+) ', l)
        if m: take = int(m.group(2)) in keep
        if l.startswith('apps/web at') or take: out.append(l[:220])
    return '\n'.join(out)
FIX = '4265e3cd (sha256 of apps/api/test/helpers.ts, unchanged by every commit in this report)'
HEAD = 'At 506ea44: API 535 of 535, web 114 of 115 (feed-composer, fixed in RR-134). At ae69b9d: API 538 of 538, web 114 of 116 (two site test checks for the RR-135 page added during the run). At 31b07b8: API 543 of 543, web 117 of 117 in the full runs (API restarted before each web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-132', item='S25-0631 sponsor renewal triggers (matching member app R-134)', title='Sponsor renewal notices', commits='506ea44', base='d2d9a80', size='11 files, 310 insertions, 13 deletions',
  auth=S09 + HR,
  expected='Migration 0111 adds sponsor_renewal_settings (one row per network: notices on by default, first notice 1 to 180 days before the end date, default 60, second notice 0 days or fewer days than the first, tell the sponsor on by default), app.sponsor_renewal_days() and the definer app.sponsor_renewal_due(network), and sets the sponsor.renewal notification event to in-app only. The sponsor pipeline renewal list uses the first-notice window in place of the fixed 30 days and returns renewalDays. The worker queue sponsors.renewal_notices (19 minutes past each hour) sends each active agreement inside a window one notice per stage: the office (holders of sponsors.manage) gets "Sponsorship renewal for BUSINESS is due DATE", with " (second notice)" for the second stage, and, when sponsors are told, the sponsor business owner and managers get "Your sponsorship TIER ends on DATE. Contact the office to renew." GET and PUT /v1/spotlight/sponsors/renewal-settings (sponsors.manage) and GET /v1/spotlight/sponsors/renewal-notices?businessId= (people in that business). The Sponsors page shows the renewal settings form and summary to the office; Home shows the sponsor its renewal notice.',
  root='Renewals were listed only inside a fixed 30-day window on the pipeline, with no notice to the office or the sponsor and no setting for when notices go out.',
  files='packages/db/migrations/0111_sponsor_renewal_triggers.up.sql and .down.sql; apps/api/src/routes/v1/sponsor-agreements.ts; apps/api/src/routes/index.ts; apps/api/src/jobs/boss.ts; apps/api/src/worker.ts; apps/api/test/sponsor-renewal-notices.test.ts; apps/web/components/portal/SponsorAgreements.tsx; apps/web/app/portal/sponsors/page.tsx; apps/web/app/portal/page.tsx; apps/web/test/sponsor-renewal-notices.test.mjs.',
  tests='apps/api/test/sponsor-renewal-notices.test.ts (3): only the sponsorship office reads and sets the settings, and a second notice of as many days as the first or more is refused; inside the first window the office and the sponsor leads each get the first notice once, inside the second window the second notice once, and running again sends nothing new; the pipeline renewal list follows the first-notice window, notices turned off send nothing, and sponsors not told get nothing while the office still does. apps/web/test/sponsor-renewal-notices.test.mjs: on the Sponsors office view a second notice equal to the first is refused, 45 and 15 days save and the summary and the pipeline (Renewal due in 45 days) follow; with sponsors not told the sponsor Home shows no notice; once told, the sponsor Home shows "Your sponsorship TIER ends on DATE. Contact the office to renew." and the agreement is in the renewal column; with notices off the summary says Off and the Home notice is gone.',
  commands='scripts/repairs/baseline.sh d2d9a80 506ea44 apps/api/test/sponsor-renewal-notices.test.ts; scripts/repairs/webbase.sh d2d9a80 506ea44 OUT apps/web/test/sponsor-renewal-notices.test.mjs',
  baseline=ev('RR132-baseline.txt') + '\n\n' + web('out/rr132-web.txt', {1}),
  escalation='Development database change (migration 0111, one table, two functions, one notification default) and one new worker queue. Nothing published, deployed, charged or sent outside the platform. ' + S09,
  risk='Low. Notices are in-app only. The pipeline window now follows the setting (60 days by default) instead of 30.', rollback='git revert 506ea44, then migrate down 0111.',
  remaining='The full web run at 506ea44 was 114 of 115: feed-composer failed because leftover scheduled test posts pushed its new post out of the first 50. That test is fixed in RR-134.'),
 rep(id='RR-133', item='S25-0634 bid deadline notices', title='Bid deadline notices by member rule', commits='df1c6dd', base='506ea44', size='9 files, 162 insertions, 2 deletions',
  auth=S09 + HR,
  expected='Migration 0112 adds bid_deadline_alerts (one row per person: on by default, 0 to 60 days before the due date, default 3; each person reads and writes only their own row). The bid.deadline notification event already existed (0008) and is unchanged. apps/api/src/lib/bid-deadlines.ts bidDeadlineNotices runs in the worker queue bids.deadline_notices (29 minutes past each hour): for each government bid still watching or preparing whose due time is ahead, every active owner, manager and sales rep of that business whose own window has opened gets "Bid deadline for TITLE on DATE TIME Central" once per bid and due time; a new due time notifies again. Submitted and closed bids, assistants and other businesses get nothing. GET and PUT /v1/notifications/bid-deadlines. Settings, Notifications shows the rule with a summary line.',
  root='Bid due dates were shown on the bids page only; nobody was told ahead of a deadline.',
  files='packages/db/migrations/0112_bid_deadline_alerts.up.sql and .down.sql; apps/api/src/lib/bid-deadlines.ts; apps/api/src/routes/v1/notifications.ts; apps/api/src/jobs/boss.ts; apps/api/src/worker.ts; apps/api/test/bid-deadline-notices.test.ts; apps/web/app/portal/settings/page.tsx; apps/web/test/bid-deadline-rule.test.mjs.',
  tests='apps/api/test/bid-deadline-notices.test.ts (3): each member reads and sets their own rule, on and 3 days by default, 0 to 60 accepted and 61 refused; notices go out inside each person\'s own window, once, leaving out submitted bids, assistants and other businesses, and a new due date notifies again; a member who turns the rule off gets nothing. apps/web/test/bid-deadline-rule.test.mjs: Settings, Notifications shows the rule, saving 7 days updates the summary and the API returns enabled with 7 days, turning it off shows Off. You get no bid deadline notices.',
  commands='scripts/repairs/baseline.sh 506ea44 df1c6dd apps/api/test/bid-deadline-notices.test.ts; scripts/repairs/webbase.sh 506ea44 df1c6dd OUT apps/web/test/bid-deadline-rule.test.mjs',
  baseline=ev('RR133-baseline.txt') + '\n\n' + web('out/rr133-web.txt', {1}),
  escalation='Development database change (migration 0112, one table) and one new worker queue. Nothing published, deployed, charged or sent outside the platform. ' + S09,
  risk='Low. In-app notices follow each person\'s existing bid.deadline delivery settings.', rollback='git revert df1c6dd, then migrate down 0112.',
  remaining='The member app already had bid deadline alerts as a member Alerts rule (app17); no app change needed.'),
 rep(id='RR-134', item='Test fix: feed composer test (found in the RR-132 full web run)', title='Feed composer test reads posts by status', commits='ae69b9d', base='df1c6dd', size='1 file, 8 insertions, 5 deletions',
  auth=S09 + HR,
  expected='apps/web/test/feed-composer.test.mjs reads the member\'s own posts by status, so earlier scheduled posts no longer push a new post out of the first 50. At the start it takes down leftover "Scheduled note" posts from earlier runs, and its own clean-up now sends a JSON body (a DELETE with a JSON content type and no body is refused with 400, which had left posts behind) and checks the result. No product code changes.',
  root='The test listed the newest 50 posts of every status; scheduled posts left by earlier runs (their clean-up DELETE had no body and was refused) filled the list.',
  files='apps/web/test/feed-composer.test.mjs.',
  tests='apps/web/test/feed-composer.test.mjs passes alone and in the full run at ae69b9d.',
  commands='node --test apps/web/test/feed-composer.test.mjs (ADMIN_CRED set)',
  baseline='Full web run at 506ea44: 114 of 115, the failure was feed-composer. Full web run at ae69b9d: 114 of 116; feed-composer passed, and the two misses were site.test.mjs asking for /portal/brand-kit, which was added to that test file during the run for RR-135 and was not yet built (both pass at 31b07b8).',
  escalation='Test file only. ' + S09,
  risk='None. Test only.', rollback='git revert ae69b9d.',
  remaining='None.'),
 rep(id='RR-135', item='C21-0160 brand asset storage (matching member app R-135)', title='Brand kit for each member business', commits='31b07b8', base='ae69b9d', size='12 files, 458 insertions, 2 deletions',
  auth=S09 + HR,
  expected='Migration 0113 adds brand_kits (one per business: tagline up to 160, up to 8 colors as label and #RRGGBB, fonts up to 200, brand voice up to 1000, usage notes up to 1000) and brand_files (PNG, JPEG, GIF, WebP, SVG, PDF or ZIP, up to 5 MB, with SHA-256). Row rules: people in the business read; the owner and managers write; no office or other-member access. Routes /v1/brand-kit/:businessId: GET (kit, files, canEdit), PUT (colors stored uppercase with #, label defaults to "Color N"), POST files (the file signature must match its type, SVG must be text with an svg element, title defaults to the file name, 20 files at most under a lock, 409 brand_files_full), GET files/:fileId (SHA-256 checked again, 409 file_check_failed, sent as an attachment with nosniff), DELETE files/:fileId. Each change is audited. Portal page Brand Kit under My page in the sidebar shows the kit, color swatches, file list with Download, the upload form, and Delete with a confirmation step (Yes, delete it or Keep it); /api/brand-kit/save, /api/brand-kit/upload and /api/brand-kit/:biz/:id handle the forms and the download.',
  root='There was nowhere to keep a member business\'s logo files, colors, fonts and brand voice.',
  files='packages/db/migrations/0113_brand_kits.up.sql and .down.sql; apps/api/src/routes/v1/brand-kit.ts; apps/api/src/routes/index.ts; apps/api/test/brand-kit.test.ts; apps/web/app/portal/brand-kit/page.tsx; apps/web/app/api/brand-kit/save/route.ts; apps/web/app/api/brand-kit/upload/route.ts; apps/web/app/api/brand-kit/[biz]/[id]/route.ts; apps/web/components/portal/SideNav.tsx; apps/web/test/brand-kit.test.mjs; apps/web/test/site.test.mjs (page added to the portal page list).',
  tests='apps/api/test/brand-kit.test.ts (5): the owner saves the kit, colors come back uppercase with Color 2 as the default label, over-long tagline, 9 colors and a bad color are refused, one audit row; PNG and SVG upload (title from the file name or as given), a wrong extension, a text file named .png and a PNG named .pdf are refused, over 5 MB gets 413; a sales rep downloads the same bytes as an attachment with nosniff, and a file changed in the database fails the SHA-256 check; a sales rep reads but cannot save, upload or delete, and another member business and the office get 403 for the kit, its files and saving, and a file id under another business gives 404; 20 files at most with 409, delete removes the file and makes room. apps/web/test/brand-kit.test.mjs: a new member owner opens Brand Kit from the sidebar, saves tagline, two colors, fonts, voice and notes and sees them with #0B6E4F and Color 2, adds a PNG and a titled SVG, a text file named .png is refused with the message, the PNG downloads with the same bytes, Delete asks first, Keep it leaves the file, Yes, delete it removes it; the preview member does not see this kit and gets 403 from the API for it and its file.',
  commands='scripts/repairs/baseline.sh ae69b9d 31b07b8 apps/api/test/brand-kit.test.ts; scripts/repairs/webbase.sh ae69b9d 31b07b8 OUT apps/web/test/brand-kit.test.mjs',
  baseline=ev('RR135-baseline.txt') + '\n\n' + web('out/rr135-web.txt', {1}),
  escalation='Development database change (migration 0113, two tables). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New tables and routes. Files are stored in the database (5 MB each, 20 per business), the same way as CRM documents.', rollback='git revert 31b07b8, then migrate down 0113.',
  remaining='None known against the app R-135 description.'),
]
FIELDS = [('Finding', 'item'), ('Status', None), ('Commits', 'commits'), ('Baseline commit', 'base'), ('Authorization', 'auth'), ('Expected behavior and source', 'expected'),
          ('Root cause', 'root'), ('Changed files', 'files'), ('Allowed files and change limit', 'limit'), ('Fixture version', 'fix'), ('Acceptance tests', 'tests'),
          ('Escalation', 'escalation'), ('Risk', 'risk'), ('Rollback', 'rollback'), ('Remaining items', 'remaining')]
for r in RS:
    r['limit'] = LIMIT.format(r['size']); r['fix'] = FIX
    L = [f"# Repair report {r['id']}: {r['title']}", '', f'Date: {DATE}', '']
    for label, key in FIELDS:
        L += [f'## {label}', '', 'READY FOR VERIFICATION' if key is None else r[key], '']
    L += ['## Verification packet', '', f"Commits: {r['commits']}. Baseline: {r['base']}. Fixture: {FIX}.", '',
          'Commands for the verifier, from a fresh worktree:', '', '```', r['commands'], 'cd apps/api && npx vitest run', 'cd apps/web && ADMIN_CRED=<administrator credential file> npm test   (restart the API first: login allows 20 sign-ins per 15 minutes)', '```', '', WEBCMD, '',
          '### Repair session results (not independent)', '', 'Baseline:', '', '```', r['baseline'], '```', '', 'Head: ' + HEAD, '']
    open(f"{REPO}/docs/repairs/{r['id']}-{r['commits'].split()[0].split('..')[0].rstrip(',')}.md", 'w').write('\n'.join(L))
# attempt log
p = f'{REPO}/docs/repairs/attempt-log.md'; s = open(p).read()
rows = ''.join(f"| {r['id']} | {r['item'].replace(' (attempt 2)','')} | {2 if 'attempt 2' in r['item'] else 1} | {r['commits'].split(' (')[0].split(', with')[0]} | READY FOR VERIFICATION |\n" for r in RS if f"| {r['id']} | {r['item'].replace(' (attempt 2)','')} | {2 if 'attempt 2' in r['item'] else 1} |" not in s)
s = s.replace('\nMatrix statuses are not set', rows + '\nMatrix statuses are not set') if rows else s
open(p, 'w').write(s)
print('\n'.join(sorted(f for f in os.listdir(f'{REPO}/docs/repairs') if f[:5] >= 'RR-29')))
