"""Repair reports RR-127 and RR-128, plus attempt log rows."""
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
HEAD = 'At d3a68d7: API 521 of 521 and web 111 of 111 in the full runs (API restarted before the web run). An earlier web run at 0832aed had 110 of 111: governance-fixes found two Placements headings, fixed in ac6e1cc. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-127', item='S25-0346 sponsor analytics: verified impressions, clicks, inquiries and attributable conversions', title='Sponsor analytics', commits='0832aed, ac6e1cc', base='5bf2bd4', size='10 files, 233 insertions, 8 deletions; heading fix 2 lines',
  auth=S09 + HR,
  expected='Migration 0107 adds ad_impressions (ad, Central day, one-way visitor code, unique per day), with read rules the same as ad_clicks. When at least half of a sponsored placement is on screen for one second, the website (components/AdImpressions.tsx through /api/view kind ads) calls POST /v1/governance/ads/impressions with up to 20 ids. Each visitor counts once a day per running approved placement; bots and empty user agents are skipped. GET /v1/governance/ads/analytics?businessId= is for business managers or ads.manage. For each placement it gives seen, clicks, click rate, questions (sponsor-page questions that carry the placement), won deals (CRM deals marked won with a person who asked through the placement, won on or after the question) with their value, plus totals and plain definitions. The Advertising tab shows a Sponsor results panel. The monthly sponsor report adds seen next to clicks, and the placements note no longer says impressions are not measured. ac6e1cc renames the panel heading to Sponsor results, because "Results of your placements" also matched the governance test\'s Placements heading.',
  root='Only clicks were counted. Impressions, questions and conversions per placement were not measured or shown to sponsors.',
  files='packages/db/migrations/0107_sponsor_ad_analytics.up.sql and .down.sql; apps/api/src/routes/v1/governance.ts; apps/api/src/lib/monthly-reports.ts; apps/api/test/sponsor-analytics.test.ts; apps/web/components/AdImpressions.tsx; apps/web/components/SponsoredSlot.tsx; apps/web/app/api/view/route.ts; apps/web/app/portal/governance/page.tsx; apps/web/test/sponsor-analytics.test.mjs.',
  tests='apps/api/test/sponsor-analytics.test.ts (2): a placement is not counted before approval; after approval two visitors count 2 seen, a repeat and a duplicate id do not add, a bot and an empty user agent are skipped, and an empty list is 400; after a click, a question through the placement on the sponsor page and a won deal with that person (plus a won deal with someone else), the business sees seen 2, clicks 1, rate 50 percent, questions 1, won deals 1, value $1,850.00, and the totals and four definitions; another member gets 403, ads.manage 200, signed out 401. apps/web/test/sponsor-analytics.test.mjs: a new approved placement starts at 0 seen; scrolled into view on /products it counts 1, and a reload by the same visitor stays 1; the Advertising tab shows Sponsor results with the placement row "1 seen · 0 clicks (0%) · 0 questions · 0 won deals" and the definitions.',
  commands='scripts/repairs/baseline.sh 5bf2bd4 0832aed apps/api/test/sponsor-analytics.test.ts; scripts/repairs/webbase.sh 5bf2bd4 ac6e1cc OUT apps/web/test/sponsor-analytics.test.mjs',
  baseline=ev('RR127-baseline.txt') + '\n\n' + web('out/rr127-web.txt', {1}),
  escalation='Development database change (migration 0107, one table). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Adds counting and a read-only report. Behind the website, all visitors reach the API from the website server, so the visitor code uses the forwarded address where the host passes one (x-forwarded-for), as page views already do.', rollback='git revert ac6e1cc 0832aed, then migrate down 0107.',
  remaining='None for this line.'),
 rep(id='RR-128', item='Verifier note on RR-124: placement date window used the server (UTC) day', title='Placement days on Central time', commits='d3a68d7', base='ac6e1cc', size='2 files, about 40 insertions',
  auth=S09 + HR,
  expected='The public placement list and the seen route use the Central date for starts_on and ends_on, not current_date, so a placement starts and ends at Central midnight. A click is recorded on the Central day, and the click visitor code uses the Central day.',
  root='current_date is the database server day (UTC), 6 hours ahead of Central in the evening.',
  files='apps/api/src/routes/v1/governance.ts; apps/api/test/ad-central-day.test.ts.',
  tests='apps/api/test/ad-central-day.test.ts: approved one-day placements for Central yesterday, today and tomorrow list only today\'s; its click is recorded on the Central day; seen is recorded on the Central day only for today\'s. The UTC and Central days differ only from 6 PM to midnight Central, so the test also checks that the routes no longer use the server-day form.',
  commands='scripts/repairs/baseline.sh ac6e1cc d3a68d7 apps/api/test/ad-central-day.test.ts',
  baseline=ev('RR128-baseline.txt'),
  escalation='None. API only; no database change. ' + S09,
  risk='Low.', rollback='git revert d3a68d7.',
  remaining='At base the test fails on the source check at any hour; outside 6 PM to midnight Central the behavior checks alone would pass at base too.'),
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
