// RR-57 (mobile app thread, 17 December 2026 14:02 UTC, Apple App Review Guideline 5.1.2(i)): a member gives explicit permission before their data goes to
// the AI provider. One rule for the website and both apps: GET and PUT /v1/agents/consent; chat, tasks, the validator and in-app voice refuse with
// 403 ai_consent_required until it is given; withdrawal stops it at once; each change is kept in the append-only consent history and the audit log.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { setAgentCaller, type AgentCall } from '../src/routes/v1/agents.js';

let t: TestApp; let admin: User; let a: Awaited<ReturnType<typeof makeActiveMember>>;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/agents' + url, headers: u ? u.auth : {}, payload: payload as any });
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const calls: AgentCall[] = [];
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); a = await makeActiveMember(t, admin, 'Consent Alpha');
  setAgentCaller(async (c) => { calls.push(c); return { text: 'Plan drafted.', refused: false, model: c.model, inputTokens: 3, outputTokens: 3 }; });
  expect((await inj(admin, 'PUT', '/provider', { enabled: true, effort: 'low' })).statusCode).toBe(200);
});
afterAll(async () => { await inj(admin, 'PUT', '/provider', { enabled: false }); setAgentCaller(null); await t.app.close(); await t.db.close(); });

describe('AI permission before member data is sent', () => {
  it('names the provider and starts without permission', async () => {
    expect((await inj(null, 'GET', '/consent')).statusCode).toBe(401);
    const c = (await inj(a.user, 'GET', '/consent')).json();
    expect(c).toMatchObject({ given: false, changedAt: null, provider: 'Anthropic', providerOn: true, version: 'ai-assistant-v1' });
    expect(c.text).toMatch(/sent to Anthropic/); expect(c.text).toMatch(/data screen/); expect(c.text).toMatch(/withdraw/);
  });

  it('refuses chat and tasks with nothing sent until permission is given, then runs', async () => {
    const before = calls.length;
    const r = await inj(a.user, 'POST', '/marketing/tasks', { businessId: a.business.id, taskIndex: 0 });
    expect(r.statusCode).toBe(403); expect(r.json().error).toBe('ai_consent_required'); expect(r.json().message).toMatch(/Anthropic/);
    expect((await inj(a.user, 'POST', '/coach/chat', { businessId: a.business.id, message: 'Hello' })).json().error).toBe('ai_consent_required');
    expect(calls.length).toBe(before);
    const g = await inj(a.user, 'PUT', '/consent', { given: true, source: 'ios' });
    expect(g.statusCode).toBe(200); expect(g.json().given).toBe(true);
    const ok = await inj(a.user, 'POST', '/marketing/tasks', { businessId: a.business.id, taskIndex: 0 });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(calls.length).toBe(before + 1);
  });

  it('stops at once when withdrawn, and keeps every change in the consent history and audit log', async () => {
    expect((await inj(a.user, 'PUT', '/consent', { given: true })).statusCode).toBe(200); // no change, no new row
    expect((await inj(a.user, 'PUT', '/consent', { given: false })).json().given).toBe(false);
    const before = calls.length;
    expect((await inj(a.user, 'POST', '/coach/chat', { businessId: a.business.id, message: 'Hello again' })).json().error).toBe('ai_consent_required');
    expect(calls.length).toBe(before);
    const hist = await q(`select granted, source, text_shown from consent_records where user_id = $1 and channel = 'ai_assistant' order by id`, [a.user.id]);
    expect(hist.map(h => [h.granted, h.source])).toEqual([[true, 'ios'], [false, 'web']]);
    expect(hist[0].text_shown).toMatch(/Anthropic/);
    const aud = await q(`select action from audit_log where actor_user_id = $1 and action like 'agents.consent_%' order by id`, [a.user.id]);
    expect(aud.map(x => x.action)).toEqual(['agents.consent_given', 'agents.consent_withdrawn']);
    // The history cannot be rewritten.
    await expect(q(`update consent_records set granted = true where user_id = $1 and channel = 'ai_assistant'`, [a.user.id])).rejects.toThrow();
  });

  it('applies to staff too, and while the provider is off nothing is sent regardless', async () => {
    expect((await inj(admin, 'POST', '/econ/tasks', { taskIndex: 0 })).json().error).toBe('ai_consent_required');
    expect((await inj(admin, 'PUT', '/provider', { enabled: false })).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', '/coach/chat', { message: 'Hi' })).json().error).toBe('agent_unavailable');
    expect((await inj(admin, 'PUT', '/provider', { enabled: true, effort: 'low' })).statusCode).toBe(200);
  });
});
