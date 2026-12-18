"""Repair report RR-169, plus attempt log row."""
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
HEAD = 'At d76eaeb: API 607 of 607 and website 136 of 141 in the full run. crm-marketing and spotlight-schedule hit the rate limit and team-roles, texas-businesses and weekly-promotion were the usual late login limits; all five pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-169', item='Feature self-explanation audit: E-09 invite fields, F-23 what to ask each agent, N-08 whiteboards inside rooms; verifier note on RR-165 partner link', title='Invite fields follow the audience, member chips, agent ask lines, room whiteboards, partner link guard', commits='d76eaeb', base='15d881c', size='7 files; migration 0134',
  auth=S09 + HR + ' Coordinator 22:23 UTC: move straight to the next unfinished feature audit items. Verifier note on RR-165: partner_link_id was not covered by the consent guard.',
  expected='On the event invite panel the City box shows only when the audience is members in a city, the Industry list only when the audience is an industry, and for chosen members a Find a member box with an Add button builds a list of chips (Type a name or business and press Add.) that are sent as the invite list. Each agent card on the Agents page has one line on what to ask it. Each collaboration room lists the whiteboards made for that room with a link, and the Whiteboard page says room boards are also inside each room. Under the runtime role the partner link of a registration cannot change once set (the error says the partner link of a registration cannot change); check-in still works.',
  root='The audit found the invite form showed every field for every audience and asked for raw member ids, agent cards did not say what to ask, and room whiteboards were reachable only from the Whiteboard page. The verifier found the 0133 consent guard did not cover partner_link_id, so a host could move a registration to another partner link.',
  files='apps/web/components/portal/InviteAudience.tsx (new); apps/web/app/portal/{events,agents,rooms,whiteboard}/page.tsx; packages/db/migrations/0134_registration_partner_guard.up.sql and .down.sql; apps/api/test/registration-partner-guard.test.ts; apps/web/test/invite-chips.test.mjs.',
  tests='apps/api/test/registration-partner-guard.test.ts: the host cannot set or change the partner link; check-in still works. apps/web/test/invite-chips.test.mjs: fields per audience, chips added and sent (Invites sent: 1. Already invited or opted out: 0.), agent ask lines, room board listed in the room.',
  commands='scripts/repairs/baseline.sh 15d881c d76eaeb apps/api/test/registration-partner-guard.test.ts; scripts/repairs/webbase.sh 15d881c d76eaeb out/rr169-web.txt apps/web/test/invite-chips.test.mjs',
  baseline=ev('RR169-baseline.txt') + '\n--- web ---\n' + web('out/rr169-web.txt', [1]),
  escalation='Dev only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. One trigger function replaced; the down migration restores the 0133 version.', rollback='git revert d76eaeb, then migrate down 0134.',
  remaining='F-26 status meanings, N-09 tab grouping (lead line done), phone items N-02, E-10, E-20 for the mobile build.'),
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
