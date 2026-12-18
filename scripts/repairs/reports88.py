"""Repair reports RR-147 to RR-150, plus attempt log rows."""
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
HEAD = 'At 4db9eca: API 570 of 570, web 126 of 126 in the full run (API restarted before it). RR-150 (66eb089, API only) adds one check to event-partners.test.ts, which passes 8 of 8. In the first full run at ea59cda, two web checks failed and led to 0a2c453 (Search link made the top bar wrap at 1440px) and RR-148 (deal totals past 500 deals); that run then stopped at the 1,700 second limit with no further output, and the remaining files passed when run alone. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-147', item='S25-0204 public search by business name, industry, location, hashtag, product and service', title='Public search', commits='ea59cda, 0a2c453', base='77d0d5a', size='6 files, 176 insertions, 9 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 14:37 UTC: move straight on to the next unfinished item.',
  expected='A public Search page (/search), linked from the site footer and sitemap (0a2c453 took it back out of the top bar, which must fit on one line at 1440px), with one box for what you need, a City or area box and an industry list. A word or phrase searches member businesses (name, services, story, by the existing directory search), published products and services, and public posts. A search that starts with # searches public posts by that hashtag, and the hashtags found are links. A city or area, or an industry, narrows member businesses (city or service area, industry and its sub-industries); with either set the page covers businesses only, as the product and post searches have no location. Only listed active members, published items and posts published for everyone are shown, through the existing public API routes (GET /v1/businesses, /v1/listings, /v1/social/feed). The member directory (/members) gets a City or area box that is kept with the industry chips. The public feed (/feed) shows each post\'s hashtags as links and takes ?tag= to list the posts with that hashtag.',
  root='The API already searched by name, industry, city, hashtag and product, but the public website had no single search, no location box in the directory and no way to open posts by hashtag.',
  files='apps/web/app/search/page.tsx (new); apps/web/app/members/page.tsx; apps/web/app/feed/page.tsx; apps/web/components/Footer.tsx; apps/web/app/sitemap.ts; apps/web/test/public-search.test.mjs. No API or database change.',
  tests='apps/web/test/public-search.test.mjs: a new listed member business with a unique name and city, a published service and a public post with a unique hashtag. A visitor opens Search from the site footer and finds the business by name (one result); by its city (business with its city, no products section); the service by a word of its name (with Service, category and business); the post by #hashtag (Posts tagged, one post, no products section); on the public feed the post\'s hashtag link opens ?tag= with one post; the member directory finds the business by city and keeps the city in the box.',
  commands='scripts/repairs/webbase.sh 77d0d5a 0a2c453 OUT apps/web/test/public-search.test.mjs',
  baseline=web('out/rr147-web.txt', {1}),
  escalation='Website pages only. No database, API, outside service or data change. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New public page and small additions to two public pages; they read only what the public API already returns.', rollback='git revert 0a2c453 ea59cda.',
  remaining='Product and post searches have no location filter (the API keeps no location on them); a location or industry search covers member businesses.'),
 rep(id='RR-148', item='CRM deals tab totals counted only the 500 most recent deals (found by crm-deals.test.mjs in the RR-147 full run)', title='Deal totals over every open deal', commits='ac937f6', base='0a2c453', size='4 files, 48 insertions, 10 deletions',
  auth=S09 + HR,
  expected='GET /v1/crm/:businessId/opportunities returns openSummary {deals, valueCents, weightedCents}, counted in the database over every open deal that matches the pipeline (the weighted figure drops each deal\'s fraction of a cent, as before), and listLimit 500. A status filter of won or lost gives zero open deals. The CRM deals tab asks for the chosen pipeline only and shows Open deals, Open deal value and Weighted from openSummary.',
  root='The deals tab asked for every deal of the business (the route lists the 500 most recently updated, across all pipelines) and added up the open ones of the chosen pipeline itself, so with more than 500 deals the totals left deals out. The development administrator business has passed 500 deals from test runs, which is how the web test caught it.',
  files='apps/api/src/routes/v1/crm.ts; apps/api/test/crm-deal-totals.test.ts; apps/web/app/portal/crm/deals.tsx; apps/web/test/crm-deals.test.mjs (compares the page with openSummary, and with the per-deal sum when the list is complete).',
  tests='apps/api/test/crm-deal-totals.test.ts: 521 open deals of 333 cents at a stage whose chance leaves a fraction of a cent; the list holds 500, openSummary gives 521 deals, 521 x 333 cents and 521 x the per-deal whole cents; won filter gives 0 open; a person outside the business gets 403. apps/web/test/crm-deals.test.mjs: the page\'s weighted figure equals the API openSummary for the pipeline.',
  commands='scripts/repairs/baseline.sh 0a2c453 ac937f6 apps/api/test/crm-deal-totals.test.ts',
  baseline=ev('RR148-baseline.txt'),
  escalation='Code only; no database change. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. One extra totals query on the deals list; the page shows the same figures for businesses under 500 deals.', rollback='git revert ac937f6.',
  remaining='The board itself still lists the 500 most recently updated deals of the pipeline.'),
 rep(id='RR-149', item='Verifier notes on RR-141 and RR-143: room task and post pin columns guarded at the database', title='Room task and post pin guards', commits='4db9eca', base='ac937f6', size='3 files, 91 insertions, 0 deletions',
  auth=S09 + HR + ' Verifier notes with the RR-141 and RR-143 verdicts, 18 December 2026 15:11 UTC: crtk_u lets an assignee reassign a task or rewrite created_by at the database level; posts_update lets an author set pinned_at and pinned_by on their own post.',
  expected='Migration 0124 adds two before-update triggers that apply to the runtime role (thenet_app). Room tasks: room, title, adder and creation time cannot change; only the adder or the room host may change who it is assigned to or its due date; done_by can only be set to the signed-in user. Posts: pinned_at, pinned_by and pin_until change only for someone with content.moderate, and pinned_by is the signed-in user. Other post edits by the author are unchanged.',
  root='The row rules checked who may update a task or a post, not which columns. Triggers are used because app.grant_runtime() grants table privileges again on every migration.',
  files='packages/db/migrations/0124_task_and_pin_guards.up.sql and .down.sql; apps/api/test/task-pin-guards.test.ts.',
  tests='apps/api/test/task-pin-guards.test.ts (2), SQL under the runtime role: the assignee cannot reassign, change the due date, take over the adder, change the title or mark done in another person\'s name, and the row is unchanged; the host reassigns and the new assignee marks it done through the routes. The author cannot pin their own post; an administrator cannot pin in another person\'s name; the office pins and unpins through the route, recorded as itself; the author can still edit the post. room-tasks.test.ts and pinned-announcements.test.ts still pass.',
  commands='scripts/repairs/baseline.sh ac937f6 4db9eca apps/api/test/task-pin-guards.test.ts',
  baseline=ev('RR149-baseline.txt'),
  escalation='Development database change (migration 0124: two triggers). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. The routes already update these columns in the allowed shape; system jobs (owner role) are not affected.', rollback='git revert 4db9eca, then migrate down 0124.',
  remaining='None.'),
 rep(id='RR-150', item='Mobile thread note: partner answer notice linked an Events tab that does not exist', title='Partner answer notice link', commits='66eb089', base='4db9eca', size='2 files, 5 insertions, 1 deletion',
  auth=S09 + HR + ' Mobile thread note, 18 December 2026 15:29 UTC: the host\'s notice when a partner approves or declines links to /portal/events?tab=partners, which has no tab; the partner panel is on /portal/events?id=<eventId>.',
  expected='When a partner business approves or declines placing an event on its website, the host\'s notice links /portal/events?id=<event id>, the event\'s manage view with the partner panel. The partner\'s notice for a removal still links /portal/events?tab=partner.',
  root='The notice link named a tab (partners) that the Events page does not have, so it opened Events with no tab content.',
  files='apps/api/src/routes/v1/event-partners.ts; apps/api/test/event-partners.test.ts.',
  tests='apps/api/test/event-partners.test.ts: after both partners approve, every host notice titled A partner approved links /portal/events?id=<event>. The other 7 tests in the file still pass.',
  commands='scripts/repairs/baseline.sh 4db9eca 66eb089 apps/api/test/event-partners.test.ts',
  baseline=ev('RR150-baseline.txt'),
  escalation='Code only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. One link text.', rollback='git revert 66eb089.',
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
