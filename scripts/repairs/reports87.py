"""Repair report RR-145, plus attempt log row."""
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
HEAD = 'At 3a8da05: API 565 of 565, web 125 of 125 in the full runs (API restarted before the web run). Type checks clean. Also at abf7c46 (test only): weekly-promotion.test.mjs now fails with the login status when a member login is refused, instead of a later 401; the earlier full-run failure came from the login limit late in the run.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-145', item='EIE-0467, EIE-0469, EIE-0475, EIE-0478, EIE-0481, EIE-0482 monthly sponsor performance report', title='Monthly sponsor performance report', commits='3a8da05 (after abf7c46, test only)', base='2748616', size='13 files, 326 insertions, 11 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 13:35 UTC: move to the next unfinished website item (public products page or sponsor placements). The strip, slots and products page were already built (RR-124), so the open sponsor lines were taken.',
  expected='Migration 0122 adds page_views kind sponsor and the definer function app.sponsor_month_report(business, from, to), which returns counts only. POST /v1/pages/views takes kind sponsor with the sponsor profile slug: only a current sponsor (app.current_sponsor_rows) is counted, once per visitor per Central day; bots and the sponsor\'s own people are skipped, any other slug is 404. GET /v1/governance/ads/report?businessId&month=YYYY-MM is read by the business\'s owner or manager, or by the office with ads.manage (MFA), for any of the last twelve Central months (default the current month, marked partial; others 400). It gives placements seen, clicks and questions through placements, sponsor page visits and questions, member page visits, product views, product inquiries (guest questions from product and service pages), and won deals: a deal won in the month with a person who asked through a placement first counts once, credited to the placement they first asked through (EIE-0478). Per placement running in the month: seen, clicks, click rate, questions, won deals and value. No names or email addresses. Web: /sponsors/[slug] sends the visit; Governance, Advertising shows a Monthly sponsor report panel with a month picker for the business\'s own placements, and the office opens any sponsor\'s report from a Results link in the sponsor pipeline (EIE-0482).',
  root='Sponsor results (RR-127) showed totals since each placement began, with no month view, no sponsor page visits or product inquiries, no office view of another business, and a won deal could count under two placements.',
  files='packages/db/migrations/0122_sponsor_monthly_report.up.sql and .down.sql; apps/api/src/routes/v1/governance.ts; apps/api/src/routes/v1/pages.ts; apps/api/test/sponsor-monthly-report.test.ts; apps/web/app/portal/governance/page.tsx; apps/web/app/sponsors/[slug]/page.tsx; apps/web/app/api/view/route.ts; apps/web/components/ViewBeacon.tsx; apps/web/components/portal/SponsorAgreements.tsx; apps/web/lib/portal.ts; apps/web/test/sponsor-month-report.test.mjs; apps/web/test/weekly-promotion.test.mjs (abf7c46, test only).',
  tests='apps/api/test/sponsor-monthly-report.test.ts (2): sponsor page visits count once per visitor per day, a bot, the sponsor\'s own owner and a business that is not a current sponsor (404) are not counted; with two approved placements, seen 3, clicks 1, two questions (one through each placement), a guest product inquiry and one won deal of $4,200 with the person who asked through the first placement, the month report gives those totals, credits the deal once to the first placement only, holds no names or email addresses, the previous month is zero and not partial, 2001-01 is 400, another member 403, the office 200, no sign-in 401. apps/web/test/sponsor-month-report.test.mjs: a guest opens a new sponsor\'s profile page and one visit is counted (a reload adds none); the office opens Results from the sponsor pipeline and sees the report with month to date, 1 sponsor page visit, the placement row and the definitions; picks the previous month and sees no placements; the sponsor business sees its own report; a member asking for another business\'s report gets 403.',
  commands='scripts/repairs/baseline.sh 2748616 3a8da05 apps/api/test/sponsor-monthly-report.test.ts; scripts/repairs/webbase.sh 2748616 3a8da05 OUT apps/web/test/sponsor-month-report.test.mjs',
  baseline=ev('RR145-baseline.txt') + '\n\n' + web('out/rr145-web.txt', {1}),
  escalation='Development database change (migration 0122: one check widened, one read-only definer function). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New report route, function and panel; one new page view kind.', rollback='git revert 3a8da05, then migrate down 0122.',
  remaining='EIE-0478 is met within one sponsor business (one credit per won deal). The report is on screen only; no emailed monthly report is sent.'),
 rep(id='RR-146', item='Verifier note on RR-139: cross-promotion partner can change only the answer', title='Cross-promotion answer guard', commits='bff2e3d', base='3a8da05', size='3 files, 61 insertions, 0 deletions',
  auth=S09 + HR + ' Verifier note with the RR-139 verdict, 18 December 2026 14:00 UTC: the xp_answer update policy lets the receiver rewrite any column the check allows, including link; a column-level grant or trigger would close it.',
  expected='Migration 0123 adds a before-update trigger on cross_promotions: every column as sent (campaign, businesses, name, goal, dates, link, sender, sent time) must stay the same; status may move only from requested to accepted or declined, once; answered_by must be the signed-in user and answered_at set. The answer route already sets only those fields, so nothing changes for members.',
  root='The row rule for the partner (xp_answer) checked who may update, not which columns. A trigger is used rather than a column grant because app.grant_runtime() grants table privileges again on every migration.',
  files='packages/db/migrations/0123_cross_promotion_answer_guard.up.sql and .down.sql; apps/api/test/cross-promotion-guard.test.ts.',
  tests='apps/api/test/cross-promotion-guard.test.ts (2), running SQL as the partner under the runtime role: changing the link is refused, changing the campaign name along with an answer is refused, answering in the sender\'s name is refused, setting status back to requested is refused, and the row is unchanged; then the answer route accepts one request and declines another, and a second answer by SQL is refused. apps/api/test/cross-promotions.test.ts (3) still passes.',
  commands='scripts/repairs/baseline.sh 3a8da05 bff2e3d apps/api/test/cross-promotion-guard.test.ts',
  baseline=ev('RR146-baseline.txt'),
  escalation='Development database change (migration 0123: one trigger). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Applies only to updates of cross_promotions, which the answer route makes in the allowed shape.', rollback='git revert bff2e3d, then migrate down 0123.',
  remaining='None.'),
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
