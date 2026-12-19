"""Repair reports RR-173 and RR-174, plus attempt log rows."""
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
HEAD = 'At 92204dc: API 610 of 611 (complimentary-membership did not find its member in the roster late in the run and passes alone) and website 139 of 145 (crm-marketing, sponsorship-join, spotlight-schedule, team-roles, texas-businesses and weekly-promotion were rate limits late in the run and pass alone after an API restart).'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-173', item='LP-0024 (Spotlight Network Website Layout Plan 5): member page cards, a podcast clip with show name and length, and event photos with event date', title='Podcast clip and event photo cards on the member page', commits='6ff7ffa', base='eb8f2ab', size='9 files; migration 0136',
  auth=S09 + HR + ' Coordinator 00:27 UTC Dec 19: move to the next unfinished register item.',
  expected='On My Profile, under Podcast clips and event photos, the owner or a manager adds a podcast clip card (episode title, show name, clip link, minutes and seconds) or an event photos card (event name, photo link, event date, not in the future), up to six of each, and removes any card. The member page shows Podcast clips with each episode, show name and length (m:ss) and a Listen button, and Event photos with each photo, event name and full date. Links only, https; nothing is uploaded. Anyone reads the cards where the business page is listed; only the business writes them (row rules in 0136).',
  root='Register line LP-0024 was not built: the member page had no podcast clip or event photo cards.',
  files='packages/db/migrations/0136_page_cards.up.sql and .down.sql; apps/api/src/routes/v1/businesses.ts (GET, POST /v1/businesses/:id/page-cards, DELETE /:id/page-cards/:cardId); apps/web/components/PageCards.tsx (new); apps/web/app/portal/profile/page.tsx; apps/web/app/m/[slug]/page.tsx; apps/web/lib/okmsg.ts (cardAdded); apps/api/test/page-cards.test.ts; apps/web/test/page-cards.test.mjs.',
  tests='apps/api/test/page-cards.test.ts: another business 403, http link 400, zero length and future event date refused, show name required for a podcast, both kinds saved with the right fields, guests read them, seventh card refused, only the business removes, and the row rule refuses a forged insert. apps/web/test/page-cards.test.mjs: add both cards on My Profile, the member page shows 3:05 and April 18, 2026 with the links, Remove takes them off.',
  commands='scripts/repairs/baseline.sh eb8f2ab 6ff7ffa apps/api/test/page-cards.test.ts; /tmp/webbase-full.sh eb8f2ab 6ff7ffa out/rr173-web.txt apps/web/test/page-cards.test.mjs',
  baseline=ev('RR173-baseline.txt') + '\n--- web ---\n' + web('out/rr173-web.txt', [1]),
  escalation='Dev only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New table, routes and cards; nothing existing changes.', rollback='git revert 6ff7ffa, then migrate down 0136.',
  remaining='C21-0306 onboarding, renewal, inactive-member and retention campaigns (check what already exists first).'),
 rep(id='RR-174', item='Defect found in the RR-173 full run at 00:30 UTC Dec 19 (same symptom as the verifier test note on ad-central-day): visitors did not see today\'s Central sponsored placements between 00:00 and 06:00 UTC', title='Sponsored placements read rule on the Central day', commits='92204dc', base='6ff7ffa', size='5 files; migration 0137',
  auth=S09 + HR + ' Repair of a defect found while testing.',
  expected='The row rule that lets visitors read approved placements compares the run window with the Central day, as the API has since RR-128, so a placement running today in Central time shows at every hour. sponsor-slots, sponsor-analytics and sponsor-monthly-report build their test dates in Central time.',
  root='0017 policy ad_r used current_date, the UTC day. The API filter used the Central day, so after midnight UTC the row rule hid today\'s Central placements before the API could list them. ad-central-day computed its dates correctly and failed because of this rule; the other three tests also built UTC dates.',
  files='packages/db/migrations/0137_ad_read_central_day.up.sql and .down.sql; apps/api/test/ad-read-central-day.test.ts (new); apps/api/test/sponsor-slots.test.ts, sponsor-analytics.test.ts, sponsor-monthly-report.test.ts (Central dates).',
  tests='apps/api/test/ad-read-central-day.test.ts: the ad_r rule names America/Chicago and not CURRENT_DATE; a guest reads a placement running only on the Central day. ad-central-day.test.ts passes after midnight UTC.',
  commands='scripts/repairs/baseline.sh 6ff7ffa 92204dc apps/api/test/ad-read-central-day.test.ts (run at 01:2x UTC, inside the hours the defect shows)',
  baseline=ev('RR174-baseline.txt'),
  escalation='Dev only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. One read rule replaced; the down migration restores the old rule.', rollback='git revert 92204dc, then migrate down 0137.',
  remaining='The phone test 87 the verifier named has the same UTC date pattern; the mobile thread owns it.'),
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
