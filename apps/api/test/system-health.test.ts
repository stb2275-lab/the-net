// RR-107 (PROMPT 18 S25-0608): the system health view for administrators with security.manage. It reports the database, the migrations
// applied, every background job queue (a queue whose job waited more than 15 minutes past its start time shows as behind and raises an
// attention line), the outgoing message queue, the audit chain, the emergency controls that are on, and how the outside services are set.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdirSync } from 'node:fs';
import { PgBoss } from 'pg-boss';
import { makeApp, makeAdmin, makeActiveMember, TEST_ENV, type TestApp, type User } from './helpers.js';
import { QUEUES } from '../src/jobs/boss.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let moderator: User; let member: M; let boss: PgBoss;
const n = Math.random().toString(36).slice(2, 8);
const queue = `health-test-${n}`;
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const get = (u: User) => t.app.inject({ method: 'GET', url: '/v1/admin/system-health', headers: u.auth });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); moderator = await makeAdmin(t, 'content_moderator'); member = await makeActiveMember(t, admin, `Health Member ${n}`);
  boss = new PgBoss({ connectionString: TEST_ENV.DATABASE_URL_OWNER, schema: 'pgboss', supervise: false, schedule: false });
  await boss.start(); await boss.createQueue(queue);
});
afterAll(async () => { await boss.stop({ graceful: false }).catch(() => {}); await t.app.close(); await t.db.close(); });

describe('System health view', () => {
  it('members and administrators without security.manage cannot read it', async () => {
    expect((await get(member.user)).statusCode).toBe(403);
    expect((await get(moderator)).statusCode).toBe(403);
  });

  it('reports the database, the latest migration, every job queue, the audit chain, controls and services', async () => {
    const r = await get(admin); expect(r.statusCode, r.body).toBe(200);
    const h = r.json();
    const files = readdirSync(new URL('../../../packages/db/migrations/', import.meta.url)).filter(f => f.endsWith('.up.sql')).map(f => f.replace(/\.up\.sql$/, '')).sort();
    expect(h.database).toMatchObject({ ok: true, version: expect.any(String) });
    expect(h.database.sizeBytes).toBeGreaterThan(0);
    expect(h.migrations).toMatchObject({ applied: files.length, latest: files[files.length - 1] });
    expect(h.jobs.map((j: any) => j.name)).toEqual(expect.arrayContaining([...QUEUES]));
    expect(h.audit).toEqual({ intact: true, firstBadId: null });
    const on = (await sys('select key from platform_controls where enabled order by key')).rows.map(x => x.key);
    expect(h.controlsOn.map((x: any) => x.key)).toEqual(on);
    expect(h.services.map((s: any) => s.key)).toEqual(['payments', 'communications', 'storage', 'malware', 'voice', 'ai', 'indexing']);
    expect(h.services.find((s: any) => s.key === 'payments')).toMatchObject({ mode: 'off', note: 'Off' });
    expect(h.services.find((s: any) => s.key === 'communications')).toMatchObject({ mode: 'outbox_only' });
    expect(JSON.stringify(h)).not.toContain('body_text');
  });

  it('a job waiting more than 15 minutes past its start time shows the queue behind, and failed messages raise attention', async () => {
    const before = (await get(admin)).json();
    expect(before.jobs.find((j: any) => j.name === queue)).toBeUndefined();
    await boss.send(queue, { probe: true });
    await boss.send(queue, { probe: true }, { startAfter: 3600 });
    let h = (await get(admin)).json();
    expect(h.jobs.find((j: any) => j.name === queue)).toMatchObject({ waiting: 2, running: 0, behind: false });
    await sys(`update pgboss.job set created_on = now() - interval '30 minutes', start_after = now() - interval '30 minutes' where name = $1 and start_after <= now()`, [queue]);
    h = (await get(admin)).json();
    const q = h.jobs.find((j: any) => j.name === queue);
    expect(q).toMatchObject({ waiting: 2, behind: true });
    expect(Date.now() - new Date(q.oldestDue).getTime()).toBeGreaterThan(29 * 60000);
    expect(h.status).toBe('attention');
    expect(h.attention).toContain(`Jobs in ${queue} have waited more than 15 minutes; check that the worker is running.`);

    await sys(`insert into outbound_messages(channel, to_address, template_key, body_text, dedupe_key, status) values ('email', 'health@example.org', 'test', 'x', $1, 'failed')`, [`health-${n}`]);
    const after = (await get(admin)).json();
    expect(after.messages.failed).toBe(before.messages.failed + 1);
    expect(after.attention.some((a: string) => /outgoing messages? (has|have) failed or bounced/.test(a))).toBe(true);
    await sys('delete from outbound_messages where dedupe_key = $1', [`health-${n}`]);
    await sys('delete from pgboss.job where name = $1', [queue]);
  });
});
