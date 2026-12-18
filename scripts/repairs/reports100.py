"""Repair report RR-164, plus attempt log row."""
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
HEAD = 'At f02a409: API 602 of 602 and website 133 of 136 in the full run. event-results read a figure now folded under More detail; ad75f6f opens it first and the test passes. texas-businesses and weekly-promotion were the registration and login rate limits late in the run and both pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-164', item='Feature self-explanation audit, events: E-03, E-04, E-05, E-06, E-07, E-08, E-11, E-12, E-15, E-16, E-18, E-23, E-24', title='Member-hosted events explain themselves', commits='f02a409, ad75f6f', base='4a09fe8', size='9 files; no migration',
  auth=S09 + HR + ' Steven, 18 December 2026 19:21 to 19:30 UTC: member-hosted events must be clear without explanation and work as real models. Coordinator keep-alive 20:18 UTC: the feature self-explanation audit findings are the next website items.',
  expected='Who can come and Who can see it explain each choice on the create form and in Edit details. Anyone can come with Members only site is refused with 400 public_guests_need_public_site and the sentence Choose The public site so non-members can find the event; the same check runs on edit using the saved values. An end before the start is refused on edit. A live members event moved to the public site goes back to waiting for approval; a waiting event moved back to members goes live. Each event shows a status box saying what the status means and what happens next. Invites stay closed with the line Invites open once the event is published until it is live, and sending them reports how many went out and how many were already invited or opted out. Publishing says whether the event went live or was sent for approval. Hosts can edit title, times, place, capacity, who can come and who can see it. The public event page shows the cancellation policy above Register and asks the visitor to confirm they read it; the confirmation tells them to give their name at the door. The calendar list links Register to the event page. Sponsor, partner and embed panels each open with a sentence saying what they are for. Event results show the main figures first and the rest under More detail. The public events page says every member gets a short video spot at THE NET events.',
  root='The audit found the event screens worked but did not say what each choice did, what a status meant, or what to do next, and two choices could be combined into an event nobody outside could find.',
  files='apps/api/src/routes/v1/events.ts (public guest rule on create and edit, end check, status move on visibility change, PATCH returns status); apps/web/lib/okmsg.ts (success messages); apps/web/lib/act.ts and apps/web/components/portal/Kit.tsx (named success messages); apps/web/app/portal/events/page.tsx (help lines, status box, invites closed, Edit details, panel lead sentences, results layout); apps/web/app/events/[id]/page.tsx (cancellation policy box, confirmation wording); apps/web/app/events/page.tsx (video spot sentence); tests below.',
  tests='apps/api/test/event-edit-visibility.test.ts (2): Anyone can come with members only refused on create and on edit with the sentence; details edit saves, a live members event moved public waits for approval, moved back goes live, end before start refused. apps/web/test/event-self-explain.test.mjs: in the browser a host sees the help lines and status box, invites closed before publishing, publishes and reads the result, sends invites and reads the count, edits details; a signed-in member sees the cancellation policy on the event page, the box is required, registering shows the door wording, and the events page shows the video spot sentence.',
  commands='scripts/repairs/baseline.sh 4a09fe8 f02a409 apps/api/test/event-edit-visibility.test.ts; scripts/repairs/webbase.sh 4a09fe8 f02a409 out/rr164-web.txt apps/web/test/event-self-explain.test.mjs',
  baseline=ev('RR164-baseline.txt') + '\n--- web ---\n' + web('out/rr164-web.txt', [1]),
  escalation='Code only, no migration. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low to medium. Behavior change: Anyone can come with a members only page is now refused, and moving a live event from members to the public site sends it back for approval. Existing events are not changed.', rollback='git revert ad75f6f f02a409.',
  remaining='Audit items still open for events: E-09 audience fields and name chips, E-19 My ticket on the website, E-22 after-event thank-you and survey. The phone app and member app are told to match.'),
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
