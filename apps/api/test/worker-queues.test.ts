// RR-64: pg-boss refuses work, schedule and send on a queue that was never created. Queues added after the first release (crm.workflows, reports.monthly,
// spotlight.sync, sponsors.expire and others) were not in QUEUES, so the worker stopped at start and no scheduled job ran. Every name must be created.
// RR-109: settings fall back to the test defaults, since CI sets no DATABASE_URL_OWNER or PUBLIC_WEB_URL.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { QUEUES, startQueue } from '../src/jobs/boss.js';
import { TEST_ENV } from './helpers.js';

const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });

describe('job queues', () => {
  it('creates every queue the worker uses and the API sends to', () => {
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    const used = new Set([...worker.matchAll(/boss\.(?:work|schedule)(?:<[^>]*>)?\('([a-z_.0-9]+)'/g)].map(m => m[1]!));
    for (const f of files(new URL('../src', import.meta.url).pathname)) for (const m of readFileSync(f, 'utf8').matchAll(/jobs\.send\('([a-z_.0-9]+)'/g)) used.add(m[1]!);
    expect(used.size).toBeGreaterThan(8);
    expect([...used].filter(n => !(QUEUES as readonly string[]).includes(n))).toEqual([]);
  });

  it('has every queue in the database after the queue starts', async () => {
    const q = await startQueue(process.env.DATABASE_URL_OWNER ?? TEST_ENV.DATABASE_URL_OWNER);
    try {
      const names = (await q.boss.getQueues()).map((x: any) => x.name);
      for (const n of QUEUES) expect(names).toContain(n);
    } finally { await q.boss.stop({ graceful: false } as any); }
  });
});
