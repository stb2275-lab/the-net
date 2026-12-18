"""Repair report RR-121, plus attempt log row."""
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
HEAD = 'API at 36b0668: 115 test files, 507 of 507 in the full run. Web at 36b0668: 102 of 103 in the full run; the one failure was revenue-page.test.mjs still expecting 29 figures, updated to 33 in eb5e4b0, then 2 of 2. Type check (npx tsc --noEmit -p . in apps/api and apps/web) clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-121', item='S25-0482 story video views, S25-0483 video completion rates, S25-0484 post impressions, S25-0499 membership activity (PROMPT 14 My Numbers), matching member app repair R-123', title='Story video, post impression and membership activity figures in My Numbers', commits='36b0668, eb5e4b0', base='dddcafd', size='15 files, 346 insertions, 24 deletions',
  auth=S09 + HR + ' Match request from the member app thread, 18 December 2026 04:58 UTC (R-123).',
  expected='Migration 0103 lets page_views also hold story_video (a visitor started the member page story video), story_video_complete (watched it to the end) and post (a post was shown on screen), each once a day per visitor per item with the same one-way visitor code, and adds app.membership_activity(business, from, to), which only people on that business can read. POST /v1/pages/views takes story_video and story_video_complete with the page slug; they count only when the page is published and its story video is a ready upload; bots and the business\'s own people are not counted. POST /v1/pages/impressions takes up to 50 post ids; it counts only published posts the viewer may see, not the viewer\'s own business\'s posts and not bots. The member page /m/[slug] now plays the story video uploaded in the Storytelling Studio (components/StoryVideo.tsx sends the first play and the finish); the stand-in play frame that showed with no video is removed. The public feed, the member feed and a post page mark each post, and components/PostImpressions.tsx sends a post once at least half of it has been on screen for one second. My Numbers adds four Activity figures with definitions and records: Story video views, Video completion rate (finishes divided by plays, Not available with no plays), Post impressions (impressions on outside social media sites are not included because THE NET is not connected to them) and Membership activity (posts published, comments written, discussions started, replies, event sign-ups, introductions requested and Classroom lessons completed by the business\'s people, each read as its Central calendar day). Unique visitors keeps counting member page and showcase views only.',
  root='My Numbers had no story video, video completion, post impression or membership activity figures, and the member page showed a play frame with no video behind it.',
  files='packages/db/migrations/0103_media_post_membership_measures.up.sql and .down.sql; apps/api/src/routes/v1/pages.ts; apps/api/src/lib/revenue-metrics.ts; apps/web/components/StoryVideo.tsx; apps/web/components/PostImpressions.tsx; apps/web/app/api/view/route.ts; apps/web/app/m/[slug]/page.tsx; apps/web/app/feed/page.tsx; apps/web/app/portal/feed/page.tsx; apps/web/app/social/p/[id]/page.tsx; apps/api/test/media-post-membership.test.ts; apps/api/test/revenue-metrics.test.ts and page-views-activity.test.ts (figure counts 33 and 34 CSV lines, activity key list); apps/web/test/revenue-page.test.mjs (33 figures, eb5e4b0); apps/web/test/media-post-membership.test.mjs.',
  tests='apps/api/test/media-post-membership.test.ts (3 tests): a story video play gets 404 with no page and with a draft page; on the published page with a ready video, plays by two visitors (one twice), one finish (sent twice), a search engine and the owner give 2 plays and 1 finish; a listing id gets 400; Story video views 2 and Video completion rate 50 percent "1 of 2 plays watched to the end", with records Date, Plays 2, Watched to the end 1; profile views and unique visitors stay 0; a deleted video gets 404. Post impressions: a guest sending a public post, a members post and a draft counts only the public post; the same guest again and a duplicate id add nothing; another member counts the public and members posts; the owner and a link preview count nothing; 0 or 51 ids get 400; Post impressions 3 with records per post (2 and 1). Membership activity, January 2026 by hand: one post, one comment (a removed comment and another business\'s comment left out), one discussion, one reply, one event sign-up, one introduction request and one lesson give 7, with the detail listing each; a comment and an introduction at 23:30 Central on 31 January (05:30 UTC on 1 February) count in January, and a post at 00:30 Central on 1 February counts in February only; the records list date, activity, person and detail; another business gets 403; reading the function with no member signed in is refused. apps/web/test/media-post-membership.test.mjs: a guest opening the public feed with a new public post counts one impression, a reload the same day does not count again, the business\'s own feed view does not count; My Numbers shows the four new figures, Post impressions with its definition and at least 1, Membership activity with posts published; See the records lists the post for Post impressions and as Post published under Membership activity.',
  commands='scripts/repairs/baseline.sh dddcafd 36b0668 apps/api/test/media-post-membership.test.ts\nscripts/repairs/webbase.sh dddcafd 36b0668 OUT apps/web/test/media-post-membership.test.mjs',
  baseline=ev('RR121-baseline.txt') + '\n\n' + web('out/rr121-web.txt', {1}),
  escalation='None. Migration 0103 widens one check and adds one read function; no record changed or removed. File storage is not configured in this development environment, so the story video player could not load a real video here; the page shows no stand-in, and counting is covered by the API test. Nothing published, deployed or sent. ' + S09,
  risk='Low. Counts keep no address, skip bots and the business\'s own people, and membership activity is readable only by people on that business.', rollback='Migration 0103 down, then git revert eb5e4b0 and 36b0668.',
  remaining='Impressions on outside social media sites are not counted; that would need connections to those sites.'),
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
