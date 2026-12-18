"""Repair report RR-163, plus attempt log row."""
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
HEAD = 'At fee622c: API 600 of 600 and website 133 of 135 in the full run; the two failures (texas-businesses, weekly-promotion) were the registration and login rate limits late in the run and both pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-163', item='LP-0042 My Profile: name, business, industry, city, story; four social handle fields so members tag the right account; Save and View my public page; saving updates public page at once', title='Social handles on My Profile', commits='fee622c', base='4e5bcef', size='10 files, 165 insertions, 3 deletions; migration 0132',
  auth=S09 + HR + ' Hourly build routine, 18 December 2026 19:51 UTC: build the next unfinished non-MBP register line.',
  expected='My Profile has a Social handles panel with four fields, Instagram handle, Facebook handle, LinkedIn handle and TikTok handle, and a Save handles button. Saving updates the public page at once. A leading @ and a pasted profile address are trimmed to the handle; characters outside each platform\'s set are refused with 400; a box left empty removes that handle. Only the business owner or a manager can save (others 403, signed out 401). The public member page shows Tag us with each set handle linking to that profile. In the Share Kit, items about another business show Tag <business> with its handles, and Copy caption adds that tag line. API: PUT /v1/businesses/:id/social-handles; the public business object and Share Kit items carry socialHandles with only the handles set.',
  root='The profile stored only full social page links (RR-117), so a member sharing about another member had no handle to tag and could tag the wrong account.',
  files='packages/db/migrations/0132_social_handles (four columns with format checks); apps/api/src/routes/v1/businesses.ts (HANDLE_RULES, socialHandles, PUT /:id/social-handles, publicBusiness); apps/api/src/routes/v1/share-kit.ts (business.socialHandles); apps/web/lib/handles.ts; apps/web/app/portal/profile/page.tsx (panel); apps/web/app/m/[slug]/page.tsx (Tag us line); apps/web/app/portal/share/page.tsx (tag line and caption); tests below.',
  tests='apps/api/test/social-handles.test.ts (2): saves and trims all four handles, shows them on the public business, a later save with one handle clears the others; refuses a space and markup, another business (403) and signed out (401), and leaves the stored handle unchanged. apps/web/test/social-handles.test.mjs: an owner saves three handles on My Profile in the browser; the public member page shows Tag us with the right links; another member\'s Share Kit shows the tags and Copy caption puts them on the clipboard; emptying the TikTok box removes it from the member page.',
  commands='scripts/repairs/baseline.sh 4e5bcef fee622c apps/api/test/social-handles.test.ts; scripts/repairs/webbase.sh 4e5bcef fee622c out/rr163-web.txt apps/web/test/social-handles.test.mjs',
  baseline=ev('RR163-baseline.txt') + '\n--- web ---\n' + web('out/rr163-web.txt', [1]),
  escalation='Code and a development database migration only. Handles are public account names the member chooses to show; no passwords or account access are asked for. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New optional columns and one new endpoint; existing social links are unchanged.', rollback='git revert fee622c and run the 0132 down migration.',
  remaining='Save and View my public page and the other LP-0042 profile fields already existed; the phone app and member app are matching the handles.'),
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
