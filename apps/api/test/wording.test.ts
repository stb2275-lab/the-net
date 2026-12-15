import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// F-07: THE NET is a business network ecosystem. No route, test, page, style or requirement text calls it a club.
// Applied migration files keep their recorded names (renaming one would re-run it); 0021's filename is the only exception.
const ROOT = join(__dirname, '..', '..', '..');
const DIRS = ['apps/api/src', 'apps/api/test', 'apps/web/app', 'apps/web/components', 'apps/web/lib', 'scripts/requirements', 'docs/requirements/traceability-matrix.md', 'docs/requirements/traceability-matrix.csv'];
const SKIP = new Set(['wording.test.ts']);

function files(p: string): string[] {
  const s = statSync(p);
  if (s.isFile()) return [p];
  return readdirSync(p).flatMap(n => n === 'node_modules' || n === '.next' || n === '__pycache__' ? [] : files(join(p, n)));
}

describe('business network ecosystem wording', () => {
  it('no source file, page or requirement row uses the word club', () => {
    const hits = DIRS.flatMap(d => files(join(ROOT, d))).filter(f => !SKIP.has(f.split('/').pop()!) && /\.(ts|tsx|css|mjs|py|md|csv)$/.test(f))
      .filter(f => /club/i.test(readFileSync(f, 'utf8'))).map(f => relative(ROOT, f));
    expect(hits).toEqual([]);
  });
  it('the founding brand preset is named ecosystem in the database', async () => {
    const sql = readFileSync(join(ROOT, 'packages/db/migrations/0026_ecosystem_wording.up.sql'), 'utf8');
    expect(sql).toMatch(/check \(preset in \('ecosystem','spotlight','custom'\)\)/);
  });
});
