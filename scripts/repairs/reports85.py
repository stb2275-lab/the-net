"""Repair report RR-143, plus attempt log row."""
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
HEAD = 'At b42aa43: API 561 of 561, web 123 of 123 in the full runs (API restarted before the web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-143', item='C21-0033 pinned announcements', title='Pinned announcements at the top of the feed', commits='b42aa43', base='d79ca39', size='6 files, 193 insertions, 22 deletions',
  auth=S09 + HR,
  expected='Migration 0120 adds posts.pinned_at, pinned_by and pin_until with a check that they go together. POST /v1/social/posts/:id/pin {pinned, until} needs content.moderate: only a published post can be pinned, the last day is optional and must be today or later in Central time, at most three posts are pinned at once (pin_limit), and pin and unpin are audited. A pin shows until the end of its last day in Central time; an expired pin or a removed or deleted post no longer shows or counts. GET /v1/social/feed returns pinned (live pinned posts, newest pin first) for the All view on its first page with no search or narrowing, leaves them out of posts so each is listed once, and returns canPin. Every post carries pinned null or {at, until}. The feed shows pinned posts first tagged Pinned announcement (and until DATE), and gives the office Pin to the top (Last day, optional) and Unpin; members see no pin buttons.',
  root='The feed had no way for the office to keep an announcement at the top.',
  files='packages/db/migrations/0120_pinned_announcements.up.sql and .down.sql; apps/api/src/routes/v1/social.ts; apps/api/test/pinned-announcements.test.ts; apps/web/app/portal/feed/page.tsx; apps/web/test/pinned-announcements.test.mjs.',
  tests='apps/api/test/pinned-announcements.test.ts (2): a member cannot pin (403), a draft and a past last day are refused, a pinned post leads the All view with its last day and is not repeated in posts, canPin is false for a member and true for the office, later pages and searches carry no pins, the post page carries pinned, three pins then pin_limit, newest pin first, the audit row; unpinning frees a place, an expired pin and a deleted post drop out of the pinned list and the count. apps/web/test/pinned-announcements.test.mjs: the office pins a member\'s announcement from the feed with a last day, the member sees it once at the top tagged Pinned announcement until the date and no pin buttons, and Unpin returns it to its place.',
  commands='scripts/repairs/baseline.sh d79ca39 b42aa43 apps/api/test/pinned-announcements.test.ts; scripts/repairs/webbase.sh d79ca39 b42aa43 OUT apps/web/test/pinned-announcements.test.mjs',
  baseline=ev('RR143-baseline.txt') + '\n\n' + web('out/rr143-web.txt', {1}),
  escalation='Development database change (migration 0120: three columns, one check, one index). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Posts without a pin are unchanged; the feed page flash after a pin says the pin was saved.', rollback='git revert b42aa43, then migrate down 0120.',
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
