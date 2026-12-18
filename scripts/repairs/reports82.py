"""Repair reports RR-139 and RR-140, plus attempt log rows."""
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
HEAD = 'At 3283373: API 554 of 554, web 120 of 120 in the full runs (API restarted before the web run). Type checks clean.'
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
RS = [
 rep(id='RR-139', item='C21-0154 and C21-0156 cross-promotion requests partners accept or decline (matching member app R-139)', title='Cross-promotion requests partners answer', commits='5570268', base='c7e17a1', size='8 files, 328 insertions',
  auth=S09 + HR,
  expected='Migration 0117 adds cross_promotions: the campaign, the sending and receiving business, a copy of the campaign name, goal, dates and link at the time it was sent, and the status Asked, Accepted or Declined with sent and answered times. One open request per campaign and partner. Row rules: people in either business can read it; only the sender\'s owner or manager can send; only the partner\'s owner or manager can answer. Routes under /v1/cross-promotions: GET ?businessId= gives incoming and outgoing requests and the partners that can be asked (in good standing, not the own business); POST /send {businessId, campaignId, goal, partnerIds} skips the own business, businesses not in good standing and partners already asked or accepted, tags the link utm_source=partner_SLUG, notifies the partner\'s owner and managers in the app (crosspromo.request, in-app only) and audits each send; POST /:id/answer {accept} answers once (409 already_answered), and accepting gives the tagged link and a post "Proud to cross-promote with BUSINESS: CAMPAIGN. LINK". The CRM Social tab gets a Cross-promotion panel: send a campaign to partners picked from a list, incoming requests with Accept and Decline, and the answers to requests sent. Nothing is posted or sent outside the app.',
  root='Campaign partners could only be messaged; there was no request a partner could accept or decline and no record of the answer.',
  files='packages/db/migrations/0117_cross_promotion_requests.up.sql and .down.sql; apps/api/src/routes/v1/cross-promotions.ts; apps/api/src/routes/index.ts; apps/api/test/cross-promotions.test.ts; apps/web/components/portal/CrossPromotions.tsx; apps/web/app/portal/crm/tabs.tsx; apps/web/test/cross-promotions.test.mjs.',
  tests='apps/api/test/cross-promotions.test.ts (3): the owner sends a campaign to partners in good standing, the own business and a suspended business are skipped, partners are notified and the send is audited; the partner sees the request with its details, a sales rep can read but gets 403 on answer, the sender cannot answer, accept gives the tagged link and the post, a second answer gets 409; a decline is shown to the sender, sending again makes a new request, and accepted partners are skipped. apps/web/test/cross-promotions.test.mjs: an owner sends a campaign to two partners from the CRM Social tab, one accepts and sees the tagged link and post, the other declines, and the sender sees Accepted and Declined.',
  commands='scripts/repairs/baseline.sh c7e17a1 5570268 apps/api/test/cross-promotions.test.ts; scripts/repairs/webbase.sh c7e17a1 5570268 OUT apps/web/test/cross-promotions.test.mjs',
  baseline=ev('RR139-baseline.txt') + '\n\n' + web('out/rr139-web.txt', {1}),
  escalation='Development database change (migration 0117, one table). Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. New table, routes and panel.', rollback='git revert 5570268, then migrate down 0117.',
  remaining='The website lets the sender pick partners from a checkbox list of members in good standing; the member app picks from the campaign\'s partner list.'),
 rep(id='RR-140', item='Verifier observation on RR-129: invitation text message limit after filling', title='Invitation text stays within 320 characters with the link whole', commits='3283373', base='5570268', size='2 files, 22 insertions, 1 deletion',
  auth=S09 + HR,
  expected='GET /v1/onboarding/invite-messages fills the text message and, when the filled text is over 320 characters, shortens the wording before the link and ends it with an ellipsis so the link is never cut. onboarding.ts exports capText(text, link, max 320).',
  root='The 320-character check ran on the office wording before the placeholders were filled, so long business or member names could push the text past 320.',
  files='apps/api/src/routes/v1/onboarding.ts; apps/api/test/invite-messages.test.ts.',
  tests='apps/api/test/invite-messages.test.ts: new test keeps the filled text message within 320 characters with the full link at its end when the office wording and names are long; the three earlier tests still pass.',
  commands='scripts/repairs/baseline.sh 5570268 3283373 apps/api/test/invite-messages.test.ts',
  baseline=ev('RR140-baseline.txt'),
  escalation='Code change only. Nothing published, deployed, charged or sent. ' + S09,
  risk='Low. Only the text message wording is shortened, and only when over 320.', rollback='git revert 3283373.',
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
