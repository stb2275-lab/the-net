"""Repair report RR-152, plus attempt log row."""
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
HEAD = 'At 8fa440e: API 578 of 578, web 128 of 128 in the full runs (API restarted before the web run). The new API test fails at 50c425f (the grant deadline module does not exist there) and the new web test fails at 50c425f (no Grant deadlines panel). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-152', item='S25-0635 configurable triggers for grant deadlines', title='Grant deadline notices', commits='8fa440e', base='50c425f', size='9 files, 174 insertions, 2 deletions',
  auth=S09 + HR + ' Hourly build check, 18 December 2026 15:51 UTC: pick the next unfinished non-MBP register line.',
  expected='Each member sets their own grant deadline rule under Settings, Notifications (Grant deadlines panel; GET and PUT /v1/notifications/grant-deadlines): on or off and how many days before the close date, 0 to 60, on and 7 days by default (no row is stored until the member saves one). Every hour the worker (grants.deadline_notices) sends one in-app notice (event grant.deadline, which already existed with its delivery defaults, so each member\'s channel choices under Notifications apply) to the business owner, its managers and the project owner, for each grant project not yet submitted and with no decision whose close date is still ahead and, in Central dates, within that person\'s days. The notice reads Grant deadline for <project> on <date and time> Central, shows the funder and links the project (/portal/grants?id=<project>). It is sent once per project, close date and person; a changed close date gets a fresh notice. Same design as bid deadline notices (RR-133).',
  root='The grant calendar showed close dates, but nobody was told when one came near: the grant.deadline notice event existed with no sender and no member rule.',
  files='packages/db/migrations/0126_grant_deadline_alerts.up.sql and .down.sql; apps/api/src/lib/grant-deadlines.ts (new); apps/api/src/routes/v1/notifications.ts; apps/api/src/worker.ts; apps/api/src/jobs/boss.ts; apps/web/app/portal/settings/page.tsx; apps/api/test/grant-deadline-notices.test.ts; apps/web/test/grant-deadline-rule.test.mjs.',
  tests='apps/api/test/grant-deadline-notices.test.ts (3): the rule defaults to on and 7 days without storing a row, 61 days is refused, each member keeps their own; with projects closing in 3, 15, 40, 2 (submitted), 2 (declined), past and 1 day (owned by a sales rep), the owner gets the 3- and 1-day projects with the project link and Central time, the manager at 20 days also gets the 15-day one, the sales rep gets only the project they own, another business gets nothing; a second run sends nothing new; moving the 40-day close date to 2 days sends one more; a member who turns the rule off gets nothing until turning it back on. apps/web/test/grant-deadline-rule.test.mjs: on Settings, Notifications the administrator sets 14 days, the summary and the API read 14, turning it off shows Off; the earlier value is put back.',
  commands='scripts/repairs/baseline.sh 50c425f 8fa440e apps/api/test/grant-deadline-notices.test.ts; scripts/repairs/webbase.sh 50c425f 8fa440e OUT apps/web/test/grant-deadline-rule.test.mjs',
  baseline=ev('RR152-baseline.txt') + '\n\n' + web('out/rr152-web.txt', {1}),
  escalation='Development database change (migration 0126: one table with an own-row policy). In-app notices only; nothing published, deployed, charged or sent outside THE NET. ' + S09,
  risk='Low. Same pattern as bid deadline notices; one hourly worker job reading grant projects.', rollback='git revert 8fa440e, then migrate down 0126.',
  remaining='Email or push delivery of the notice follows each member\'s notification settings and the delivery providers, which are not connected. Grant task due dates are not part of this rule.'),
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
