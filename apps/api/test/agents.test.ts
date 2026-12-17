import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { setAgentCaller, type AgentCall } from '../src/routes/v1/agents.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/agents' + url, headers: u ? u.auth : {}, payload: payload as any });
const calls: AgentCall[] = [];

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Alpha Agents');
});
afterAll(async () => { setAgentCaller(null); await t.app.close(); await t.db.close(); });

describe('AI agents', () => {
  it('lists the member agents and keeps administrator agents out of member view', async () => {
    const m = (await inj(a.user, 'GET', '/')).json();
    expect(m.agents).toHaveLength(26);
    expect(m.provider).toMatchObject({ enabled: false });
    expect((await inj(admin, 'GET', '/')).json().agents).toHaveLength(30);
    expect((await inj(a.user, 'GET', '/econ/context')).statusCode).toBe(403);
  });
  it('builds every agent context from data the caller can see', async () => {
    for (const k of (await inj(admin, 'GET', '/')).json().agents.map((x: any) => x.key)) {
      const r = await inj(admin, 'GET', `/${k}/context`);
      expect(r.statusCode, k + ' ' + r.body).toBe(200);
    }
    const ctx = (await inj(a.user, 'GET', `/match/context?businessId=${a.business.id}`)).json().context;
    expect(ctx).toContain('Name: Alpha Agents');
  });
  it('sends nothing while the provider is off', async () => {
    const r = await inj(a.user, 'POST', '/marketing/tasks', { businessId: a.business.id, taskIndex: 0 });
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('agent_unavailable');
    expect((await inj(admin, 'PUT', '/provider', { enabled: true })).json().error).toBe('no_provider_key');
    expect((await inj(a.user, 'GET', '/runs')).json().runs).toHaveLength(0);
  });
  it('runs drafts, keeps chat, lets the validator check other agents only, and needs a person to approve', async () => {
    setAgentCaller(async (c) => {
      calls.push(c);
      const last = c.messages[c.messages.length - 1]!.content;
      return { text: last.startsWith('Check this draft') ? 'No unsupported claims found.\nRESULT: PASS' : 'Draft plan for the month.', refused: false, model: c.model, inputTokens: 10, outputTokens: 5 };
    });
    expect((await inj(admin, 'PUT', '/provider', { enabled: true, effort: 'low' })).statusCode).toBe(200);
    // RR-57: each person gives AI permission before anything about them is sent.
    for (const u of [a.user, admin]) expect((await inj(u, 'PUT', '/consent', { given: true })).statusCode).toBe(200);
    const task = (await inj(a.user, 'POST', '/marketing/tasks', { businessId: a.business.id, taskIndex: 0 })).json();
    expect(task).toMatchObject({ status: 'draft', output: 'Draft plan for the month.' });
    expect(calls[0]!.system).toContain('AUTHORIZED DATA START');
    expect(calls[0]!.system).toContain('You cannot send messages');
    expect(calls[0]!.effort).toBe('low');
    await inj(a.user, 'POST', '/coach/chat', { businessId: a.business.id, message: 'What should I learn first' });
    await inj(a.user, 'POST', '/coach/chat', { businessId: a.business.id, message: 'And after that' });
    expect(calls[2]!.messages).toHaveLength(3);
    expect((await inj(a.user, 'GET', '/coach/chat')).json().messages).toHaveLength(4);
    expect((await inj(a.user, 'POST', `/runs/${task.runId}/validate`)).json().result).toBe('pass');
    const runs = (await inj(a.user, 'GET', '/runs')).json().runs;
    expect(runs.find((r: any) => r.id === task.runId).validation.result).toBe('pass');
    const vrun = (await t.db.system(s => s.query(`select id from agent_runs where kind = 'validation' limit 1`))).rows[0].id;
    expect((await inj(a.user, 'POST', `/runs/${vrun}/validate`)).json().error).toBe('self_check');
    expect((await inj(a.user, 'POST', '/validator/tasks', { taskIndex: 0 })).json().error).toBe('validator_has_no_tasks');
    expect((await inj(a.user, 'POST', `/runs/${task.runId}/review`, { decision: 'approved' })).statusCode).toBe(200);
  });
  it('an administrator can turn a single agent off', async () => {
    await inj(admin, 'PUT', '/social/enabled', { enabled: false });
    expect((await inj(a.user, 'POST', '/social/tasks', { taskIndex: 0 })).json().error).toBe('agent_off');
  });
});
