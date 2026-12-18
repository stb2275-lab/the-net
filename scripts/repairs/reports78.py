"""Repair reports RR-130 and RR-131, plus attempt log rows."""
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
HEAD = 'At 85e4922: API 528 of 528, web 113 of 113. At 477ab67: API 532 of 532, web 114 of 114 in the full runs (API restarted before each web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-130', item='C21-0214 room milestones and C21-0215 room meetings (matching member app R-131)', title='Collaboration room milestones and meetings', commits='85e4922', base='a95e608', size='8 files, 469 insertions, 2 deletions',
  auth=S09 + HR,
  expected='Migration 0109 adds collab_room_milestones, collab_room_meetings, collab_room_meeting_rsvps and collab_room_history, all readable only by people in the room (app.room_member), plus app.room_host. Anyone in the room adds a milestone (title, target date), marks it reached (who and when are kept) or reopens it. Status is Planned, Past target (target date before today in Central time) or Reached, and the room shows "1 of 2 milestones reached". Anyone in the room schedules a meeting: title, Central date and time (not in the past), 15 to 480 minutes, a place or an https link or both, agenda. The scheduler is marked Going; each person answers Going or Not going until the meeting ends; the list shows each person and business with their answer. The scheduler or the room host can cancel; a canceled meeting takes no answers. Each meeting downloads as a calendar file in America/Chicago time (CANCELLED once canceled). Every change goes to the room history, which has no update or delete rule. Routes under /v1/spotlight/rooms/:id: GET plans, POST milestones, POST milestones/:mid {reached}, POST meetings, POST meetings/:mid/answer {going}, POST meetings/:mid/cancel, GET meetings/:mid/ics. The room page shows Milestones, Meetings and Room history panels; /api/room-meeting/:room/:id serves the calendar file.',
  root='Collaboration rooms had posts only; there was no way to track milestones or schedule meetings inside a room.',
  files='packages/db/migrations/0109_room_milestones_meetings.up.sql and .down.sql; apps/api/src/routes/v1/room-plans.ts; apps/api/src/routes/index.ts; apps/api/test/room-milestones-meetings.test.ts; apps/web/app/portal/rooms/page.tsx; apps/web/app/api/room-meeting/[room]/[id]/route.ts; apps/web/test/room-milestones-meetings.test.mjs.',
  tests='apps/api/test/room-milestones-meetings.test.ts (4): milestones added by two members, Past target and Planned, reach and reopen with who and when, the summary line and the history rows; a meeting refused without a place or link, with an http link, in the past, under 15 or over 480 minutes; the scheduler is Going, another member Not going, per-person answers, the calendar file in America/Chicago with the room name; only the scheduler or host cancels, a canceled meeting refuses answers and its calendar file says CANCELLED, history cannot be changed or removed; someone outside an invitation-only room gets 404 on every route and row rules alone show them nothing, and an open room needs joining first. apps/web/test/room-milestones-meetings.test.mjs: in the browser, two milestones, Mark reached and Reopen with the summary line, a meeting refused without a place or link, then scheduled at 2:30 PM Central for 90 minutes with place, link and agenda, Going then Not going, the calendar file download, Cancel meeting, and the history lines.',
  commands='scripts/repairs/baseline.sh a95e608 85e4922 apps/api/test/room-milestones-meetings.test.ts; scripts/repairs/webbase.sh a95e608 85e4922 OUT apps/web/test/room-milestones-meetings.test.mjs',
  baseline=ev('RR130-baseline.txt') + '\n\n' + web('out/rr130-web.txt', {1}),
  escalation='Development database change (migration 0109, four tables, one function). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New tables and routes; room posts and membership are unchanged.', rollback='git revert 85e4922, then migrate down 0109.',
  remaining='Answers are per person in the room, shown with their business; the member app keys answers per participant business. Same result where one person represents each business.'),
 rep(id='RR-131', item='S25-0581 export rights after a membership ends (matching member app R-133)', title='Download my data after a membership ends', commits='477ab67', base='85e4922', size='9 files, 264 insertions',
  auth=S09 + HR,
  expected='Migration 0110 adds app.ended_membership_state(business), app.ended_export_businesses() and app.ended_membership_export(business), all read-only. A membership has ended when it is suspended, canceled or expired, or when the business has no membership and its latest application was rejected. The owner or a manager of such a business gets GET /v1/privacy/ended-export (their ended businesses with a label) and GET /v1/privacy/ended-export/:businessId, a JSON file with the profile, business record, member page settings, listings, memberships, applications and the business CRM records (contacts, companies, deals, tasks, activity, appointments, support tickets with notes, document list, segments, campaigns). Document file contents and other people\'s sealed messages are left out. Each download is audited. Active, past due, grace and approved-unpaid memberships, pending applicants, sales reps and other members get an empty list and 403. Home and Settings, Account show a Download my data panel only when there is something to download; /api/ended-export/:biz serves the file. The existing privacy request flow (staff-fulfilled account copy) is unchanged.',
  root='A member whose membership ended, or an applicant who was not approved, could only ask member support for an account copy, and that copy did not include the business or CRM records.',
  files='packages/db/migrations/0110_ended_membership_export.up.sql and .down.sql; apps/api/src/routes/v1/privacy.ts; apps/api/test/ended-membership-export.test.ts; apps/web/components/portal/EndedExport.tsx; apps/web/app/api/ended-export/[biz]/route.ts; apps/web/app/portal/page.tsx; apps/web/app/portal/settings/page.tsx; apps/web/test/ended-membership-export.test.mjs.',
  tests='apps/api/test/ended-membership-export.test.ts (4): an active member and a pending applicant get an empty list and 403; after suspension the owner and a manager see the business and download it (profile, business, membership with reason, application, contacts, ticket with note, document listed without its file bytes, all ten CRM sections, the scope line), a sales rep and another member get 403, record counts and the membership status are unchanged, the download is audited; canceled and expired show their labels and restoring the membership removes the download; a rejected applicant downloads the business record and the application with its note. apps/web/test/ended-membership-export.test.mjs: a new member sees no panel while active; after suspension Home shows the business with Membership suspended and the download gives a thenet-business-data JSON file with all CRM sections; Settings, Account shows the panel; the membership stays suspended; a rejected applicant sees Application not approved.',
  commands='scripts/repairs/baseline.sh 85e4922 477ab67 apps/api/test/ended-membership-export.test.ts; scripts/repairs/webbase.sh 85e4922 477ab67 OUT apps/web/test/ended-membership-export.test.mjs',
  baseline=ev('RR131-baseline.txt') + '\n\n' + web('out/rr131-web.txt', {1}),
  escalation='Development database change (migration 0110, three read-only functions). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Read-only. The functions run as definer because a suspended member cannot read CRM rows through the usual member rules; they check the caller is owner or manager of an ended business first.', rollback='git revert 477ab67, then migrate down 0110.',
  remaining='The website also counts canceled and expired memberships as ended; the member app covers suspended members and applicants not approved.'),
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
