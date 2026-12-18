"""Repair report RR-122, plus attempt log row."""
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
HEAD = 'API at bab89e3: 116 test files, 509 of 509 in the full run. Web at bab89e3: 104 of 104 in the full run. Type check (npx tsc --noEmit -p . in apps/api and apps/web) clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-122', item='S25-0778 the homepage must include business success stories (PROMPT 23)', title='Business success stories on the homepage', commits='bab89e3', base='4bc3d1b', size='11 files, 113 insertions, 8 deletions',
  auth=S09 + HR,
  expected='Members already publish posts of the kind Success story from the feed and Publishing. GET /v1/social/feed takes filter=stories, which lists published success story posts the viewer may see (public ones for guests). Migration 0104 adds stories to the homepage section keys; the homepage settings list Business success stories after Recent posts, and administrators show, hide, order and rename it in the admin Homepage tab like the other sections. The homepage shows the three newest public success stories, each with the business name and date and linking to the post, and the section stays hidden when there are none. The member feed gets a Success stories filter.',
  root='The homepage had no business success stories section.',
  files='packages/db/migrations/0104_homepage_success_stories.up.sql and .down.sql; apps/api/src/routes/v1/site.ts; apps/api/src/routes/v1/social.ts; apps/web/components/HomeDiscover.tsx; apps/web/app/page.tsx; apps/web/app/portal/feed/page.tsx; apps/api/test/success-stories.test.ts; apps/api/test/homepage-sections.test.ts and apps/web/test/homepage-sections.test.mjs (section list and positions); apps/web/test/success-stories.test.mjs.',
  tests='apps/api/test/success-stories.test.ts (2 tests): of a public success story, a members success story, a public update and a draft success story, a guest sees only the public success story under filter=stories and a member sees both success stories, never the update or the draft; an unknown filter gets 400. The homepage sections list Business success stories right after Recent posts with its standard heading, and the database refuses an unknown section key. apps/web/test/success-stories.test.mjs: a guest on the homepage sees Business success stories with the new public story, the business name and a link to the post, and not the members-only story; the admin Homepage tab lists the section.',
  commands='scripts/repairs/baseline.sh 4bc3d1b bab89e3 apps/api/test/success-stories.test.ts\nscripts/repairs/webbase.sh 4bc3d1b bab89e3 OUT apps/web/test/success-stories.test.mjs',
  baseline=ev('RR122-baseline.txt') + '\n\n' + web('out/rr122-web.txt', {1}),
  escalation='None. Migration 0104 widens one check; no record changed or removed. Nothing published, deployed or sent. ' + S09,
  risk='Low. The section reads only public posts through the existing feed rules.', rollback='Migration 0104 down, then git revert bab89e3.',
  remaining='None for this line.'),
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
