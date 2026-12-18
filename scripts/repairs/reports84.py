"""Repair report RR-142, plus attempt log row."""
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
HEAD = 'At 4b597d8: API 559 of 559, web 122 of 122 in the full runs (API restarted before the web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-142', item='C21-0029 questions and answers in the feed (matching member app R-140)', title='Questions and answers', commits='4b597d8', base='e6cf4bf', size='7 files, 237 insertions, 19 deletions',
  auth=S09 + HR,
  expected='Migration 0119 adds the post kind question, posts.answer_comment_id (the marked answer) and posts.answered_at, a check that only a question can have a marked answer, and the in-app notice post.answer. GET /v1/social/feed?filter=questions lists live questions, answered=waiting or answered narrows them, and questionCounts gives All questions, Waiting for an answer and Answered. Every post carries question: null or {answered, statusLabel, answers, answerId, answerBy, answeredAt}; answers are published top-level comments and a question counts as answered only while its marked answer is published. POST /v1/social/posts/:id/answer {commentId} lets only the member who asked mark another member\'s answer, move the mark or take it off (commentId null); a reply under an answer, a removed answer, the asker\'s own comment and a comment on another post are refused. The member whose answer is marked is told "BUSINESS marked your answer as the answer to their question"; the asker is told "NAME answered your question". The feed gets Question in Post type, Questions and answers after Events with the three filters and their counts, Ask a question (composer with Question chosen), a status and "N answers" on each question and an Answer button. The post page heads the list Answers, labels the form Your answer with Post answer, lists the marked answer first tagged Marked as the answer, and gives the asker Mark as the answer and Take off the mark.',
  root='The feed had no question post type, no way to mark an answer and no question view.',
  files='packages/db/migrations/0119_feed_questions.up.sql and .down.sql; apps/api/src/routes/v1/social.ts; apps/api/test/feed-questions.test.ts; apps/web/app/portal/feed/page.tsx; apps/web/app/social/p/[id]/page.tsx; apps/web/test/feed-questions.test.mjs.',
  tests='apps/api/test/feed-questions.test.ts (3): two questions and a text post, the Questions filter lists only the questions with Waiting for an answer and 3 answers, the three counts move by two, a text post has no question block, the asker is told someone answered; another member cannot mark (asker_only), the asker cannot mark their own comment (own_answer), a reply, an answer from another question and a text post are refused, marking tells the answerer with the post link, Answered and Waiting filters, moving the mark tells the new answerer, taking it off returns to Waiting; a deleted marked answer returns the question to Waiting with 2 answers, the Answered filter drops it and it cannot be marked again. apps/web/test/feed-questions.test.mjs: Ask a question opens the composer with Question chosen, the question appears with Waiting for an answer and 0 answers and the counts move, two members post answers from the Answer button and see no Mark button, the asker marks one, it shows first tagged Marked as the answer with Answered and 2 answers, the Answered filter lists it, and Take off the mark returns it to Waiting.',
  commands='scripts/repairs/baseline.sh e6cf4bf 4b597d8 apps/api/test/feed-questions.test.ts; scripts/repairs/webbase.sh e6cf4bf 4b597d8 OUT apps/web/test/feed-questions.test.mjs',
  baseline=ev('RR142-baseline.txt') + '\n\n' + web('out/rr142-web.txt', {1}),
  escalation='Development database change (migration 0119: post kind, two columns, one check, one index, one notification default). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Existing posts are unchanged; the comment notice wording changes only for questions.', rollback='git revert 4b597d8, then migrate down 0119.',
  remaining='Answers are top-level comments only; a reply under an answer cannot be marked.'),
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
