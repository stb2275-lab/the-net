"""Repair reports RR-176 and RR-177, plus attempt log rows."""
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
HEAD = 'At c4e9c49: API 626 of 626 in the full run (621 of 621 at e05aad3). Website 137 of 147 at e05aad3; daily-dashboard, sponsor-profile, sponsor-renewal-notices, sponsor-vendors, sponsorship-join, spotlight-schedule, team-roles, texas-businesses and weekly-promotion were rate limits late in the run and pass alone after an API restart; events-calendar failed alone too, which RR-177 fixes, and passes at 7021e15.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-176', item='C21-0115, C21-0116, C21-0118, C21-0119, C21-0120, C21-0122 (Community Platform Specification): recommend relevant business relationships based on potential customers, potential suppliers, subcontracting opportunities, joint marketing opportunities, professional services and business-to-business purchasing', title='Find business relationships by kind on the Networking page', commits='e05aad3', base='787faa3', size='4 files; no migration',
  auth=S09 + HR + ' Coordinator keep-alive 00:27 UTC Dec 19: move to the next unfinished register line, no approval stops.',
  expected='Networking has a third tab, Find business relationships, with six kinds. Potential customers: member businesses that say they are looking for what this business offers. Suppliers: member businesses that offer what this business says it is looking for. Subcontracting: businesses that say they give or take subcontract work, or that are in the same industry and list their qualifications. Joint marketing: businesses in a different industry that sell to the same customers. Professional services: businesses in the professional services industry or that offer consulting, accounting, legal or insurance. Business purchasing: businesses with products or services listed that say they sell to businesses. Each kind shows its rule, how many businesses fit, the best 20 with the reasons from their own words, and Ask for an introduction and View. Businesses the member already deals with, its own businesses and businesses that turned matchmaking off are left out. When the profile has nothing to match on, the page says which My Profile field to fill in. Only the business owner, managers, sales reps and assistants can open it. Nothing is scored by AI.',
  root='These register lines were not built: the like-this matchmaker searches from one item and This week suggests five businesses, but nothing let a member ask for each kind of business relationship from its own profile.',
  files='apps/api/src/routes/v1/networking.ts (REL_TYPES, relWords, GET /v1/networking/relationships); apps/web/app/portal/networking/page.tsx (tab find, FindRelationships, step line); apps/api/test/networking-relationships.test.ts; apps/web/test/networking-relationships.test.mjs.',
  tests='apps/api/test/networking-relationships.test.ts: six kinds with rules; a buyer shows under Potential customers with Says it is looking for and Same city, never a business already referred, one that turned matchmaking off, or itself; a wholesaler under Suppliers; a subcontractor under Subcontracting; a remodeler with the same customers under Joint marketing and a same-industry competitor left out; a professional services business and a business seller under their kinds; a blank profile is told what to fill in; another member gets 403 and an unknown kind 400. apps/web/test/networking-relationships.test.mjs: the member opens the tab, sees six kinds, the buyer with its reason and introduction link, switches to Suppliers and sees the seller and not the buyer, and Joint marketing asks for customers in My Profile.',
  commands='scripts/repairs/baseline.sh 787faa3 e05aad3 apps/api/test/networking-relationships.test.ts; /tmp/webbase-full.sh 787faa3 e05aad3 out/rr176-web.txt apps/web/test/networking-relationships.test.mjs',
  baseline=ev('RR176-baseline.txt') + '\n--- web ---\n' + web('out/rr176-web.txt', [1]),
  escalation='Dev only. Read only over member profiles and listings; nothing published, deployed, charged, emailed or texted. ' + S09,
  risk='Low. One new read route and one new tab; the existing tabs are unchanged.', rollback='git revert e05aad3.',
  remaining='The rules read profile text, so results depend on members filling in what they offer, seek and who their customers are.'),
 rep(id='RR-177', item='Defects found in the RR-176 full website run (no register line)', title='Events list keeps live events ahead of canceled ones; unreadable requests answer 4xx', commits='7021e15, c4e9c49', base='e05aad3', size='4 files; no migration',
  auth=S09 + HR,
  expected='When more events fall in a calendar or list window than the limit (500 at most), published events are kept first and canceled events fill what is left, and the rows still come back in start order; with room for all, canceled events still show. A request with content-type application/json and no body, a body that is not JSON, or an unsupported content type answers 400 or 415 with error bad_request, not 500 Something went wrong on our side.',
  root='events-calendar.test.mjs failed in the RR-176 full run: December had 436 canceled test events in the dev database, and GET /v1/events kept the first 500 rows by start time canceled or not, so published events later in the month never reached the calendar. Separately, the test publish call sent content-type JSON with no body; the API error handler did not know Fastify client errors and answered 500.',
  files='apps/api/src/routes/v1/events.ts (list query orders canceled last inside the limit, then by start); apps/api/src/app.ts (Fastify FST_ 4xx errors keep their status); apps/api/test/events-list-canceled.test.ts; apps/api/test/api-client-errors.test.ts.',
  tests='apps/api/test/events-list-canceled.test.ts: three canceled and two published events in a window; limit 2 returns the two published, limit 3 adds the first canceled, limit 10 returns all five in start order. apps/api/test/api-client-errors.test.ts: empty JSON body 400 bad_request, broken JSON 400, unknown content type 415. apps/web/test/events-calendar.test.mjs failed in the RR-176 full run and alone before 7021e15 and passes after it.',
  commands='scripts/repairs/baseline.sh e05aad3 c4e9c49 apps/api/test/events-list-canceled.test.ts apps/api/test/api-client-errors.test.ts',
  baseline=ev('RR177-baseline.txt'),
  escalation='Dev only. ' + S09,
  risk='Low. Same rows when the window is under the limit; only error status codes change for requests that could not be read.', rollback='git revert c4e9c49 7021e15.',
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
