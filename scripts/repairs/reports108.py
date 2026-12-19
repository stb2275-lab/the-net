"""Repair report RR-172, plus attempt log row."""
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
HEAD = 'At 4f999be: API 608 of 608 and website 137 of 144 in the full run. sponsor-analytics and sponsored-slots set ad windows with UTC dates and failed after midnight UTC (fixed in 80beb93, both pass); sponsorship-join, spotlight-schedule, team-roles, texas-businesses and weekly-promotion were rate limits late in the run and pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-172', item='LP-0052 (Spotlight Network Website Layout Plan 8): portal Sponsors panel per sponsor with tier, what they buy, how to get on their vendor list, contact (name, title, direct line) and Open programs', title='Sponsor vendor panels on the portal Sponsors page', commits='4f999be, 80beb93', base='0759104', size='10 files; migration 0135',
  auth=S09 + HR + ' Hourly build routine 23:51 UTC: next unfinished register line after the feature audit.',
  expected='The portal Sponsors page shows Current sponsors and how to sell to them: one panel per current sponsor with its tier, What they buy, How to get on their vendor list, Contact (name, title and a direct line that dials), an Open programs button to the sponsor link, and View profile. Owners and managers of a current sponsor see Your vendor details and fill it in; a blank box removes that item; the programs link must be https. Members read the details only while the business is a current sponsor (row rule in 0135 and the API); the list needs a signed-in active member. 80beb93 makes the sponsored-slots and sponsor-analytics tests use Central dates for ad windows, since they failed between 00:00 and 06:00 UTC.',
  root='Register line LP-0052 was not built: the portal Sponsors page listed sponsor names and tiers only, with no vendor list or contact details.',
  files='packages/db/migrations/0135_sponsor_vendor_info.up.sql and .down.sql; apps/api/src/routes/v1/spotlight.ts (GET /v1/spotlight/sponsors/vendor-list, GET and PUT /v1/spotlight/sponsors/vendor-info/:businessId); apps/web/components/portal/SponsorVendors.tsx (new); apps/web/app/portal/sponsors/page.tsx; apps/web/lib/okmsg.ts (vendorSaved); apps/api/test/sponsor-vendor-info.test.ts; apps/web/test/sponsor-vendors.test.mjs; apps/web/test/sponsored-slots.test.mjs and sponsor-analytics.test.mjs (Central dates).',
  tests='apps/api/test/sponsor-vendor-info.test.ts: another business cannot write it (403), http programs link refused (400), not listed and not readable by row before the business is a sponsor, listed with all fields once it is, guests get 401, a left-out field clears, hidden again after the sponsorship ends. apps/web/test/sponsor-vendors.test.mjs: no form before sponsorship, the sponsor fills the form and sees Vendor details saved, a member sees the panel with tier, both lines, contact with tel link, Open programs and View profile links.',
  commands='scripts/repairs/baseline.sh 0759104 80beb93 apps/api/test/sponsor-vendor-info.test.ts; /tmp/webbase-full.sh 0759104 80beb93 out/rr172-web.txt apps/web/test/sponsor-vendors.test.mjs',
  baseline=ev('RR172-baseline.txt') + '\n--- web ---\n' + web('out/rr172-web.txt', [1]),
  escalation='Dev only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New table and routes; nothing existing changes except the Sponsors page layout.', rollback='git revert 80beb93 4f999be, then migrate down 0135.',
  remaining='LP-0024 member page podcast clip and event photo cards; C21-0306 onboarding, renewal, inactive-member and retention campaigns (check what already exists first).'),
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
