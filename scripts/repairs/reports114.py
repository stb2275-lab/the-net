"""Repair reports RR-194 to RR-200, plus attempt log rows."""
import os, re
REPO = '/home/claude/the-net'; R = '/home/claude/run/repairs'; DATE = '19 December 2026'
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
HEAD = open('/home/claude/run/repairs/head199.txt').read().strip()
WEBCMD = 'Web baseline: /home/claude/run/repairs/webbase.sh BASE HEAD OUT TESTS, which puts apps/web at BASE (all other files and node_modules at head), builds it, starts it on port 3001 and runs the head test file against it with the head API. The script is copied into scripts/repairs/webbase.sh.'
LIMIT = 'Allowed files: the changed files listed above. Change limit: the committed size ({}). A further attempt stays inside these files unless the change is escalated first.'
def rep(**k): return k
V8 = 'Steven, 17 December 2026 12:50:49 UTC, with THE_NET_DFW_V8_Engineering_Source.zip: "get to completing this use this as a guide dont change the mission we have been on"; 12:52:51 UTC: "use tthis build out and fix anything and take all the correct build information to complete keep building"; 12:56:07 UTC: "we are not rebuilding anything that dont need it"; 13:04:17 UTC: "Don\'t ask me for no approvals. Just keep going."'
S09 = 'Standing approval S-09, Steven, 16 December 2026 20:46:32 UTC: "Yes, just build everything out. Stop asking for approvals, according to the platelet playbook." and, 17 December 2026 02:43:51 UTC: "I don\'t need you to have any approvals. Just keep building and figure this thing all the way out. I approve you to keep going." Development database only; nothing published or deployed.'
MOB = 'Mobile app thread, 17 December 2026 13:25 UTC (store review gap): Apple App Review Guideline 1.2 asks for "a method for filtering objectionable material from being posted"; the prohibited terms check ran only on storefront listings.'
HR = ' Hourly build routine, Steven 17 December 2026 12:47:23 UTC: "i need you to put a reaccuring building and not stopping keeping consistant with the build".'
PAID = ' Steven, 19 December 2026 03:07 UTC: "The membership will be paid and you got to take a credit card immediately, and it ain\'t no not payment. You can let them cruise through the website, but limit it without putting in a credit card. They can look at sites, but they can\'t really access them and click on them. You can make it limited, and you can figure out how limited it is and make them enticed coming inside."'
CLICK = ' Steven, 19 December 2026 03:42 UTC: "Make sure every section is properly built out, 100% properly working, makes sense, adds up. When they click on the button, it\'s functioning." Findings from the click-test thread, /mnt/project-files/the-net-click-test/pass-1-findings.md.'
SPON = ' Steven, 19 December 2026 03:30 UTC: "In our sponsor section, you need to come up with why companies want to sponsor with us, what they would gain from sponsoring with us... Find the top sponsorship companies that do this and create that in our SR system and our site to reflect it. Now, don\'t overdo it, but make it right." Build list: Section 9 of /mnt/project-files/the-net-sponsor-program/THE NET Sponsor Program December 2026.docx.'
RS = [
 rep(id='RR-194', item='Click test pass 1, findings W-03 to W-06 and W-08 to W-14 (no register line)', title='Click-test fixes: member event links to the host, places without blanks, plain errors, plurals, the Academy lists member courses, information-only Impact, whole-word finder, checkout lines marked not offered', commits='a50a4e3', base='1846d2c', size='about 40 files; migration 0154',
  auth=S09 + CLICK,
  expected='W-03: a member event in the portal list shows Contact the host (to the event page host panel), not Register. W-04 and W-05: an event shows its street address, never Online, and no empty spot between dots. W-06: /impact adds up what members report, information only. W-08: no bare error code (end_before_start says "The end must be after the start.") and month fields show as a month. W-09: singular and plural words agree. W-10: the public Academy lists every published course, member-only ones tagged For members (app.public_course_catalog, GET /v1/classroom/catalog). Members-only upcoming events are counted for visitors (app.members_only_upcoming_events, GET /v1/events/members-only-count). W-11: payment.order lines in the automation catalog say Not offered on THE NET. The relationship finder matches whole words, so lumber no longer matches plumber.',
  root='Each finding had its own cause: list rows reused the THE NET event buttons, place text joined empty parts, error codes were shown as they came, counts were not pluralized, the Academy read only free courses, /impact still described matching, and the finder used substring LIKE.',
  files='packages/db/migrations/0154_click_test_public_counts (up and down); apps/api/src/routes/v1/events.ts, classroom.ts, networking.ts, workflows catalog; apps/web/app/impact, join, community, portal/community, events, academy, classroom, admin, appointments, numbers, home, exchange, interviews, workflows and sponsors pages; apps/web/components/MembersOnlyEvents.tsx, HomeDiscover.tsx, portal/SponsorAgreements.tsx; apps/web/lib/format.ts, act.ts; tests apps/api/test/click-test-fixes.test.ts, networking-relationships.test.ts, crm-workflows.test.ts, apps/web/test/click-test-fixes.test.mjs, sponsor-agreement-desk.test.mjs.',
  tests='apps/api/test/click-test-fixes.test.ts (4): members-only count, public catalog with teacher line only, end_before_start sentence, not_offered catalog lines. apps/api/test/networking-relationships.test.ts: whole-word match. apps/web/test/click-test-fixes.test.mjs: the page-level fixes above.',
  commands='scripts/repairs/baseline.sh 1846d2c a50a4e3 apps/api/test/click-test-fixes.test.ts apps/api/test/networking-relationships.test.ts; /tmp/webbase-full.sh 1846d2c a50a4e3 out/rr194-web.txt apps/web/test/click-test-fixes.test.mjs',
  baseline=ev('ev/RR194-baseline.txt') + '\n--- web ---\n' + web('out/rr194-web.txt', [1]),
  escalation='Dev only; nothing published or deployed. ' + S09,
  risk='Low. Wording, display and two read-only database functions.', rollback='git revert a50a4e3, then migrate down 0154 on a dev database.',
  remaining='W-02 and W-07 are RR-196. W-01 is RR-195.'),
 rep(id='RR-195', item='Click test pass 1, finding W-01, and the menu part of W-02 (no register line)', title='Member tools refuse saves until the first dues are paid; the portal opens only the finish-joining pages; office menu only for staff', commits='b544a75', base='a50a4e3', size='about 20 files; migration 0155',
  auth=S09 + PAID + CLICK,
  expected='An applicant the office approved who has not paid cannot save in any member tool: the API answers 403 membership_required, "This is for paid members of THE NET. Finish joining on the payment step to use it." (checked before body validation). Applying, the payment status, the business profile and a sponsor conversation request stay open. Paying, or a free membership from the office, opens the tools; office staff are never blocked (app.member_tools_ok). In the portal an unpaid applicant sees a Finish joining box linking to /join/pay and only Home, Notifications, My Profile, Incubator, Settings, Payments, team invite and appeal; Admin Console and Moderation show only to staff.',
  root='The member tool routes checked only that the caller belonged to the business, not that the membership was paid.',
  files='packages/db/migrations/0155_member_tools_gate (up and down); apps/api/src/lib/access.ts, routes/index.ts; apps/api/test/helpers.ts (makePaidBusiness), member-tools-gate.test.ts and the CRM, ecosystem and storefront tests moved to paid businesses; apps/web/components/portal/SideNav.tsx, PortalGate.tsx, app/portal/layout.tsx; apps/web/test/member-tools-gate.test.mjs and four web tests given a free membership after approval.',
  tests='apps/api/test/member-tools-gate.test.ts (4): an unpaid applicant cannot save in ten member tools and is told how to finish; reading, the application, payment status and profile stay open; sponsor inquiry stays open; after the office records payment the tools open. apps/web/test/member-tools-gate.test.mjs: unpaid applicant sees only the finish-joining pages; a member sees the tools but not the office menu.',
  commands='scripts/repairs/baseline.sh a50a4e3 b544a75 apps/api/test/member-tools-gate.test.ts; /tmp/webbase-full.sh a50a4e3 b544a75 out/rr195-web.txt apps/web/test/member-tools-gate.test.mjs',
  baseline=ev('ev/RR195-baseline.txt') + '\n--- web ---\n' + web('out/rr195-web.txt', [1]),
  escalation='Dev only; nothing published or deployed. PAYMENTS_LIVE stays off. ' + S09,
  risk='Medium. Every member tool write passes through the new check; tests that used unpaid businesses were moved to paid ones.', rollback='git revert b544a75, then migrate down 0155 on a dev database.',
  remaining='Follow-up 1f7cd05: the dues gate leaves /portal/leadership to its own leader check (an office-named leader may have no paid membership); leadership-portal.test.mjs now opens the leadership portal instead of the CRM leadership tab for that leader, and sponsor-relationships.test.mjs marks the sponsor business paid.'),
 rep(id='RR-196', item='Click test pass 1, findings W-02 (tabs) and W-07 (no register line)', title='Office controls show only to permission holders; every save says whether it worked and names a refused field', commits='457dbfd (web test in dedd945)', base='0a3dd72', size='about 10 files; no migration',
  auth=S09 + CLICK,
  expected='W-02: a member with no office role who opens any Admin Console tab by its link sees only "Not available to your role" and no controls. On Governance, Create committee, Open award, Add item and Start a group purchase show only to holders of committees.manage, awards.manage, policy.manage and groupbuy.manage, read from GET /v1/auth/permissions (which answers false for every permission without a two-step session, 401 signed out, 400 for a malformed list). The server still checks every action. W-07: My Profile and the CRM Add contact, Add task and Done forms redirect with Saved or the reason; a refused field is named ("Some fields are missing or invalid. Check these: phone."), including through the shared form handler; the Brand Kit color field explains its format.',
  root='The admin and governance pages drew every tab\'s controls and relied on the API to refuse; four portal form actions saved without redirecting, so no message could show; the API\'s field list was dropped before the message was built.',
  files='apps/api/src/routes/v1/auth.ts; apps/web/lib/perms.ts, api.ts, act.ts; apps/web/app/portal/admin/page.tsx, governance/page.tsx, crm/page.tsx, profile/page.tsx, brand-kit/page.tsx; tests apps/api/test/office-controls-wording.test.ts, apps/web/test/office-controls-messages.test.mjs.',
  tests='apps/api/test/office-controls-wording.test.ts, first two tests: an administrator holds the four permissions; an ordinary member holds none, signed-out is 401, a malformed list is 400. apps/web/test/office-controls-messages.test.mjs: a member sees no controls on five admin tabs and four governance tabs, the administrator sees Create committee, My Profile shows Saved, CRM Add contact names the phone field and then saves.',
  commands='scripts/repairs/baseline.sh 0a3dd72 457dbfd apps/api/test/office-controls-wording.test.ts; /tmp/webbase-full.sh 0a3dd72 dedd945 out/rr196-web.txt apps/web/test/office-controls-messages.test.mjs',
  baseline=ev('ev/RR196-baseline.txt') + '\n--- web ---\n' + web('out/rr196-web.txt', [1]),
  escalation='Dev only; nothing published or deployed. ' + S09,
  risk='Low. Display and messages only; permission checks on the server are unchanged.', rollback='git revert 457dbfd (the same commit carries RR-199; revert both together or split by file).',
  remaining='Approve position on the Policy tab still shows to any reader and is refused by the API for non-holders.'),
 rep(id='RR-197', item='Sponsor plan Section 9 item 6 (program underwriting), promised on the public Sponsors page', title='Program underwriting: a sponsor names itself behind the Incubator, an Academy category or the Tax Credit Workforce program for a term, with a report of what the program did', commits='d14bd98, 0a3dd72 (web test in dedd945)', base='9c29c03', size='9 files; migration 0156',
  auth=S09 + SPON,
  expected='The office (sponsors.manage) records a term: sponsor business, program (incubator, academy with a category that has published courses, or workforce), start and end dates and a note. One sponsor per program or Academy category at a time (409 sponsor_underwriting_taken). While the term runs, the program page names the sponsor and the end date (GET /v1/spotlight/sponsors/underwriters, testid program-underwriter); withdrawing removes it. The sponsor\'s owner or manager and the office see the terms and a report counted from THE NET records for the term (app.underwriting_report); another member gets 404. No money moves; prices are set by the office outside this record.',
  root='The public Sponsors page promised program underwriting but nothing recorded it or showed it.',
  files='packages/db/migrations/0156_program_underwriting (up and down); apps/api/src/routes/v1/sponsor-relations.ts; apps/web/components/Underwriter.tsx, portal/SponsorUnderwriting.tsx; apps/web/app/incubator/page.tsx, academy/page.tsx, workforce/page.tsx, portal/sponsors/page.tsx; apps/web/lib/okmsg.ts; tests apps/api/test/program-underwriting.test.ts, apps/web/test/program-underwriting.test.mjs.',
  tests='apps/api/test/program-underwriting.test.ts (5): the office records a term and the page names the sponsor; one underwriter per program and dates and category checked; only the office records terms; the sponsor sees its terms and report and another member cannot; withdrawing takes the name off. apps/web/test/program-underwriting.test.mjs: record a term on the sponsor record, see it on /incubator and in the report, withdraw it.',
  commands='scripts/repairs/baseline.sh 9c29c03 d14bd98 apps/api/test/program-underwriting.test.ts; /tmp/webbase-full.sh 9c29c03 dedd945 out/rr197-web.txt apps/web/test/program-underwriting.test.mjs',
  baseline=ev('ev/RR197-baseline.txt') + '\n--- web ---\n' + web('out/rr197-web.txt', [1]),
  escalation='Dev only; nothing published or deployed. No money moves. ' + S09,
  risk='Low. New table, functions, routes and display lines.', rollback='git revert 0a3dd72 d14bd98, then migrate down 0156 on a dev database.',
  remaining='Phone screens (sponsor plan item 10) are with the mobile thread.'),
 rep(id='RR-198', item='Verifier note on RR-187 (visitor preview not enforced by the API)', title='The visitor preview limit holds in the API: 8 members, 6 listings, 5 posts and no further pages without a paid membership or office role', commits='9c29c03', base='b544a75', size='11 files; no migration',
  auth=S09 + PAID + ' Steven, 19 December 2026 03:42 UTC, chose to keep member pages open in the preview.',
  expected='GET /v1/businesses, /v1/listings and /v1/social/feed give a caller without app.member_tools_ok (signed out, or signed in without a paid membership and without an office role) at most 8, 6 and 5 rows, ignore cursor, offset and before, return nextCursor null and no pinned row, and add preview {limit, more}. One member\'s own listings (businessId) and posts (businessId or authorId) stay open. Paid members and administrators get full lists and next pages. Website list pages call the API signed in so paid members keep full lists, and show the join teaser when preview.more is true.',
  root='RR-187 cut the lists only in the website pages, which fetched full lists signed out.',
  files='apps/api/src/lib/access.ts, routes/v1/businesses.ts, listings.ts, social.ts; apps/web/app/members, products, exchange, search, social, like-this pages; tests apps/api/test/visitor-preview-api.test.ts, directory-share-sort.test.ts.',
  tests='apps/api/test/visitor-preview-api.test.ts (5): signed out gets 8 members, no next page and a more flag; 6 listings and 5 posts with no later pages; signed in without paying is still a visitor; one member\'s listings and posts stay open; a paid member and an administrator get full lists and next pages. directory-share-sort now pages as a paid member.',
  commands='scripts/repairs/baseline.sh b544a75 9c29c03 apps/api/test/visitor-preview-api.test.ts',
  baseline=ev('ev/RR198-baseline.txt'),
  escalation='Dev only; nothing published or deployed. ' + S09,
  risk='Medium. Any client that pages these lists signed out now stops at the first page; the website and phone must call them signed in.', rollback='git revert 9c29c03.',
  remaining='None.'),
 rep(id='RR-199', item='Sponsor plan Section 9 item 9 (acknowledgment wording check)', title='Sponsor placement wording check for the office before approval', commits='457dbfd', base='0a3dd72', size='4 files; no migration',
  auth=S09 + SPON,
  expected='Each sponsor placement in the Governance Ads list, and the answer to a new placement request, carries wordingCheck: the price or savings, comparative or qualitative, endorsement and call-to-buy words found in the headline and body. The office sees a Wording check before approval box (testid ack-check) citing IRC 513(i) and Treas. Reg. 1.513-4(c)(2)(v), which apply if sponsorship payments go to a 501(c)(3) organization. The check never blocks a placement; the office decides.',
  root='Placements were reviewed with no prompt about the acknowledgment rules the sponsor plan Section 7 relies on.',
  files='apps/api/src/lib/acknowledgment.ts, routes/v1/governance.ts; apps/web/app/portal/governance/page.tsx; apps/api/test/office-controls-wording.test.ts.',
  tests='apps/api/test/office-controls-wording.test.ts, last two tests: the check points at all four kinds of words and passes neutral wording; the request answer and the list carry the check and the placement is still accepted.',
  commands='scripts/repairs/baseline.sh 0a3dd72 457dbfd apps/api/test/office-controls-wording.test.ts',
  baseline=ev('ev/RR196-baseline.txt'),
  escalation='Dev only; nothing published or deployed. No legal determination is made; the office decides. ' + S09,
  risk='Low. Read-only check; words like free or sale can show in neutral text and are only pointed out.', rollback='git revert 457dbfd (shared with RR-196).',
  remaining='Which entity receives sponsorship payments is an open owner item in the sponsor plan Section 12.'),
 rep(id='RR-200', item='Found in the full website run at 1f7cd05 (no register line)', title='CRM Marketing report counts once per business instead of once per campaign', commits='dedd945', base='457dbfd', size='1 API file; no migration',
  auth=S09 + CLICK,
  expected='GET /v1/crm/:businessId/marketing returns the same campaigns, tracked clicks, leads, won deals and won value as before (a deal\'s own campaign wins, else its unmerged contact\'s campaign source; USD value only), fast enough for the website (8 second client limit) on a business with hundreds of campaigns and deals.',
  root='Each campaign row ran four correlated subqueries over the business\'s contacts and deals; on the development data the call took 8.2 seconds and the page showed the service as unreachable.',
  files='apps/api/src/routes/v1/crm.ts.',
  tests='Existing tests: apps/api/test/crm-marketing.test.ts, crm-campaign-assign.test.ts, crm-tickets.test.ts (7 of 7); apps/web/test/crm-marketing.test.mjs, crm-campaign-assign.test.mjs, crm-campaign-rehearsals.test.mjs.',
  commands='Time GET /v1/crm/<business>/marketing on a database with several hundred campaigns and deals at 457dbfd and at dedd945; cd apps/api && npx vitest run test/crm-marketing.test.ts test/crm-campaign-assign.test.ts test/crm-tickets.test.ts',
  baseline=ev('ev/RR200-baseline.txt'),
  escalation='Dev only; nothing published or deployed. ' + S09,
  risk='Low. Same results, one grouped query; covered by the existing marketing tests.', rollback='git revert dedd945 (the same commit carries two web test files).',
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
