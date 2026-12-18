"""Repair reports RR-136 and RR-137, plus attempt log rows."""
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
HEAD = 'At 77bc2aa: API 546 of 546, web 118 of 118 in the full runs (API restarted before the web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-136', item='C21-0157 social profile directory (matching member app R-136)', title='Social profiles view of the member directory', commits='b559941', base='d3ac35d', size='6 files, 233 insertions, 1 deletion',
  auth=S09 + HR,
  expected='Migration 0114 adds the definer app.member_social_profiles(): one row per member business in good standing (membership active, past due or grace, business active) that lists social links, with the owner\'s name, city, region, industry, social links and website, for the same audience as the member list (app.member_people). GET /v1/classroom/members/social?q=&industry=&platform= keeps each link only when it is on its platform\'s own host and returns them in platform order: Facebook, Instagram, LinkedIn, TikTok, YouTube, X, Threads, Pinterest, Snapchat, WhatsApp, Google Business Profile, then the business website. A business with no link on a known platform host is left out. Search covers business, person, city, region and industry; the industry filter is exact; platform counts follow search and industry, and the platform filter narrows the rows. Members and map gets a Social profiles tab with the note "Social accounts that member businesses chose to list in Social connections.", the search and industry filters, platform chips with counts ("Instagram (2)"), and one card per business whose links open in a new tab with noopener noreferrer.',
  root='Members could see each other\'s social links only one business page at a time; there was no directory of social profiles.',
  files='packages/db/migrations/0114_social_profile_directory.up.sql and .down.sql; apps/api/src/routes/v1/classroom.ts; apps/api/test/social-profile-directory.test.ts; apps/web/app/portal/members/page.tsx; apps/web/test/social-profile-directory.test.mjs.',
  tests='apps/api/test/social-profile-directory.test.ts (3): two businesses in good standing are listed, a suspended business and a business whose only link is on another host are not; links on look-alike hosts (evil.example.net/instagram.com, facebook.com.evil.example) are dropped; the order is Facebook, Instagram, YouTube, Website and Instagram, WhatsApp, Google Business Profile, with the owner, city, region and industry; platform counts, the platform filter (WhatsApp, Instagram, LinkedIn with none), the industry filter changing the counts, an unknown platform refused with 400; a pending applicant and a suspended member get 403. apps/web/test/social-profile-directory.test.mjs: two new businesses with free memberships list TikTok, Instagram and an off-host link, and Instagram and LinkedIn; the preview member opens Social profiles from Members and map, searches, sees both cards with the owner names and links in order (no off-host link), the Instagram link opens in a new tab with noopener noreferrer, the chips read All platforms (2), Instagram (2), LinkedIn (1), TikTok (1), TikTok filters to one card, and ending one free membership removes that card.',
  commands='scripts/repairs/baseline.sh d3ac35d b559941 apps/api/test/social-profile-directory.test.ts; scripts/repairs/webbase.sh d3ac35d b559941 OUT apps/web/test/social-profile-directory.test.mjs',
  baseline=ev('RR136-baseline.txt') + '\n\n' + web('out/rr136-web.txt', {1}),
  escalation='Development database change (migration 0114, one read-only function). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Read-only; shows only links businesses already chose to list on their profile, to the same people who can see the member list.', rollback='git revert b559941, then migrate down 0114.',
  remaining='None known against the app R-136 description.'),
 rep(id='RR-137', item='Verifier observation on RR-126: dues grace dates on CRM member records', title='Grace dates only inside the member\'s own business', commits='77bc2aa', base='b559941', size='3 files, 27 insertions, 4 deletions',
  auth=S09 + HR + ' Verifier note 18 December 2026 10:36 UTC on RR-126: app.member_dues_grace is a definer, so a business holding a member as a CRM contact saw that member\'s past-due dates.',
  expected='Migration 0115 replaces app.member_dues_grace(u) so it returns rows only to the member themself, to people active in the same member business, and to the office (members.read). Another business that has the member as a linked CRM contact still sees "in good standing" on the member record, with no dues dates. The member\'s own Home notice, Settings and the office roster are unchanged.',
  root='The function checked only that someone was signed in.',
  files='packages/db/migrations/0115_dues_grace_record_privacy.up.sql and .down.sql; apps/api/test/dues-grace.test.ts.',
  tests='apps/api/test/dues-grace.test.ts (6): the member record case now checks that another business sees in_good_standing with no grace dates, and that a manager in the member\'s own business sees the dates on a linked contact. The other five cases are unchanged and pass.',
  commands='scripts/repairs/baseline.sh b559941 77bc2aa apps/api/test/dues-grace.test.ts',
  baseline=ev('RR137-baseline.txt'),
  escalation='Development database change (migration 0115, one function replaced). ' + S09,
  risk='Low. Narrows what is shown; nothing else reads the function.', rollback='git revert 77bc2aa, then migrate down 0115.',
  remaining='The member app shows grace status on its member record (R-128); told the app thread so it can check whether its record shows dates to other businesses.'),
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
