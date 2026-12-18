"""Repair report RR-126, plus attempt log row."""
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
HEAD = 'At 127db95: API 518 of 518 and web 110 of 110 in the full runs (API restarted before the web run). Type checks clean in apps/api and apps/web.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-126', item='S25-0569 grace periods (matching member app R-128)', title='Dues grace period', commits='127db95', base='37a9002', size='13 files, about 300 insertions',
  auth=S09 + HR,
  expected='Migration 0106 adds membership_settings.grace_days (0 to 90, default 0). The definer app.apply_dues_grace() works on memberships that have a paid-through date, are not complimentary and are not billed through a card subscription. When today (association time) is past the paid-through date but within the grace days, the status is grace (good standing, page stays listed) and grace_until is the end of the last grace day. After that, the status is expired (lapsed, page no longer listed). A paid-through date in the future gives active. A lapsed membership that falls inside a longer grace period set later goes back to grace. It runs on the membership status, access and roster reads, after a grace change, and hourly in the worker (queue membership.dues_grace). POST /v1/admin/membership/settings takes graceDays (subscriptions.manage); tiersEnforced is now optional. The roster returns graceDays, and each member in grace gets duesStatus "Grace period until <date>" and grace {pastDueSince, lastDay}. /v1/membership/status returns grace. The CRM member record returns duesGrace for the linked member\'s businesses (definer app.member_dues_grace). On the website: the admin Membership tab has a grace period field and a roster tag. The member Home shows a notice with the past-due date and the last grace day, Settings shows a Grace period row, and the CRM member record shows a Dues line.',
  root='The website had a grace status but nothing set it, and a membership whose paid-through date had passed stayed active with no end. There was no grace period setting.',
  files='packages/db/migrations/0106_dues_grace_period.up.sql and .down.sql; apps/api/src/routes/v1/membership-program.ts; apps/api/src/routes/v1/membership.ts; apps/api/src/routes/v1/crm-appointments.ts; apps/api/src/worker.ts; apps/api/src/jobs/boss.ts; apps/api/test/dues-grace.test.ts; apps/web/app/portal/admin/page.tsx; apps/web/app/portal/page.tsx; apps/web/app/portal/settings/page.tsx; apps/web/app/portal/crm/appointments.tsx; apps/web/test/dues-grace.test.mjs.',
  tests='apps/api/test/dues-grace.test.ts (6): only subscriptions.manage sets it, 0 to 90 days, an empty body is refused; within the grace period the status is grace with pastDueSince = paid-through + 1 and lastDay = paid-through + grace days, the business stays listed, and the roster shows the tag and dates; the CRM member record of a linked contact shows the business, past-due date and last day; past the last grace day, or the day after paid-through with 0 days, the status is expired and the business is not listed, a longer grace period set later brings it back to grace, and a paid-through date of today gives active; shortening the period lapses a member past the new last day, and a manual payment brings a grace member back to active with no grace dates; complimentary memberships and memberships with no paid-through date are left alone. apps/web/test/dues-grace.test.mjs: the admin sets 10 days on the Membership tab and the roster tags the member "Grace period until <date>"; the member sees the Home notice and the Settings row with both dates; the page stays listed; with 0 days the status is expired and the notice is gone. The setting is put back at the end.',
  commands='scripts/repairs/baseline.sh 37a9002 127db95 apps/api/test/dues-grace.test.ts; scripts/repairs/webbase.sh 37a9002 127db95 OUT apps/web/test/dues-grace.test.mjs',
  baseline=ev('RR126-baseline.txt') + '\n\n' + web('out/rr126-web.txt', {1}),
  escalation='Development database change (migration 0106: one column, two definer functions). Behavior change on purpose: a membership whose paid-through date has passed now lapses after the grace period, where before it stayed active with no end. Card subscription memberships are not touched; their status follows the payment processor. Nothing published, deployed, charged or sent. ' + S09,
  risk='Medium. Lapsing changes good standing for members whose paid-through date has passed. The development database had none when this was built. At base, 1 of the 6 API tests passes (complimentary and no-date memberships were already left alone).', rollback='git revert 127db95, then migrate down 0106. Memberships already set to expired stay expired until a payment or an office change.',
  remaining='The web test reads and writes the development database directly (DEV_OWNER_DB, default the local thenet_dev) to move a paid-through date into the past.'),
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
