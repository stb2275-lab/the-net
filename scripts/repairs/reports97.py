"""Repair report RR-161, plus attempt log row."""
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
HEAD = 'At f91b2a6: API 592 of 592 and website 133 of 133 (full runs at 4909b06; f91b2a6 changes only a test type annotation).'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-161', item='LP-0028 member page panel Featured by: every post other members made about this business, pills with avatar and first name and a + more count', title='Featured by on member pages', commits='4909b06, f91b2a6 (test type check fix)', base='ef65df5', size='4 files, 133 insertions, 0 deletions',
  auth=S09 + HR + ' Hourly build routine, 18 December 2026 18:51 UTC: build the next unfinished non-MBP register line.',
  expected='A member page shows a Featured by panel once someone from another listed member business has posted about it. A post counts when it is a recorded share featuring the business (Share Scoreboard) or a repost or quote of its published post on THE NET. Each person appears once, newest first, as a pill with initials and first name, linking to their business page. At most 8 show, followed by + N more for the rest. The business\'s own people and businesses no longer listed are left out. API: GET /v1/businesses/:id/featured-by (public, rate limited) returns total and people [{ firstName, business { name, slug } }]: no user ids, emails, share links or reach. An unlisted or unknown business answers 404.',
  root='Shares and reposts were counted on the Share Scoreboard, but the featured business\'s own page never showed who had featured it.',
  files='apps/api/src/routes/v1/businesses.ts (GET /:id/featured-by); apps/web/app/m/[slug]/page.tsx (panel); apps/api/test/featured-by.test.ts; apps/web/test/featured-by.test.mjs. No database change.',
  tests='apps/api/test/featured-by.test.ts (2): no posts gives total 0; 9 givers share, the first shares again most recently, and a tenth quotes the host\'s post. The result is total 10 with 8 people, the quoter first, then the first giver once, then the next newest; there are no links, ids or emails. After the quoter\'s membership is canceled, total is 9 without them, and their own page and an unknown id answer 404. apps/web/test/featured-by.test.mjs: a new member page has no panel; after another member records a share of it, the panel shows one pill with the giver\'s first name linking to the giver\'s page, no + more, and no share link.',
  commands='scripts/repairs/baseline.sh ef65df5 4909b06 apps/api/test/featured-by.test.ts; scripts/repairs/webbase.sh ef65df5 4909b06 out/rr161-web.txt apps/web/test/featured-by.test.mjs',
  baseline=ev('RR161-baseline.txt') + '\n--- web ---\n' + web('out/rr161-web.txt', [1]),
  escalation='Code only. It shows first names of members of other listed businesses who chose to post publicly about this business, as the requirement asks. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. A read-only public panel built from data the Share Scoreboard already counts.', rollback='git revert f91b2a6 4909b06.',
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
