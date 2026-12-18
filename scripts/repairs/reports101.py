"""Repair report RR-165, plus attempt log row."""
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
HEAD = 'At 1c526f4: API 606 of 606 and website 134 of 137 in the full run; the three failures (team-roles, texas-businesses, weekly-promotion) were the login and registration rate limits late in the run and all three pass alone after an API restart.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-165', item='Feature self-explanation audit, events: E-19 My ticket, E-22 after the event; verifier note on RR-159 and RR-162 (host could change a guest\'s follow-up consent at the database)', title='My ticket, after-event thank-you and survey, consent guard', commits='1c526f4', base='01b86f1', size='8 files; migration 0133',
  auth=S09 + HR + ' Steven, 18 December 2026 19:21 to 19:30 UTC: member-hosted events must work as real models. Coordinator keep-alive 20:18 UTC: the feature self-explanation audit findings are the next website items. Verifier note received 20:37 UTC.',
  expected='A member with a confirmed registration sees My ticket on the event page: the QR code, the ticket number in large type and the line Show this at the door. The host scans it to check you in. Once checked in it says Checked in. The calendar list has a My ticket link next to Signed up. The ticket code is the same every time and is worked out from the registration id with the server key, so a waitlisted member who is later promoted also has a working ticket; only its hash is stored, as before. A registration made before this change gets its stored hash moved to the worked-out code the first time the member opens My ticket. Once the event has ended the host sees After the event with three steps: Send thank-you note (in-app note to everyone checked in, once), Send survey (how useful 1 to 5, would you come again Yes or No, optional comment; once; to everyone checked in) and Open the follow-up list. Guests who were checked in answer the survey once on the event page; the host sees the count, the average, the would come again counts and the comments. Before the end both steps are refused with event_not_ended; a second send is refused 409. At the database, under the runtime role, only the member who registered can change follow-up consent, partner follow-up consent or the consent record on a registration. The guest registration form on the event page now shows the cancellation policy with the same required box as the member form.',
  root='The ticket code was random and returned only once at registration, so the website had no way to show a ticket later and the only copy went by email, which is in test mode. After the event there was no screen for the survey route and no thank-you step. The registration update policy let the host write any column, including consent.',
  files='packages/db/migrations/0133_event_after (event_followups, event.followup notice default, registration_consent_guard trigger); apps/api/src/routes/v1/events.ts (ticketToken, GET /:id/my-ticket, GET /:id/after, POST /:id/after/thank-you, POST /:id/after/survey, GET /:id/survey, survey answers once from checked-in guests); apps/web/app/events/[id]/page.tsx (My ticket, survey form, guest policy box); apps/web/app/portal/events/page.tsx (After the event panel, My ticket link); apps/web/lib/okmsg.ts; tests below.',
  tests='apps/api/test/event-ticket-after.test.ts (4): same ticket each time matching the registration answer, ticket picture works, waitlisted member gets none, the host checks the code in and another member cannot; an old random ticket is moved to the worked-out code and the old code stops working; thank-you and survey refused before the end, host only, once each, only checked-in guests are told and can answer, once, results add up; the host cannot switch on a guest\'s consent at the database. apps/web/test/event-ticket-after.test.mjs: in the browser a member registers and sees My ticket with the QR code and number, the host checks it in, the event moves into the past, the host sends the thank-you note and the survey from After the event, the member answers on the event page and the host sees 1 answered, average 5 of 5 and the comment.',
  commands='scripts/repairs/baseline.sh 01b86f1 1c526f4 apps/api/test/event-ticket-after.test.ts; scripts/repairs/webbase.sh 01b86f1 1c526f4 out/rr165-web.txt apps/web/test/event-ticket-after.test.mjs',
  baseline=ev('RR165-baseline.txt') + '\n--- web ---\n' + web('out/rr165-web.txt', [1]),
  escalation='Code and a development database migration. Notes are in-app only; nothing published, deployed, charged or sent by email or text. ' + S09,
  risk='Low to medium. New ticket codes are worked out from the registration id; codes already sent by email for registrations made before this change stop working once the member opens My ticket (development data only today).', rollback='git revert 1c526f4 and run the 0133 down migration.',
  remaining='E-20 camera check-in on the phone is the phone thread\'s; the website door list checks in by name. Still open on events: E-09 audience fields and name chips. The phone app and member app are told to match.'),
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
