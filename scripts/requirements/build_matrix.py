"""Writes docs/requirements/traceability-matrix.md and .csv from matrix_data.py."""
import csv, os, sys, collections
sys.path.insert(0, os.path.dirname(__file__))
from matrix_data import ROWS
from audit_updates import UPDATES
_ix = {r[0]: i for i, r in enumerate(ROWS)}
missing = [k for k in UPDATES if k not in _ix]
if missing: sys.exit('audit update for unknown id ' + ', '.join(missing))
ROWS = list(ROWS)
for k, (st, code, tests, notes) in UPDATES.items():
    r = list(ROWS[_ix[k]]); r[4] = st
    if code: r[6] = code
    r[7] = tests; r[8] = notes; ROWS[_ix[k]] = tuple(r)
root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
out = os.path.join(root, 'docs', 'requirements'); os.makedirs(out, exist_ok=True)
ids = [r[0] for r in ROWS]
dup = [i for i, n in collections.Counter(ids).items() if n > 1]
if dup: sys.exit('duplicate ids ' + ', '.join(dup))
for r in ROWS:
    if r[4] == 'BUILT' and r[3] <= 2 and not r[7] and 'Release rule' not in r[8] and 'scheduled task' not in r[6] and 'config' not in r[6] and 'scripts/' not in r[6] and '.env' not in r[6]:
        print('warning: BUILT without test evidence', r[0])
# Requirements are never dropped: refuse to write a matrix with fewer IDs than the last one.
prev = os.path.join(out, 'traceability-matrix.csv')
if os.path.exists(prev):
    old = {r[0] for r in list(csv.reader(open(prev)))[1:]}
    lost = sorted(old - set(ids))
    if lost: sys.exit('requirements missing from matrix_data.py: ' + ', '.join(lost))
H = ['ID', 'Source', 'Requirement', 'Phase', 'Status', 'Database', 'API or code', 'Tests', 'Notes']
with open(os.path.join(out, 'traceability-matrix.csv'), 'w', newline='') as f:
    w = csv.writer(f); w.writerow(H); w.writerows(ROWS)
cnt = collections.Counter(r[4] for r in ROWS)
esc = lambda s: str(s).replace('|', '/').replace('\n', ' ')
lines = ['# THE NET requirements traceability matrix', '',
 'Generated from scripts/requirements/matrix_data.py. Edit the data file, then run `python3 scripts/requirements/build_matrix.py`.', '',
 'Sources: EIE Economic Impact Engine spec, S25 Complete AI Development Prompts, C21 community and education spec, MBP Master Build Prompts v4, GA Grant Writing Agent v4.0, LP Spotlight Network Website Layout Plan, CH requests in the project chat, AR features already working in THE NET member app, GHL GoHighLevel workflow triggers and actions (help articles 155000002292 and 155000002294), GHL-S GoHighLevel triggers from the growthable.io secondary list.', '',
 'BUILT means implemented and covered by an automated test that ran and passed. PARTIAL, PLANNED and EXTERNAL rows say what is missing.', '',
 f'Totals: {len(ROWS)} requirements. ' + ', '.join(f'{k} {cnt[k]}' for k in ['BUILT', 'PARTIAL', 'PLANNED', 'EXTERNAL']) + '.', '',
 '| ' + ' | '.join(H) + ' |', '|' + '---|' * len(H)]
for r in ROWS: lines.append('| ' + ' | '.join(esc(x) for x in r) + ' |')
open(os.path.join(out, 'traceability-matrix.md'), 'w').write('\n'.join(lines) + '\n')
print(len(ROWS), dict(cnt))
