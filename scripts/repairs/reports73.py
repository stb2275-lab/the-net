"""Repair report RR-124, plus attempt log row."""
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
HEAD = 'At 8e617d3: API 512 of 512 and web 106 of 106 in the full runs (API restarted before the web run). Type checks (npx tsc --noEmit -p . in apps/api and apps/web) clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-124', item='S25-0789 public Products and Services page; S25-0340 sponsored placements on Spotlight pages; S25-0342 on industry community pages; S25-0343 on product pages', title='Products and Services page and sponsored placements on public pages', commits='8e617d3', base='ba0e547', size='19 files, about 260 insertions',
  auth=S09 + HR,
  expected='Migration 0105 adds the slots spotlight, communities and products to ad_placements_slot_check and sponsor_agreements_slot_check (down restores the old lists). The API slot lists (governance AD_SLOTS, sponsor agreement slots) and the website slot choices take the three new slots. New public page /products lists published products and services from members in good standing (the existing /v1/listings rules), with search and an All, Products or Services choice; each item links to Ask about this and Find me someone like this. New components/SponsoredSlot.tsx shows the approved, in-date placements for one slot, labeled Sponsored, with rel sponsored; it shows nothing when none is running. It sits on home, feed, events, members (directory_footer), spotlight, communities and products. Before this, approved placements were never shown anywhere on the public website. New app/api/ad/[id] follows the placement through the existing click route, so one click per visitor per day is counted, and sends an unknown or stopped placement to /sponsors. /products is in the footer and sitemap.',
  root='There was no public products page, the placement slots had no Spotlight, community or product page, and approved placements were not displayed on public pages.',
  files='packages/db/migrations/0105_sponsor_slots_products.up.sql and .down.sql; apps/api/src/routes/v1/governance.ts; apps/api/src/routes/v1/sponsor-agreements.ts; apps/api/test/sponsor-slots.test.ts; apps/web/app/products/page.tsx; apps/web/components/SponsoredSlot.tsx; apps/web/app/api/ad/[id]/route.ts; apps/web/app/page.tsx, feed, events, members, spotlight, communities pages; apps/web/app/portal/governance/page.tsx; apps/web/components/portal/SponsorAgreements.tsx; apps/web/components/Footer.tsx; apps/web/app/sitemap.ts; apps/web/test/sponsored-slots.test.mjs.',
  tests='apps/api/test/sponsor-slots.test.ts: placements for spotlight, communities and products are accepted and an unknown slot gets 400; an approved products placement is listed publicly for products only (not before approval, not under spotlight) and its click redirects to the sponsor link and records one click; the database refuses an unknown slot and the agreement slot check names the three new slots. apps/web/test/sponsored-slots.test.mjs: approved placements for products, spotlight and communities each show on their own page, labeled Sponsored, linking to /api/ad/<id> with rel sponsored, and not on the other pages; following the link answers 302 to the sponsor link and adds one click; an unknown id goes to /sponsors; the products page shows All, Products and Services, each choice lists only its kinds, All lists every published item, and the footer links Products and Services. Placements are ended at the end.',
  commands='scripts/repairs/baseline.sh ba0e547 8e617d3 apps/api/test/sponsor-slots.test.ts; scripts/repairs/webbase.sh ba0e547 8e617d3 OUT apps/web/test/sponsored-slots.test.mjs',
  baseline=ev('RR124-baseline.txt') + '\n\n' + web('out/rr124-web.txt', {1}),
  escalation='Development database change (migration 0105, adds allowed values only). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Adds allowed slot values and a read-only display of placements that ads.manage already approved. Impressions are not measured, same as before.', rollback='git revert 8e617d3, then migrate down 0105 (fails only if a placement already uses a new slot).',
  remaining='None for these lines. Image on a placement (image_media_id) is not shown because dev has no file storage.'),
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
