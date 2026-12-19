"""Repair report RR-175, plus attempt log row."""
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
HEAD = 'At db5c8ec: API 612 of 613 in the full run; member-campaigns checked the 50-row list for a member that other test files had pushed down, fixed in fa6da9f to read the whole audience, and passes. Website 140 of 146 at fa6da9f; crm-marketing, sponsorship-join, spotlight-schedule, team-roles, texas-businesses and weekly-promotion were rate limits late in the run and pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-175', item='C21-0306 (Community Platform Specification, Prompt 14): create onboarding, renewal, inactive-member and member-retention campaigns', title='Ready member campaigns for the network office', commits='db5c8ec, fa6da9f', base='0404ef9', size='9 files; migration 0138',
  auth=S09 + HR + ' Hourly build routine 00:51 UTC Dec 19: next unfinished register line.',
  expected='Admin, Member campaigns shows four ready campaigns. Onboarding: members who joined in the last 30 days (first paid day, or approval day when not yet paid). Renewal: dues paid through a date in the next 30 days, complimentary members left out. Inactive members: active members where no one at the business signed in for 60 days. Retention: dues late or in the grace days. Each shows how many businesses are in it now with the first 50 listed and the reason, how many were sent it in the last 30 days, an editable notice title, message and link inside THE NET, and Send. Send puts the notice in front of each business owner and manager inside THE NET (event membership.campaign); no email or text is sent. One Send reaches up to 200 businesses, newest members first, and says how many are still to send. A business gets the same campaign at most once in 30 days. Reading needs members.read with a verified sign-in; editing and sending need members.message.',
  root='Register line C21-0306 was not built: the platform had dues reminders, the Getting started checklist and the retention agent, but no ready campaigns the office could run for onboarding, renewal, inactive members or retention.',
  files='packages/db/migrations/0138_member_campaigns.up.sql and .down.sql (member_campaigns, member_campaign_sends, app.member_campaign_audience, notification default membership.campaign); apps/api/src/routes/v1/member-campaigns.ts (GET /v1/admin/member-campaigns, PUT /:key, POST /:key/send); apps/api/src/routes/index.ts; apps/web/components/portal/MemberCampaigns.tsx (new); apps/web/app/portal/admin/page.tsx (tab campaigns); apps/web/lib/okmsg.ts; apps/api/test/member-campaigns.test.ts; apps/web/test/member-campaigns.test.mjs.',
  tests='apps/api/test/member-campaigns.test.ts: members get 403; each audience holds the right business and not a settled one; the retention reason reads Dues are late; the audience function refuses a member; the list shows at most 50; the message edits and an outside link is refused; a member cannot send; Send gives the renewal member exactly one notice with the edited title and link and none to the settled member; the sent business leaves the audience. apps/web/test/member-campaigns.test.mjs: four panels, a newly approved member listed in Onboarding, message saved, Send shows Sent to N businesses, the member has the notice, and the member leaves the list.',
  commands='scripts/repairs/baseline.sh 0404ef9 fa6da9f apps/api/test/member-campaigns.test.ts; /tmp/webbase-full.sh 0404ef9 fa6da9f out/rr175-web.txt apps/web/test/member-campaigns.test.mjs',
  baseline=ev('RR175-baseline.txt') + '\n--- web ---\n' + web('out/rr175-web.txt', [1]),
  escalation='Dev only. In-platform notices only; nothing published, deployed, charged, emailed or texted. ' + S09,
  risk='Low. New tables, function, routes and admin tab; nothing existing changes.', rollback='git revert fa6da9f db5c8ec, then migrate down 0138.',
  remaining='Next register lines to be picked from the verifier register.'),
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
