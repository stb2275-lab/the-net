// RR-76 (S25-0443): the default sales pipeline has a Follow-up required stage before Won and Lost; a deal can be moved there and back,
// and migration 0073 adds the stage to sales pipelines made before it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Follow Up Stage Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Follow-up required stage', () => {
  it('is in a new sales pipeline before won and lost, and a deal moves into it and out again', async () => {
    const base = `/v1/crm/${m.business.id}`;
    const pipe = (await t.app.inject({ method: 'GET', url: `${base}/pipelines`, headers: m.user.auth })).json().pipelines.find((p: any) => p.kind === 'sales');
    expect(pipe.stages.map((s: any) => s.key)).toEqual(['new_lead', 'contacted', 'qualified', 'appointment', 'proposal', 'negotiation', 'follow_up', 'won', 'lost']);
    expect(pipe.stages.find((s: any) => s.key === 'follow_up')).toEqual({ key: 'follow_up', name: 'Follow-up required', probability: 30 });
    const o = (await t.app.inject({ method: 'POST', url: `${base}/opportunities`, headers: m.user.auth, payload: { name: 'Stage test deal', pipelineId: pipe.id } })).json().opportunity;
    const moved = (await t.app.inject({ method: 'PATCH', url: `${base}/opportunities/${o.id}`, headers: m.user.auth, payload: { stage: 'follow_up' } })).json().opportunity;
    expect(moved).toMatchObject({ stage: 'follow_up', status: 'open', probability: 30 });
    expect((await t.app.inject({ method: 'PATCH', url: `${base}/opportunities/${o.id}`, headers: m.user.auth, payload: { stage: 'won' } })).json().opportunity.status).toBe('won');
    // A deal can also start in the stage.
    expect((await t.app.inject({ method: 'POST', url: `${base}/opportunities`, headers: m.user.auth, payload: { name: 'Starts in follow-up', pipelineId: pipe.id, stage: 'follow_up' } })).statusCode).toBe(201);
  });

  it('migration 0073 adds the stage to an older sales pipeline once', async () => {
    const old = [{ key: 'new_lead', name: 'New lead', probability: 10 }, { key: 'proposal', name: 'Proposal', probability: 60 }, { key: 'won', name: 'Won', probability: 100, terminal: 'won' }, { key: 'lost', name: 'Lost', probability: 0, terminal: 'lost' }];
    const other = await makeActiveMember(t, admin, 'Older Pipeline Co');
    const id = (await t.db.system(s => s.query(`insert into crm_pipelines(business_id, kind, name, stages) values ($1,'sales','Sales',$2) returning id`, [other.business.id, JSON.stringify(old)]))).rows[0].id;
    const sql = readFileSync(join(__dirname, '../../../packages/db/migrations/0073_follow_up_stage.up.sql'), 'utf8');
    await t.db.system(s => s.query(sql)); await t.db.system(s => s.query(sql));
    const keys = (await t.db.system(s => s.query(`select jsonb_path_query_array(stages, '$[*].key') k from crm_pipelines where id = $1`, [id]))).rows[0].k;
    expect(keys).toEqual(['new_lead', 'proposal', 'follow_up', 'won', 'lost']);
  });
});
