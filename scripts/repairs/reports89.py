"""Repair report RR-151, plus attempt log row."""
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
HEAD = 'At a726f66: API 575 of 575, web 127 of 127 in the full runs (API restarted before the web run). The new API test fails at c8e5e25 (the networking module does not exist there) and the new web test fails at c8e5e25 (no Networking page). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-151', item='C21-0128 personalized weekly networking recommendation report; C21-0127 networking dashboard (pending introductions, active relationships, referrals, collaboration history)', title='Networking dashboard and weekly recommendations', commits='a726f66', base='c8e5e25', size='11 files, 476 insertions, 2 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 15:39 UTC: move straight on to the next unfinished website item.',
  expected='A Networking page in the member portal (/portal/networking, side menu Members > Networking) with two tabs. Networking dashboard (GET /v1/networking/overview?businessId): introductions waiting on the business (introduced to it, to accept or pass; asked to introduce, as the connector) and waiting on others; active relationships, one row per other business it has dealt with through an accepted introduction, a one-to-one (accepted or held), a referral either way (not withdrawn) or a shared active collaboration room, with the counts and the last contact; referrals given and received (in all, open, won); its collaboration rooms and one-to-ones held. This week (GET /v1/networking/weekly?businessId) for the current Central week, Monday to Sunday: up to 5 listed businesses open to matchmaking to meet, each with its reasons (same industry, says it is looking for what you offer, offers what you look for, same city, new member this month, verified), never the business itself, one it already deals with or one it already asked to be introduced to, rotating among equal fits from week to week; introductions to answer; referral follow-ups (received and open with no stage change for 7 days or a follow-up date by the end of the week; given and not accepted after 7 days); published events in the next 7 days the member has not registered for; and up to 3 relationships with no contact for 60 to 180 days. Both need an active membership and a role in the business. On Mondays from 8 AM Central the owner and managers of each listed business get one in-app notice (event networking.weekly, in-app on by default, migration 0125) linking to This week; the worker runs it hourly and it is sent once per person, business and week.',
  root='The member portal had the separate pieces (introductions, referrals, one-to-ones, rooms, a weekly business development count report on Home) but no single networking dashboard and no weekly recommendations.',
  files='apps/api/src/routes/v1/networking.ts (new); apps/api/src/lib/networking-weekly.ts (new); apps/api/src/routes/index.ts; apps/api/src/worker.ts; apps/api/src/jobs/boss.ts; packages/db/migrations/0125_networking_weekly.up.sql and .down.sql; apps/web/app/portal/networking/page.tsx (new); apps/web/components/portal/SideNav.tsx; apps/api/test/networking-weekly.test.ts; apps/web/test/networking-weekly.test.mjs.',
  tests='apps/api/test/networking-weekly.test.ts (5): an introduction waiting on the business shows for it and as waiting on others for the requester; relationships hold the referral partner (1 given, 1 received) and the one-to-one partner, not an unrelated business; referral counts exact; another member gets 403 on both routes; the week starts on a Monday; the same-industry same-city business and the business that seeks what it offers are suggested with those reasons and the introduction link, the referral partner, the meeting partner and itself are not, at most 5; introductions to answer 1, the two referral follow-ups with their wording, the event in 2 days until the member registers, the 90-day-quiet one-to-one partner to pick back up; the Monday notice runs once (second run sends nothing, and only on Monday from 8 AM Central). apps/web/test/networking-weekly.test.mjs: three new members in one city; a referral from Two; One opens Networking from the side menu, sees Two with 1 referral received and the received counts, then This week shows Three (Same city, introduction link) and not Two.',
  commands='scripts/repairs/baseline.sh c8e5e25 a726f66 apps/api/test/networking-weekly.test.ts; scripts/repairs/webbase.sh c8e5e25 a726f66 OUT apps/web/test/networking-weekly.test.mjs',
  baseline=ev('RR151-baseline.txt') + '\n\n' + web('out/rr151-web.txt', {1}),
  escalation='Development database change (migration 0125: one notification default row). In-app notices only; nothing published, deployed, charged or sent outside THE NET. ' + S09,
  risk='Low. Read-only routes under the member\'s row level security; one hourly worker job that sends only on Mondays.', rollback='git revert a726f66, then migrate down 0125.',
  remaining='No email or text of the weekly report (in-app notice only, per the member\'s notification settings). Suggestions use the member directory only.'),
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
