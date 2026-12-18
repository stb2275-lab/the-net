"""Repair report RR-168, plus attempt log row."""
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
HEAD = 'At b7fd7ee: API 606 of 606 and website 136 of 140 in the full run. crm-reports read a retention figure while another file was adding CRM records and passes alone; team-roles, texas-businesses and weekly-promotion were the login and registration rate limits late in the run and pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-168', item='Feature self-explanation audit: N-05 Member Database, N-06 one shared line on the Members pages, N-09 CRM lead line, F-18 How points work', title='Member Database explained, Members line, CRM lead line, points rule', commits='b7fd7ee', base='5438a0b', size='12 files; no migration',
  auth=S09 + HR + ' Hourly build routine 21:50 UTC: next feature self-explanation audit items.',
  expected='Member Database has the purpose line Find members to support this month and feature them in your posts. Support is renamed View page and share and opens the member page; Message now opens Messages with that member business already chosen (it opened THE NET Feed before); Your three this month says pick three members, open their page and share it or mention them in a post, and that recorded shares count on the Share Scoreboard. Members and Map, Member Database, Networking, Introductions, Referrals and Business Exchange each show one shared line: Members finds anyone. Introductions asks for a warm connection. Referrals sends business. Networking shows your results and who to meet this week. Business Exchange is for quotes, jobs and trades. Every business CRM tab now leads with Your private customer list for the business, and the office Referral tracking tab says it is the office view. The Community hub shows How points work: points come only from real activity with a daily limit for each kind, and the points each level needs, read from the same rules as the Classroom, with a link to every rule.',
  root='The audit found the Member Database had no purpose line, its Message button opened the feed and its Support button did not say what support meant; five member pages sounded alike; the CRM subheading changed meaning by tab; and the points rule was only inside the Classroom.',
  files='apps/web/components/portal/Title.tsx (MembersLine); apps/web/app/portal/{database,members,networking,introductions,referrals,network,crm,community}/page.tsx; apps/web/test/members-pages-explain.test.mjs.',
  tests='apps/web/test/members-pages-explain.test.mjs: the shared line on all six Members pages; Member Database purpose and Your three line, no Support button, View page and share links /m/, Message opens Messages with that business chosen; the CRM deals tab leads with Your private customer list; the Community hub points line names level 2 at the points the levels API gives.',
  commands='scripts/repairs/webbase.sh 5438a0b b7fd7ee out/rr168-web.txt apps/web/test/members-pages-explain.test.mjs',
  baseline='--- web ---\n' + web('out/rr168-web.txt', [1]),
  escalation='Wording and two link targets only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. No data or route changes.', rollback='git revert b7fd7ee.',
  remaining='N-08 whiteboard tab inside rooms, N-09 tab grouping under More (kept the tabs as they are; the lead line is done), F-23 per-agent lines, E-09 invite fields, N-02 on the phone.'),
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
