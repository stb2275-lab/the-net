"""Repair report RR-157, plus attempt log row."""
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
HEAD = 'At 7af4157: website 130 of 130 in the full run. No API file changed since f5e47f8, where the API run passed 586 of 586. The new website test fails at the base eee1f95. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-157', item='S25-0202 a dedicated page titled THE NET Social (S25-0201, the public feed on the website, was already built in RR-100)', title='THE NET Social page', commits='7af4157', base='eee1f95', size='9 files, 103 insertions, 56 deletions',
  auth=S09 + HR + ' Coordinator keep-alive note, 18 December 2026 16:41 UTC: move straight on to the next unfinished website item.',
  expected='The public website has a page titled THE NET Social at /social (browser title and heading THE NET Social). It shows the posts member businesses published for everyone, newest first, with search, hashtag links (/social?tag=), older posts paging and a permanent link to each post, plus a line linking Events, the Event Gallery, member showcases and Spotlight. No account is needed. The older address /feed answers 308 to /social and keeps its search, tag and paging values. The footer link reads THE NET Social, and the homepage posts and success stories sections, the search page and the sitemap link /social.',
  root='The public feed existed at /feed under the name Social Feed, so there was no page titled THE NET Social as the requirement asks.',
  files='apps/web/app/social/page.tsx (the feed page, moved and retitled); apps/web/app/feed/page.tsx (redirect); apps/web/app/sitemap.ts; apps/web/app/search/page.tsx; apps/web/components/Footer.tsx; apps/web/components/HomeDiscover.tsx; apps/web/test/social-page.test.mjs; apps/web/test/public-communities.test.mjs and seo-sharing.test.mjs (now expect /social). No API or database change.',
  tests='apps/web/test/social-page.test.mjs: /feed?tag=dallas&q=roof answers 308 to /social with both values, /feed to /social, the sitemap lists /social; /social has heading and browser title THE NET Social, the four links, post links to /social/p/<id>, hashtag links to /social?tag=, and the footer link; /feed?q=<no match> lands on /social?q=<no match> showing No posts match that search. public-communities.test.mjs now expects the footer link THE NET Social to /social and the homepage link to /social, and picks the post link by its address (the hashtag link is the last link when a post has tags, which made the old check fail whenever the newest public post had a hashtag). seo-sharing.test.mjs checks /social instead of /feed.',
  commands='scripts/repairs/webbase.sh eee1f95 7af4157 out/rr157-web.txt apps/web/test/social-page.test.mjs',
  baseline=web('out/rr157-web.txt', [1]),
  escalation='Website code only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. One page moved to a new address with a permanent redirect from the old one.', rollback='git revert 7af4157.',
  remaining='None. The member portal feed (/portal/feed) is unchanged.'),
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
