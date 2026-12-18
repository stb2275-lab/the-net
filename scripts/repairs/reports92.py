"""Repair report RR-156, plus attempt log row."""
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
HEAD = 'At f5e47f8: API 586 of 586 and website 129 of 129 in the full runs. The new API and website tests fail at the base 134faf5. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-156', item='S25-0305 event analytics for the host (page visits, registrations, attendance and the rest)', title='Event results for hosts', commits='f5e47f8', base='134faf5', size='10 files, 182 insertions, 10 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 16:41 UTC: move straight on to the next unfinished website item.',
  expected='Opening a published or completed event page on the website counts one visit per visitor per Central day (the same one-way daily code as member page views; bots and the host business\'s own people are not counted). GET /v1/events/:id/analytics, for the host only (owner or manager of the organizing business), returns page visits, visits in the last 7 days, registrations, seats registered, seats checked in, attendance percent (checked in over registered), percent of visits that registered, waitlisted, waiting for payment, canceled, agreed to follow-up, registered through partner websites, guests, and a plain definition of each figure. Percentages are empty when there is nothing to divide by. The portal Events page shows these under Event results for the host. Anyone else gets 403.',
  root='Hosts had registration and check-in lists but no figures, and event page visits were never counted, so there was no way to compare visits with registrations or registrations with attendance.',
  files='packages/db/migrations/0128_event_page_views.up.sql and .down.sql (page_views kind event); apps/api/src/routes/v1/pages.ts (kind event with eventId); apps/api/src/routes/v1/events.ts (GET /:id/analytics); apps/web/app/api/view/route.ts; apps/web/components/ViewBeacon.tsx; apps/web/app/events/[id]/page.tsx; apps/web/app/portal/events/page.tsx (Event results panel); apps/api/test/event-analytics.test.ts; apps/web/test/event-results.test.mjs.',
  tests='apps/api/test/event-analytics.test.ts (3): three members visit (one twice), the host and a bot visit, so 3 visits are stored for the host business; a slug instead of an event id gives 400 and an unknown event 404; after two members register (one with 2 seats and follow-up consent), one cancels, a guest registers and one member checks in, the host gets visits 3, registrations 3, registered 4, checked in 2, attendance 50, registered from visits 100, canceled 1, follow-up 1, guests 1, while a member gets 403; a new event shows no percentages. apps/web/test/event-results.test.mjs: a signed-in member opens a members-only event page twice, the host sees 1 page visit and 0 registered under Event results.',
  commands='scripts/repairs/baseline.sh 134faf5 f5e47f8 apps/api/test/event-analytics.test.ts; scripts/repairs/webbase.sh 134faf5 f5e47f8 out/rr156-web.txt apps/web/test/event-results.test.mjs',
  baseline=ev('RR156-baseline.txt') + '\n--- web ---\n' + web('out/rr156-web.txt', [1]),
  escalation='Development database change (migration 0128: one allowed value added to a check). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. A new read-only route for hosts and one more counted page kind.', rollback='git revert f5e47f8, then migrate down 0128.',
  remaining='None for the host figures. Visits to members-only event pages are counted only for signed-in members, who are the only ones who can open them.'),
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
