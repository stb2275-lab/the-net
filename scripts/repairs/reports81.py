"""Repair report RR-138, plus attempt log row."""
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
HEAD = 'At df6def3: API 550 of 550, web 119 of 119 in the full runs (API restarted before the web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-138', item='C21-0163 weekly business promotion campaigns (matching member app R-137)', title='Weekly business promotion', commits='df6def3', base='4fa87cb', size='12 files, 553 insertions, 4 deletions',
  auth=S09 + HR,
  expected='Migration 0116 adds promo_weeks (one per Monday per network: theme 1 to 80, note up to 300, Not published or Published), promo_requests (one per business per Monday: note up to 200, Asked, Withdrawn or Featured) and promo_features, and the definer app.current_promotion(). Row rules: requests are seen by people in the business and by the office (spotlight.manage); only the owner or a manager asks; weeks and features are office only. Weeks run Monday to Sunday in Central time. Routes under /v1/promotions: GET requests?businessId= (own requests and the next 12 Mondays), POST requests {businessId, weekStart, note} (a Monday, this week or later, one per week; a withdrawn request can be renewed), POST requests/:id/withdraw (until featured); office GET admin, POST admin/weeks, PUT admin/weeks/:id, POST admin/weeks/:id/feature {businessId} (asked for that week, in good standing, up to 5), POST admin/weeks/:id/remove, POST admin/weeks/:id/publish (at least one featured) and unpublish; every change is audited; removing the last featured business takes the week back to Not published. GET /v1/promotions/current gives the published week running today with the featured businesses still in good standing and a post for each: "This week THE NET is promoting BUSINESS: SERVICES. PAGE LINK" (services left out when the business has none). Home shows "This week\'s business promotion" with theme, dates, note, View page and Copy a post; nothing is posted for members. Sidebar My page gets Weekly Promotion (ask, list, withdraw); the admin console gets a Weekly promotion tab (create week, theme and note, feature, remove, publish, unpublish, requests for weeks not created yet).',
  root='There was no way to run a weekly business promotion: no member request, no office selection and nothing on Home.',
  files='packages/db/migrations/0116_weekly_promotion.up.sql and .down.sql; apps/api/src/routes/v1/promotions.ts; apps/api/src/routes/index.ts; apps/api/test/weekly-promotion.test.ts; apps/web/components/portal/WeeklyPromotion.tsx; apps/web/app/portal/promotion/page.tsx; apps/web/app/portal/page.tsx; apps/web/app/portal/admin/page.tsx; apps/web/components/portal/SideNav.tsx; apps/web/test/weekly-promotion.test.mjs; apps/web/test/site.test.mjs (page added to the portal page list).',
  tests='apps/api/test/weekly-promotion.test.ts (4): an owner asks for this week with a note, a second ask, a past week, a non-Monday and a 201-character note are refused, a sales rep cannot ask but can read, another business gets 403; withdraw, a second withdraw refused, ask again; members get 403 on office routes; the office list shows requests for weeks not created; a Tuesday and an 81-character theme are refused, one week per Monday, publish with nothing featured refused, a business that did not ask and a suspended one cannot be featured, five are featured and a sixth gets week_full, a featured request cannot be withdrawn, Home shows nothing before publishing; after publishing Home shows the week, dates, note and five businesses in order with the post text (with and without services), a business suspended later drops off, unpublish hides it, remove returns the request to Asked, theme change, and the audit rows for created, featured, published, unpublished, removed and changed. apps/web/test/weekly-promotion.test.mjs: a new owner opens Weekly Promotion from the sidebar, asks for this week with a note, the week is no longer offered, withdraws, asks again; a second business asks; the office creates or updates this week on the admin tab, features both and publishes; the owner\'s Home shows the card with theme, note, both businesses, View page links and Copy a post buttons, and the post text from the API; Unpublish removes the card.',
  commands='scripts/repairs/baseline.sh 4fa87cb df6def3 apps/api/test/weekly-promotion.test.ts; scripts/repairs/webbase.sh 4fa87cb df6def3 OUT apps/web/test/weekly-promotion.test.mjs',
  baseline=ev('RR138-baseline.txt') + '\n\n' + web('out/rr138-web.txt', {1}),
  escalation='Development database change (migration 0116, three tables, one function). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New tables and routes. The Home card appears only during a published week.', rollback='git revert df6def3, then migrate down 0116.',
  remaining='The web test reuses this week\'s promotion in the development database (one per Monday) and removes earlier runs\' featured businesses before featuring its own.'),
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
