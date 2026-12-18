"""Repair report RR-158, plus attempt log row."""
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
HEAD = 'At 7d10a43: website 131 of 131 in the full run. No API file changed since f5e47f8, where the API run passed 586 of 586. The new website test fails at the base bee36ab. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-158', item='S25-0093 allow members to preview desktop and mobile layouts before publishing', title='Preview my page at desktop and phone width', commits='7d10a43', base='bee36ab', size='5 files, 113 insertions, 3 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 16:41 UTC: move straight on to the next unfinished website item.',
  expected='On My Profile, Preview my page opens /portal/profile/preview. It shows the member\'s own public page in a frame 1280 pixels wide (scaled to fit) or 390 pixels wide for a phone, in English or Spanish, with the story sections as saved, whether or not the page is published. The frame says Preview of your page, and adds that it is not published yet when it is not. The frame loads /m/<slug>?preview=1, which uses the existing team-only API GET /v1/pages/:businessId/preview. For anyone who is not on that business team, ?preview=1 is the ordinary public page with no drafts. Only that preview address may be framed, and only by THE NET\'s own site (X-Frame-Options SAMEORIGIN); every other page stays DENY. Preview visits are not counted as page views.',
  root='The API had a preview route for the business team since the page builder was written, but no website page used it, so a member could see the page only by publishing it.',
  files='apps/web/app/m/[slug]/page.tsx (preview mode); apps/web/app/portal/profile/preview/page.tsx (new); apps/web/app/portal/profile/page.tsx (Preview my page link); apps/web/next.config.ts (SAMEORIGIN for /m/:slug?preview=1 only); apps/web/test/page-preview.test.mjs. No API or database change.',
  tests='apps/web/test/page-preview.test.mjs: a new member saves English and Spanish text for one story section without publishing. /m/<slug>?preview=1 for a visitor carries X-Frame-Options SAMEORIGIN and none of the draft text; /m/<slug> carries DENY. From My Profile, Preview my page shows a 1280 frame with the English text and the not published yet note. Phone shows a 390 frame whose window is 390 pixels wide. Spanish shows the Spanish text. After publishing, the note no longer says not published.',
  commands='scripts/repairs/webbase.sh bee36ab 7d10a43 out/rr158-web.txt apps/web/test/page-preview.test.mjs',
  baseline=web('out/rr158-web.txt', [1]),
  escalation='Website code only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. A read-only view for the business team. The only header change is that the preview address may be framed by the same site.', rollback='git revert 7d10a43.',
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
