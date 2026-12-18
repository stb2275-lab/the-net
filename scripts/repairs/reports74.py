"""Repair report RR-125, plus attempt log row."""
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
HEAD = 'At 0ce0d21: web 109 of 109 in the full run (API restarted before it). API unchanged since 8e617d3 (512 of 512). Type check (npx tsc --noEmit -p . in apps/web) clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-125', item='S25-0206 page titles, descriptions, Open Graph metadata and social sharing previews; S25-0205 permanent shareable URL for each public post', title='Sharing previews on every public page', commits='0ce0d21', base='f6a4f3a', size='31 files, 175 insertions, 26 deletions',
  auth=S09 + HR,
  expected='New lib/seo.ts pageMeta(title, description, path) gives a public page its title, a description of at most 200 characters, a canonical address, Open Graph tags (title, description, url, site name THE NET, type, locale, picture) and a summary_large_image social card. Twenty public pages use it, with descriptions taken from the page\'s own opening line. The home page keeps its full title. Member pages use the business summary (or name and city), sponsor pages the sponsor business summary, event pages the date, place and host, and post pages the existing post meta with type article and the existing canonical. app/opengraph-image.tsx and app/twitter-image.tsx draw a 1200 by 630 THE NET picture in the site colors; the layout names it as the default for every other page. S25-0205: each public post already had its permanent address /social/p/<id> (the feed links every post there and the page has its own canonical); this repair adds the check and the sharing tags, no new route.',
  root='Most public pages had only a title. There were no Open Graph or social card tags, no canonical addresses and no sharing picture, apart from partial tags on event and post pages.',
  files='apps/web/lib/seo.ts; apps/web/app/opengraph-image.tsx; apps/web/app/twitter-image.tsx; apps/web/app/layout.tsx; apps/web/app/page.tsx and the about, academy, communities, community, contact, events, events/[id], exchange, feed, government-bids, grant-opportunities, impact, join, leadership, like-this, login, m/[slug], media, members, products, scoreboard, social/p/[id], sponsors, sponsors/[slug], spotlight pages; apps/web/test/seo-sharing.test.mjs.',
  tests='apps/web/test/seo-sharing.test.mjs: 20 public pages each carry description, og:title, og:description, og:url, og:site_name THE NET, og:image /opengraph-image, og:type, twitter card summary_large_image with title, description and image, and a canonical equal to the page path; no two pages share a title or description; the browser title names THE NET. /opengraph-image and /twitter-image answer a 1200 by 630 PNG. A member page is titled with the business name and described from its summary; an event page carries the event title; the feed links a public post to /social/p/<id>, which carries the full tags with type article and a title ending "on THE NET".',
  commands='scripts/repairs/webbase.sh f6a4f3a 0ce0d21 OUT apps/web/test/seo-sharing.test.mjs',
  baseline=web('out/rr125-web.txt', {1, 2, 3}),
  escalation='None. Website only; no database or API change. Nothing published, deployed or sent. Search indexing stays off until PUBLIC_INDEXING is set on, as before. ' + S09,
  risk='Low. Page head tags and one generated picture.', rollback='git revert 0ce0d21.',
  remaining='None for these lines. The canonical and sharing addresses use SITE_URL, which must be set to the live address at deployment.'),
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
