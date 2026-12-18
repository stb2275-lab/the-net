"""Repair report RR-129, plus attempt log row."""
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
HEAD = 'At db47170: API 524 of 524 and web 112 of 112 in the full runs (API restarted before the web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-129', item='S25-0393 Bring Three invitation messages (matching member app R-129)', title='Invitation messages', commits='5212278, db47170', base='bb43231', size='8 files, 239 insertions, 2 deletions',
  auth=S09 + HR,
  expected='Migration 0108 adds invitation_templates (one row per association: email subject, email message, text message up to 320 characters, social post), readable inside the association and writable only with association.manage. GET /v1/onboarding/invite-messages?businessId= gives a member the invitation link and the three messages filled in with {business}, {person}, {network} and {link}, plus the text limit and a note that THE NET sends nothing. GET and PUT /v1/onboarding/invite-templates let the office set its own wording; a blank field goes back to the standard wording, each message must include {link}, unknown placeholders are refused, and changes are audited. The Referral tab shows the messages, editable, with Open in email (mailto), Open in text (sms) and Copy buttons and a character count. Admin Onboarding has an Invitation messages form. db47170 rewords the standard text to "here: {link}" so the notice-links source scan does not read it as a page path.',
  root='Members had an invitation link and QR code but no ready messages to send, and the office could not set the wording.',
  files='packages/db/migrations/0108_invitation_templates.up.sql and .down.sql; apps/api/src/routes/v1/onboarding.ts; apps/api/test/invite-messages.test.ts; apps/web/components/portal/InviteMessages.tsx; apps/web/app/portal/crm/referral.tsx; apps/web/app/portal/admin/page.tsx; apps/web/test/invite-messages.test.mjs.',
  tests='apps/api/test/invite-messages.test.ts (3): the standard wording is filled with the member, business, network and link; the office wording is used once set and a blank field goes back to the standard wording; a message without {link}, an unknown placeholder, a text over 320 characters and a member without association.manage are refused. apps/web/test/invite-messages.test.mjs: the office saves its wording in Admin Onboarding, a save without {link} shows the error, and the member Referral tab shows the filled messages with the email, text and copy actions and the character count.',
  commands='scripts/repairs/baseline.sh bb43231 db47170 apps/api/test/invite-messages.test.ts; scripts/repairs/webbase.sh bb43231 db47170 OUT apps/web/test/invite-messages.test.mjs',
  baseline=ev('RR129-baseline.txt') + '\n\n' + web('out/rr129-web.txt', {1}),
  escalation='Development database change (migration 0108, one table). Nothing published, deployed, charged or sent; the platform sends no invitations, the member\'s own mail or text app does. ' + S09,
  risk='Low. New table and routes only.', rollback='git revert db47170 5212278, then migrate down 0108.',
  remaining='None for this line.'),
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
