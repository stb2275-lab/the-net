"""Repair report RR-159, plus attempt log row."""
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
HEAD = 'At ceffb0f: API 588 of 588 and website 131 of 131 in the full runs. The new API test fails at the base 1a59984 (its no-consent check passes there, as expected). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-159', item='C21-0204 integrate attendance and engagement information into the CRM', title='Event attendance in the host CRM', commits='ceffb0f', base='1a59984', size='3 files, 75 insertions, 0 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 18:14 UTC: move straight on to the next unfinished website item.',
  expected='When the host checks in a registrant who agreed to follow-up, the host business\'s CRM contact for that person gets an event activity: Attended <event title> on <Central date>. This is the contact made when they registered (app.registration_lead, RR-75), or a new one if none exists. Registrants who did not agree to follow-up get no CRM record. The host business\'s own people are skipped, as at registration. A second check-in adds nothing. The CRM contact page already lists activities, so the record shows there.',
  root='Registration already became a CRM lead with a Registered for activity, but check-in only set checked_in_at and awarded points, so the CRM never showed who actually attended.',
  files='packages/db/migrations/0129_attendance_crm.up.sql and .down.sql (definer trigger app.attendance_crm after update of checked_in_at on event_registrations); apps/api/test/attendance-crm.test.ts. No route or website change.',
  tests='apps/api/test/attendance-crm.test.ts (2): a member registers with follow-up consent (Registered for record), the host checks them in through the ticket code, and a second scan answers already checked in. The contact then has exactly the Registered record plus Attended <title> on <Month D, YYYY>, it stays one contact, and the host\'s GET of the contact shows it. A member without consent gets no records after check-in, and the host\'s own registration, checked in, adds none.',
  commands='scripts/repairs/baseline.sh 1a59984 ceffb0f apps/api/test/attendance-crm.test.ts',
  baseline=ev('RR159-baseline.txt'),
  escalation='Development database change (migration 0129: one function and one trigger). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. One insert per first check-in, only with follow-up consent.', rollback='git revert ceffb0f, then migrate down 0129.',
  remaining='None. Registration and attendance both reach the host CRM now.'),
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
