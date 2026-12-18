"""Repair report RR-144, plus attempt log row."""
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
HEAD = 'At 3888bcd: API 563 of 563, web 123 of 124 in the full run (API restarted before it). The one failure was weekly-promotion.test.mjs, the last file, which got 401 for a member token created late in the run; it passes alone at 3888bcd. The container login limit (LOGIN_LIMIT_PER_15_MIN) was raised from 60 to 120 for later full runs, since the web suite now logs in more test members. Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-144', item='C21-0212 shared documents in collaboration rooms', title='Room shared documents', commits='3888bcd', base='ce7f133', size='8 files, 263 insertions, 3 deletions',
  auth=S09 + HR,
  expected='Migration 0121 adds collab_room_documents (title 1 to 200, file name, type, bytes up to 5 MB, SHA-256, scanned flag, added by) and the actions document_added and document_removed on the room history. Row rules: only people in the room read documents; a person in the room adds one as themselves; only the person who added it or the room host deletes it. POST /v1/spotlight/rooms/:id/documents {title, filename, base64} uses the grant vault file checks (allowed types, 5 MB, canonical base64, no executables, signature matches type, the operator scanner when set), holds up to 50 per room and records the SHA-256; GET /v1/spotlight/rooms/:id/documents/:did sends the bytes only when they still match the SHA-256; DELETE removes for the uploader or host. Adds and removals go to the room history and the audit log. GET plans lists documents without their bytes. The room page gets a Shared documents panel (title, file name, size, added by and date, SHA-256, Add document, Remove), with web routes /api/room-doc/upload and /api/room-doc/[room]/[id].',
  root='Collaboration rooms had no place to share files among the people working together.',
  files='packages/db/migrations/0121_room_documents.up.sql and .down.sql; apps/api/src/routes/v1/room-plans.ts; apps/api/test/room-documents.test.ts; apps/web/app/portal/rooms/page.tsx; apps/web/app/api/room-doc/upload/route.ts; apps/web/app/api/room-doc/[room]/[id]/route.ts; apps/web/test/room-documents.test.mjs.',
  tests='apps/api/test/room-documents.test.ts (2): an executable name and a fake PDF are refused, an outsider cannot add, a PDF and a CSV are added with their SHA-256, the list shows type, size and who can remove, a partner downloads the exact bytes with the x-sha256 header and file name, an outsider gets 404 and sees no rows reading the table directly; a non-uploader cannot remove, a changed file is not sent (file_check_failed), the host and the uploader remove, a second remove is 404, the history rows and the audit rows. apps/web/test/room-documents.test.mjs: a member adds a PDF with a title and sees file name, size, who added it and the SHA-256, a file that does not match its type is refused with the reason, a partner in the room has no Remove and downloads the same bytes as scope.pdf, the adder removes it and the history lists both steps.',
  commands='scripts/repairs/baseline.sh ce7f133 3888bcd apps/api/test/room-documents.test.ts; scripts/repairs/webbase.sh ce7f133 3888bcd OUT apps/web/test/room-documents.test.mjs',
  baseline=ev('RR144-baseline.txt') + '\n\n' + web('out/rr144-web.txt', {1}),
  escalation='Development database change (migration 0121: one table, history check widened). Files are kept in the development database; no outside storage is used. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New table, routes and panel.', rollback='git revert 3888bcd, then migrate down 0121.',
  remaining='Files are stored in the database (as brand kit and CRM documents are) until a storage service is approved.'),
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
