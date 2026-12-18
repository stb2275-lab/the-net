"""Repair report RR-123, plus attempt log row."""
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
HEAD = 'API unchanged since bab89e3 (509 of 509 in the full run). Web at 38cbb78: 105 of 105 in the full run (a first run without an API restart hit the sign-in rate limit on 13 late files; rerun after restart clean). Type check (npx tsc --noEmit -p . in apps/web) clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-123', item='S25-0100 Refer My Business, S25-0101 Share My Business, S25-0211 Connect With This Business (member page calls to action)', title='Connect, refer and share buttons on member pages', commits='38cbb78', base='915e434', size='3 files, 79 insertions',
  auth=S09 + HR,
  expected='The public member page /m/[slug] adds three buttons. Connect With This Business opens the member introductions form (Ask for an introduction) with this business chosen. Refer My Business opens the Send a referral form with this business as the receiving member. Signed-out visitors go through sign-in and land on the filled-in form. People on the business do not see Connect or Refer on their own page. Share My Business opens the device share sheet where the browser has one, and otherwise copies the page link and says so (components/ShareBusiness.tsx). No new data or API route: both forms already took the business id (to=).',
  root='Member pages had no Refer My Business, Share My Business or Connect With This Business buttons.',
  files='apps/web/app/m/[slug]/page.tsx; apps/web/components/ShareBusiness.tsx; apps/web/test/member-page-actions.test.mjs.',
  tests='apps/web/test/member-page-actions.test.mjs: a guest on another member\'s page sees Connect With This Business and Refer My Business linking to sign-in with next set to the introductions and referral forms for that business; a signed-in member with no share sheet clicks Share My Business, sees the note and finds the page link /m/<slug> on the clipboard; Refer My Business opens Send a referral with that business selected; Connect With This Business opens Ask for an introduction with that business selected; on the member\'s own page Connect and Refer are absent and Share is shown.',
  commands='scripts/repairs/webbase.sh 915e434 38cbb78 OUT apps/web/test/member-page-actions.test.mjs',
  baseline=web('out/rr123-web.txt', {1}),
  escalation='None. Website only; no database or API change. Nothing published, deployed or sent. ' + S09,
  risk='Low. The buttons open existing forms that keep their own checks.', rollback='git revert 38cbb78.',
  remaining='None for these lines.'),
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
