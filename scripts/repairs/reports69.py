"""Repair reports RR-118 to RR-120, plus attempt log rows."""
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
HEAD = 'API at 10b8dd0: 113 test files, 503 of 503 in the full run. Web at 10b8dd0: 102 of 102 in the full run. RR-120 at 744aa28: invite-qr-png.test.ts and onboarding.test.ts 4 of 4. Type check (npx tsc --noEmit -p . in apps/api and apps/web) clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-118', item='S25-0598 central CRM permissions management in the admin console', title='CRM permissions console', commits='38a3598', base='12e0310', size='7 files, 270 insertions, 1 deletion',
  auth=S09 + HR,
  expected='A new admin tab, CRM permissions, shows the CRM role table (owner, manager, sales representative, assistant, finance, each with what it can read, change and delete), the count of people in each role, and every business team with each person and role, searchable by business or person. GET /v1/admin/crm-permissions needs a two-step sign-in and members.read or security.manage; teams are shown only to members.read. POST /v1/admin/crm-permissions/members {businessId, userId, role manager, sales_rep, assistant, finance or remove, reason 10 to 500 characters} needs members.approve; the owner is never changed (400 owner_not_changed), the same role gets 400 nothing_to_change, and each change or removal is written to the audit log with from, to and the reason. The same tab lists recent break-glass access grants (business, administrator, reason, active, ended early); POST /v1/admin/crm-permissions/grants/:id/revoke {reason} needs security.manage, ends an active grant at once (400 grant_not_active otherwise) and is audited. Migration 0101 adds an update policy on admin_access_grants for security.manage and a trigger, app.access_grant_end_only, that allows only setting the end time once, so a grant can never be extended or reopened.',
  root='CRM roles and break-glass grants could only be managed one business at a time by the owner, with no central view or office control, and a grant could not be ended early by anyone but the administrator who opened it.',
  files='packages/db/migrations/0101_crm_permissions_console.up.sql and .down.sql; apps/api/src/routes/v1/crm-permissions.ts; apps/api/src/routes/index.ts; apps/web/app/portal/admin/page.tsx; apps/api/test/crm-permissions.test.ts; apps/web/test/crm-permissions.test.mjs.',
  tests='apps/api/test/crm-permissions.test.ts (3 tests): a support agent sees the five roles in order, the sales representative row reading "Records assigned to them or to no one", and the searched team with owner, sales representative and assistant, but cannot change or end grants; a content moderator and a member get 403; a security administrator sees no teams but can end grants. A support agent changing a role gets 403; a reason under 10 characters gets 400; changing or removing the owner gets 400 owner_not_changed; the same role gets 400 nothing_to_change; a membership administrator moves the sales representative to manager and removes the assistant (status removed), and a removed person then gets 404; the audit log holds both actions with from, to and the reason; the team then reads owner and manager. A support agent opens a 2-hour access grant; the security administrator sees it active with its reason; the support agent cannot end it (403); the security administrator ends it once, a second try gets 400 grant_not_active, it then shows not active, one admin.private_access_revoked entry is logged; direct database updates that extend or reopen the grant are refused with access_grant_end_only; and the support agent gets 403 on that business\'s CRM afterward. apps/web/test/crm-permissions.test.mjs: the CRM permissions tab shows the role table; a new team member shows as sales representative; choosing Assistant with a reason and Save changes the role (the team list agrees); choosing Remove with a reason takes the person off the team; the audit log holds both entries with the reason; an active access grant ends with End access now and shows Ended early.',
  commands='scripts/repairs/baseline.sh 12e0310 38a3598 apps/api/test/crm-permissions.test.ts\nscripts/repairs/webbase.sh 12e0310 38a3598 OUT apps/web/test/crm-permissions.test.mjs',
  baseline=ev('RR118-baseline.txt') + '\n\n' + web('out/rr118-web.txt', {1}),
  escalation='None. Migration 0101 adds one policy and one trigger; no record changed or removed. Nothing published, deployed or sent. ' + S09,
  risk='Low. Role changes need members.approve and a reason, the owner cannot be changed, and grants can only be ended, never extended.', rollback='Migration 0101 down, then git revert 38a3598.',
  remaining='None for this line.'),
 rep(id='RR-119', item='S25-0611 configurable approval workflows', title='Approval workflows for applications, courses and public events', commits='10b8dd0', base='38a3598', size='11 files, 336 insertions, 3 deletions',
  auth=S09 + HR,
  expected='Migration 0102 adds approval_policies (one row per kind: membership application, Classroom course, event; approvals needed 1 or 2, default 1) and approval_votes (one per administrator per item). A new admin tab, Approval workflows, lists each kind with the permission that approves it (members.approve, courses.approve, events.approve), how many administrators must approve, and when and by whom it was last changed; association.manage can change it, and each change is audited with from and to. When a kind needs two, the first approval is recorded and the item waits (status awaiting_second_approval, approvals 1 of 2); the same administrator approving again does not count twice; a second, different administrator completes it; any other decision (reject, return to draft, cancel) clears recorded approvals. The tab lists items waiting for a second approval with who gave the first. GET /v1/events/review-queue (events.approve) lists public events waiting for approval, and the tab gets an Events waiting for approval panel with Approve and Send back to draft, each with a reason, because the website had no screen for approving public events. The Applications list shows who gave a first approval. With every kind at 1, behavior is the same as before.',
  root='Approval of applications, courses and public events was fixed at one administrator, with no setting, and public events had no approval screen on the website.',
  files='packages/db/migrations/0102_approval_workflows.up.sql and .down.sql; apps/api/src/lib/approvals.ts; apps/api/src/routes/v1/approval-workflows.ts; apps/api/src/routes/v1/admin.ts; apps/api/src/routes/v1/classroom.ts; apps/api/src/routes/v1/events.ts; apps/api/src/routes/index.ts; apps/web/app/portal/admin/page.tsx; apps/api/test/approval-workflows.test.ts; apps/web/test/approval-workflows.test.mjs.',
  tests='apps/api/test/approval-workflows.test.ts (3 tests): a membership administrator reads the three kinds in order with their permissions but cannot change them (403); a member gets 403; 3 and an unknown kind get 400; the association owner sets courses to 2, which shows with the changer\'s name, and the audit holds from 1 to 2. With applications at 2, the first administrator\'s approval returns awaiting_second_approval 1 of 2 and the application stays submitted; the list shows 2 needed and the first approver; the waiting list shows it; the same administrator again stays at 1; a second administrator approves it (votes cleared); another application approved once and then rejected clears its vote; at 1, one approval is enough. With courses and events at 2, a course publish and a public event approval each wait for a second, different administrator; the event review queue shows 2 needed and the first approver, a member gets 403, and the second approval publishes. Settings are reset to 1 afterward. apps/web/test/approval-workflows.test.mjs: a public event is published by the administrator\'s business and waits for approval; the Approval workflows tab lists the three kinds; saving Classroom courses at 1 shows the change date and is audited from 1 to 1 (kept at 1 so other website tests running at the same time are not affected); the event is listed under Events waiting for approval with its host business, and Approve with a reason publishes it.',
  commands='scripts/repairs/baseline.sh 38a3598 10b8dd0 apps/api/test/approval-workflows.test.ts\nscripts/repairs/webbase.sh 38a3598 10b8dd0 OUT apps/web/test/approval-workflows.test.mjs',
  baseline=ev('RR119-baseline.txt') + '\n\n' + web('out/rr119-web.txt', {1}),
  escalation='None. Migration 0102 adds two tables; no record changed or removed. Every kind starts at one administrator, as before. Nothing published, deployed or sent. ' + S09,
  risk='Low. With the default setting nothing changes; two-step approval applies only after the association owner turns it on.', rollback='Migration 0102 down, then git revert 10b8dd0.',
  remaining='None for this line.'),
 rep(id='RR-120', item='C21-0134 invitation QR code as a PNG for the phone app (request from the mobile thread)', title='Invitation QR code as PNG', commits='744aa28', base='10b8dd0', size='2 files, 43 insertions, 4 deletions',
  auth=S09 + HR + ' Request from the mobile app thread, 18 December 2026 04:50 UTC: the phone cannot draw SVG.',
  expected='GET /v1/onboarding/invite-link.png?businessId= returns the same invitation link QR code as the SVG route, as an 800 pixel PNG, with the same check (anyone on that business), no-store caching and a download file name. The SVG route is unchanged; both share one lookup.',
  root='The invitation QR code was only available as SVG, which the phone app cannot show.',
  files='apps/api/src/routes/v1/onboarding.ts; apps/api/test/invite-qr-png.test.ts.',
  tests='apps/api/test/invite-qr-png.test.ts (1 test): the business gets 200 image/png, private no-store, a PNG signature, and bytes identical to a QR code of its own /join?ref=slug link; another business gets 403; no sign-in gets 401; a bad id gets 400. onboarding.test.ts still passes (SVG unchanged).',
  commands='scripts/repairs/baseline.sh 10b8dd0 744aa28 apps/api/test/invite-qr-png.test.ts',
  baseline=ev('RR120-baseline.txt'),
  escalation='None. No database change. Nothing published, deployed or sent. ' + S09,
  risk='Low. Same access check as the SVG route.', rollback='git revert 744aa28.',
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
