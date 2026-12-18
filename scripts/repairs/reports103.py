"""Repair report RR-167, plus attempt log row."""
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
HEAD = 'At bb2e0cd: API 606 of 606 and website 136 of 139 in the full run; the three failures (team-roles, texas-businesses, weekly-promotion) were the login and registration rate limits late in the run and all three pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-167', item='Feature self-explanation audit: N-01 menu descriptions, N-03 Business Exchange name, N-04 Members and Map name, N-07 Community hub, F-12 Business Exchange tab lines', title='Menu descriptions and one name per page', commits='bb2e0cd', base='045b68a', size='8 files; no migration',
  auth=S09 + HR + ' Coordinator keep-alive 21:20 UTC: continue with the Business Exchange name and menu descriptions.',
  expected='Each of the 44 member portal menu entries carries a one-line description: on a computer it shows on hover (title), and in the open phone menu it shows as small grey text under the name. For example Introductions: Ask a member to connect you with someone. The page heading matches the menu: Business Exchange (was Member network), Members and Map (was Members or Members and map), and Community is renamed Community hub in the menu and on the page with the line Courses, discussions, the map and levels for the whole network, pointing to Industry Communities for groups by industry. Each Business Exchange tab shows one line saying what it is for, for example Quotes: Ask several members to price a job and compare.',
  root='The audit found the menu had names only, two pages used a different name from their menu entry, and Community and Industry Communities sounded alike.',
  files='apps/web/components/portal/SideNav.tsx (hint per entry, title, span); apps/web/app/globals.css (hint hidden on a computer, shown in the open phone menu); apps/web/app/portal/network/page.tsx (heading, TAB_LINE); apps/web/app/portal/members/page.tsx and community/page.tsx (headings); apps/web/app/community/page.tsx (card name); apps/web/test/menu-hints.test.mjs.',
  tests='apps/web/test/menu-hints.test.mjs: on a 1440 wide screen every portal menu link has a description title, Introductions reads Ask a member to connect you with someone, the grey line is hidden; Business Exchange heading and Quotes tab line; Members and Map and Community hub headings and menu name; on a 390 wide phone screen the open menu shows the Introductions description under its name.',
  commands='scripts/repairs/webbase.sh 045b68a bb2e0cd out/rr167-web.txt apps/web/test/menu-hints.test.mjs',
  baseline='--- web ---\n' + web('out/rr167-web.txt', [1]),
  escalation='Wording and menu display only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. No data or route changes.', rollback='git revert bb2e0cd.',
  remaining='N-02 phone Business tab subtitles (phone thread), N-05 Member Database, N-06 shared Members line, N-08 room whiteboard tab, N-09 CRM tab groups, F-18 How points work, F-23 per-agent line, E-09.'),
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
