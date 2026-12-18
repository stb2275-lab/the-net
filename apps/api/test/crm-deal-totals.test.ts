// RR-148: the open deal totals on GET /v1/crm/:biz/opportunities cover every open deal of the pipeline, not only the 500 listed; the weighted
// figure drops each deal's fraction of a cent, the same as the deals tab and the forecast.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>;
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Deal Totals Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Open deal totals', () => {
  it('counts all open deals of the pipeline, past the 500 listed, with each deal cut to whole cents', async () => {
    const crm = `/v1/crm/${m.business.id}`;
    const pipe = (await t.app.inject({ method: 'GET', url: `${crm}/pipelines`, headers: m.user.auth })).json().pipelines[0];
    const st = pipe.stages.find((s: any) => !s.terminal && (333 * s.probability) % 100);
    const one = await t.app.inject({ method: 'POST', url: `${crm}/opportunities`, headers: m.user.auth, payload: { name: 'Cent deal', pipelineId: pipe.id, stage: st.key, valueCents: 333 } });
    expect(one.statusCode, one.body).toBe(201);
    await sys(`insert into crm_opportunities (business_id, pipeline_id, stage_key, name, value_cents, currency, probability, status, created_by)
      select $1, $2, $3, 'Bulk deal ' || g, 333, 'USD', $4, 'open', $5 from generate_series(1, 520) g`, [m.business.id, pipe.id, st.key, st.probability, m.user.id]);
    const r = await t.app.inject({ method: 'GET', url: `${crm}/opportunities?pipelineId=${pipe.id}&status=open`, headers: m.user.auth });
    expect(r.statusCode).toBe(200);
    expect(r.json().opportunities).toHaveLength(500);
    expect(r.json().listLimit).toBe(500);
    expect(r.json().openSummary).toEqual({ deals: 521, valueCents: 521 * 333, weightedCents: 521 * Math.trunc(333 * st.probability / 100) });
    const all = await t.app.inject({ method: 'GET', url: `${crm}/opportunities?pipelineId=${pipe.id}&status=won`, headers: m.user.auth });
    expect(all.json().openSummary.deals).toBe(0);
    expect((await t.app.inject({ method: 'GET', url: `${crm}/opportunities`, headers: admin.auth })).statusCode).toBe(403);
  });
});
