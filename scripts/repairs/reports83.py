"""Repair report RR-141, plus attempt log row."""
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
HEAD = 'At b844b49: API 556 of 556, web 121 of 121 in the full runs (API restarted before the web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-141', item='C21-0211 task assignments in collaboration rooms', title='Room task assignments', commits='b844b49', base='3283373', size='6 files, 268 insertions, 2 deletions',
  auth=S09 + HR,
  expected='Migration 0118 adds collab_room_tasks (title 2 to 160, assigned to a person in the room, optional due date, done time and person, added by) and four task actions on the room history. Row rules: only people in the room read tasks; a person in the room adds one only for a person in the room; only the person assigned, the person who added it or the room host changes it. POST /v1/spotlight/rooms/:id/tasks {title, assignedTo, dueOn} and POST /v1/spotlight/rooms/:id/tasks/:tid {done} or {assignedTo}: the person assigned, the adder or the host marks done or reopens; only the adder or the host reassigns, only to a person in the room, and a done task must be reopened first. GET plans adds tasks (Open, Overdue when the due date has passed in Central time, Done), "N of M tasks done" and the room people. The person assigned is told in the app ("Task for you in ROOM: TITLE"), except when assigning yourself. The room page gets a Tasks panel (add, Mark done, Reopen, Reassign) and the history lists added task, marked done, reopened task and reassigned task.',
  root='Collaboration rooms had posts, milestones and meetings but no way to assign work to a person in the room.',
  files='packages/db/migrations/0118_room_tasks.up.sql and .down.sql; apps/api/src/routes/v1/room-plans.ts; apps/api/test/room-tasks.test.ts; apps/web/app/portal/rooms/page.tsx; apps/web/test/room-tasks.test.mjs.',
  tests='apps/api/test/room-tasks.test.ts (2): a task for a person outside the room, a 1-character title and a person outside the room are refused, the plans are hidden from outsiders; three tasks show Overdue, Open and Open in order with mine flags and "0 of 3 tasks done"; the person assigned gets the in-app notices with the room link and nobody is told about a task they gave themselves; a person not assigned cannot mark it, the assignee marks done ("1 of 3 tasks done"), the host reopens, a non-adder cannot reassign, reassigning to an outsider and an empty change are refused, the adder reassigns to the host who is told, a done task cannot be reassigned, the history rows, and an outsider reading the table directly sees no rows. apps/web/test/room-tasks.test.mjs: a member adds two tasks for a partner in the room (Open with due date, Overdue), the partner sees For you, has no Reassign and marks it done, the adder reopens and reassigns it to themselves, and the history lists each step.',
  commands='scripts/repairs/baseline.sh 3283373 b844b49 apps/api/test/room-tasks.test.ts; scripts/repairs/webbase.sh 3283373 b844b49 OUT apps/web/test/room-tasks.test.mjs',
  baseline=ev('RR141-baseline.txt') + '\n\n' + web('out/rr141-web.txt', {1}),
  escalation='Development database change (migration 0118, one table, history check widened, one notification default). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New table, routes and panel.', rollback='git revert b844b49, then migrate down 0118.',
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
