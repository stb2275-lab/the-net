"""Repair reports RR-154 and RR-155, plus attempt log rows."""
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
HEAD = 'At d26fdcd: API 583 of 583 in the full run. No website file changed since 8fa440e, where the web run passed 128 of 128. Each new API test fails at its base. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-154', item='S25-0067 notify the selected member before publication (Spotlight of the Month)', title='Spotlight selected notice', commits='1540aa5, 70f3ca4', base='37c532f', size='2 files, 67 insertions, 2 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 16:41 UTC: move straight on to the next unfinished website item.',
  expected='When a publisher approves a Spotlight of the Month (status scheduled, through the status workflow or the earlier publish control), the owner and managers of the featured business each get one notice (event spotlight.selected, which already existed with its delivery defaults: in-app, push and email immediate) titled Your business is Spotlight of the Month for <Month Year>, with It publishes on <date and time> Central. Headline: <headline>, linking /portal/interviews. It is sent once per spotlight and publication time, so returning it to draft and approving it again at the same time sends nothing new, and a changed publication time sends a fresh notice. When a scheduled spotlight is withdrawn before it runs, they get a spotlight.update notice that it will not run as scheduled. The existing notice at publication (spotlight.published) is unchanged.',
  root='The spotlight.selected event existed since migration 0008 but nothing sent it, so a member first heard about their Spotlight when it was already published.',
  files='apps/api/src/routes/v1/spotlight.ts; apps/api/test/spotlight-selected-notice.test.ts. No database or website change.',
  tests='apps/api/test/spotlight-selected-notice.test.ts (2): no notice before approval; after approval the owner and a manager each have exactly the notice with the month, the Central publication time and headline, and the /portal/interviews link; another business has none; returned and approved again at the same time adds none; withdrawing the scheduled spotlight sends one will-not-run notice to the business and none to another. spotlight-schedule.test.ts and spotlight.test.ts still pass. 70f3ca4 moved the test to its own month (17 ahead): in the parallel full run it collided with spotlight-schedule.test.ts on month 20.',
  commands='scripts/repairs/baseline.sh 37c532f 70f3ca4 apps/api/test/spotlight-selected-notice.test.ts',
  baseline=ev('RR154-baseline.txt'),
  escalation='Code only. In-app notices, plus push and email queued per each member\'s settings to the outbox, which sends nothing while the delivery providers are not connected. Nothing published, deployed, charged or sent outside THE NET. ' + S09,
  risk='Low. Two notices added to existing approval and withdrawal steps.', rollback='git revert 70f3ca4 1540aa5.',
  remaining='None. (RR-153 was not used: S25-0306, CRM leads from consenting event attendees, turned out to be built already in RR-75 by the registration_lead trigger, so nothing was changed for it.)'),
 rep(id='RR-155', item='Verifier finding W-06: app.biz_manage returned null for a caller with no role, so definer guards in app.sponsor_month_report and app.save_card_exchange did not refuse', title='Business manager check never null', commits='d26fdcd', base='70f3ca4', size='3 files, 43 insertions, 0 deletions',
  auth=S09 + HR + ' Verifier finding W-06, 18 December 2026 16:50 UTC: use coalesce or is not true, make biz_manage return false instead of null, and add a test that calls the function as a non-member.',
  expected='app.biz_manage(b) returns true for an active owner or manager of the business and false for anyone else, never null. So app.sponsor_month_report raises not allowed for a member of another business (without ads.manage), and app.save_card_exchange raises not allowed for a member of neither business. Row rules and API checks that use biz_manage already treated null as no, so they behave the same.',
  root='biz_manage was app.biz_role(b) in (owner, manager); biz_role returns null when the caller has no role, so the result was null, and if not (null or false) is null, which skips the raise in plpgsql. Fixing the shared function fixes both guards and any later one.',
  files='packages/db/migrations/0127_biz_manage_not_null.up.sql and .down.sql; apps/api/test/biz-manage-guard.test.ts.',
  tests='apps/api/test/biz-manage-guard.test.ts (3), as the runtime role: biz_manage is true for the owner and false for another member; another member calling app.sponsor_month_report for the business gets not allowed while the owner gets the report; a member of neither business calling app.save_card_exchange on an approved exchange gets not allowed and the exchange stays unsaved.',
  commands='scripts/repairs/baseline.sh 70f3ca4 d26fdcd apps/api/test/biz-manage-guard.test.ts',
  baseline=ev('RR155-baseline.txt'),
  escalation='Development database change (migration 0127: one function redefined). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. The function now gives false where it gave null; every caller already read null as no.', rollback='git revert d26fdcd, then migrate down 0127.',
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
