"""Repair report RR-160, plus attempt log row."""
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
HEAD = 'At 5215149: API 590 of 590 and website 132 of 132 in the full runs. The new API and website tests fail at the base b2703d3. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-160', item='LP-0022 members who gave the most shares sort to the top of their industry, with a note saying so', title='Directory sorted by shares given', commits='5215149', base='b2703d3', size='6 files, 150 insertions, 4 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 18:45 UTC: move straight on to the next unfinished website item.',
  expected='When a visitor picks an industry in the member directory, members who gave the most shares in the current Central month come first. Shares are counted as on the Share Scoreboard: recorded shares plus reposts and quotes of another member\'s published post. Members with the same count, or with none, follow by name. A note above the list says so and links the Share Scoreboard, and each member with shares shows N shares given this month. Without an industry the directory stays in name order and says to pick an industry. API: GET /v1/businesses?industryId=..&sort=shares returns sharesGiven and month, pages with an offset cursor o:<n>, and answers 400 without an industry or with another cursor. App.month_shares_given(month) is a definer function that returns only the giving business ids.',
  root='The directory page already said Members who give the most shares sort to the top of their industry, but the list was always in name order. The note claimed something that was not built.',
  files='packages/db/migrations/0130_month_shares_given.up.sql and .down.sql; apps/api/src/routes/v1/businesses.ts; apps/web/app/members/page.tsx; apps/api/test/directory-share-sort.test.ts; apps/web/test/directory-share-sort.test.mjs.',
  tests='apps/api/test/directory-share-sort.test.ts (2): three members in their own industry, named A, B and C. C gave 2 shares this month, B gave 1, and A gave 3 in earlier months only, so the order is C 2, B 1, A 0, while name order stays A, B, C. After A reposts B\'s post twice, the first page of 2 is A 2 then C 2 with cursor o:2, and the second page is B with no cursor. Sort without an industry and a bad cursor each answer 400. apps/web/test/directory-share-sort.test.mjs: two new members in their own sub-industry, where the later name records a share of the other. The directory for that industry shows the note, the sharing member first with 1 share given this month, and the other second with no count. The plain directory shows no note.',
  commands='scripts/repairs/baseline.sh b2703d3 5215149 apps/api/test/directory-share-sort.test.ts; scripts/repairs/webbase.sh b2703d3 5215149 out/rr160-web.txt apps/web/test/directory-share-sort.test.mjs',
  baseline=ev('RR160-baseline.txt') + '\n--- web ---\n' + web('out/rr160-web.txt', [1]),
  escalation='Development database change (migration 0130: one read-only definer function). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. A new sort option, and the directory uses it only when an industry is picked.', rollback='git revert 5215149, then migrate down 0130.',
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
