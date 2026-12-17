import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { setAgentCaller, type AgentCall } from '../src/routes/v1/agents.js';
import { twilioSignature, isAdviceRequest } from '../src/routes/v1/voice.js';

// Steven, 15 December 2026: "i will have legal AI agent voice agent that take calls and can answer any question but dont give legal advise".
// The agent answers questions about THE NET and general legal information, declines legal advice with a licensed attorney or human referral,
// keeps a call log and transcript in the admin area, and stays in testing mode with no phone provider bought or switched on.
const TOKEN = 'test-only-signing-token';
let t: TestApp; let admin: User; let member: { user: User; business: { id: string } };
const v = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/voice' + url, headers: u ? u.auth : {}, payload: payload as any });
const calls: AgentCall[] = [];
let aiText = 'An LLC is a limited liability company, a business form set up under state law. Each state has its own filing rules.';

beforeAll(async () => {
  t = await makeApp({ VOICE_MODE: 'test', TWILIO_AUTH_TOKEN: TOKEN });
  admin = await makeAdmin(t);
  member = await makeActiveMember(t, admin, 'Voice Test Co');
});
afterAll(async () => { setAgentCaller(null); await t.app.close(); await t.db.close(); });

describe('legal information voice agent', () => {
  it('is listed among the platform agents', async () => {
    const list = (await t.app.inject({ method: 'GET', url: '/v1/agents', headers: member.user.auth })).json();
    const a = list.agents.find((x: any) => x.key === 'legalinfo');
    expect(a).toBeTruthy();
    expect(a.name).toBe('Legal Information Voice Agent');
    expect(a.role).toMatch(/never gives legal advice/);
    const ctx = (await t.app.inject({ method: 'GET', url: '/v1/agents/legalinfo/context', headers: admin.auth })).json().context;
    expect(ctx).toContain('business network ecosystem');
  });

  it('tells advice requests apart from general questions', () => {
    for (const s of ['Should I sign this lease?', 'Do I have a case against my landlord?', 'Can I sue my contractor?', 'What should I do about my eviction?', 'Will I win?', 'Can I break my lease?', 'Am I allowed to withhold rent?', 'Do I have to pay this bill?', 'What happens if I stop paying my loan?', 'Should I sign this contract with a THE NET member?', 'Can I sue a sponsor who broke our agreement?'])
      expect(isAdviceRequest(s), s).toBe(true);
    for (const s of ['What is an LLC?', 'What does THE NET do?', 'What is the difference between a will and a trust?', 'When is the next event?', 'What is a lease?', 'How does small claims court work in general?', 'Do I have to pay dues to join THE NET?', 'Can I end my membership?', 'What happens at a city council meeting?', 'What is small claims court?', 'How does THE NET verify businesses?', 'Should I renew my membership early?'])
      expect(isAdviceRequest(s), s).toBe(false);
  });

  it('keeps the call log and transcripts for administrators only', async () => {
    expect((await v(member.user, 'POST', '/test-calls', {})).statusCode).toBe(403);
    expect((await v(member.user, 'GET', '/calls')).statusCode).toBe(403);
    expect((await v(null, 'GET', '/calls')).statusCode).toBe(401);
  });

  it('opens with the disclaimer, declines legal advice with a referral, and says it is unavailable while the AI service is off', async () => {
    expect((await t.app.inject({ method: 'PUT', url: '/v1/agents/provider', headers: admin.auth, payload: { enabled: false } })).statusCode).toBe(200);
    const c = await v(admin, 'POST', '/test-calls', { caller: 'Admin test' });
    expect(c.statusCode).toBe(201);
    const id = c.json().call.id;
    expect(c.json().turns[0]).toMatchObject({ speaker: 'agent', flag: 'disclaimer' });
    expect(c.json().turns[0].text).toMatch(/not a lawyer/);
    expect(c.json().turns[0].text).toMatch(/cannot give legal advice/);

    const adv = (await v(admin, 'POST', `/calls/${id}/turns`, { text: 'My landlord kept my deposit. Should I sue him?' })).json();
    expect(adv.flag).toBe('advice_request');
    expect(adv.reply).toMatch(/cannot give legal advice/);
    expect(adv.reply).toMatch(/licensed attorney/);
    expect(adv.reply).toMatch(/person at THE NET/);

    const gen = (await v(admin, 'POST', `/calls/${id}/turns`, { text: 'What is an LLC?' })).json();
    expect(gen.flag).toBe('unavailable');
    expect(gen.reply).toMatch(/person at THE NET can call you back/);

    const end = (await v(admin, 'POST', `/calls/${id}/end`)).json();
    expect(end.call).toMatchObject({ status: 'ended', outcome: 'referred_attorney', adviceDeclined: 1 });
    const log = (await v(admin, 'GET', '/calls')).json().calls;
    expect(log.find((x: any) => x.id === id)).toMatchObject({ channel: 'test', turns: 5 });
    const tr = (await v(admin, 'GET', `/calls/${id}`)).json().turns;
    expect(tr.map((x: any) => x.speaker)).toEqual(['agent', 'caller', 'agent', 'caller', 'agent']);
    expect(tr[1].text).toBe('My landlord kept my deposit. Should I sue him?');
    expect((await v(admin, 'POST', `/calls/${id}/turns`, { text: 'Hello' })).json().error).toBe('call_ended');
  });

  it('answers general questions through the AI service and never speaks a drafted answer that gives advice', async () => {
    setAgentCaller(async (c) => { calls.push(c); return { text: aiText, refused: false, model: c.model, inputTokens: 5, outputTokens: 5 }; });
    expect((await t.app.inject({ method: 'PUT', url: '/v1/agents/provider', headers: admin.auth, payload: { enabled: true, effort: 'low' } })).statusCode).toBe(200);
    // RR-57: the administrator testing the agent in the app gives AI permission first.
    expect((await t.app.inject({ method: 'PUT', url: '/v1/agents/consent', headers: admin.auth, payload: { given: true } })).statusCode).toBe(200);
    const id = (await v(admin, 'POST', '/test-calls', {})).json().call.id;
    const gen = (await v(admin, 'POST', `/calls/${id}/turns`, { text: 'What is an LLC?' })).json();
    expect(gen).toMatchObject({ flag: null, reply: aiText });
    const sys = calls[calls.length - 1]!.system;
    expect(sys).toContain('Legal Information Voice Agent');
    expect(sys).toContain('never legal advice');
    expect(sys).toContain('No legal or tax opinions');

    aiText = 'Based on what you said, I recommend you file a claim in small claims court.';
    const blocked = (await v(admin, 'POST', `/calls/${id}/turns`, { text: 'Tell me about small claims court.' })).json();
    expect(blocked.flag).toBe('advice_blocked');
    expect(blocked.reply).not.toContain('I recommend you file');
    expect(blocked.reply).toMatch(/licensed attorney/);
    const tr = (await v(admin, 'GET', `/calls/${id}`)).json().turns;
    expect(tr.some((x: any) => x.text.includes('I recommend you file'))).toBe(false);

    const human = (await v(admin, 'POST', `/calls/${id}/turns`, { text: 'Can I talk to a real person please' })).json();
    expect(human.flag).toBe('human_requested');
    expect((await v(admin, 'POST', `/calls/${id}/end`)).json().call.outcome).toBe('transferred_human');
    expect((await t.app.inject({ method: 'PUT', url: '/v1/agents/provider', headers: admin.auth, payload: { enabled: false } })).statusCode).toBe(200);
  });

  it('keeps phone answering off until an administrator turns it on, and accepts only signed provider requests', async () => {
    const s = (await v(admin, 'GET', '/settings')).json();
    expect(s).toMatchObject({ enabled: false, provider: 'none' });
    const url = 'http://localhost:4000/v1/voice/twilio/the-net/inbound';
    const body = { CallSid: 'CA' + '1'.repeat(32), From: '+12145550100' };
    const form = new URLSearchParams(body).toString();
    const send = (sig: string) => t.app.inject({ method: 'POST', url: '/v1/voice/twilio/the-net/inbound', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sig }, payload: form });
    expect((await send('wrong')).statusCode).toBe(403);
    const off = await send(twilioSignature(TOKEN, url, body));
    expect(off.statusCode).toBe(200);
    expect(off.body).toContain('<Hangup/>');
    expect((await v(admin, 'PUT', '/settings', { enabled: true, provider: 'twilio', referralText: 'I cannot give legal advice. Please speak with a licensed attorney, or ask for a person at THE NET.' })).statusCode).toBe(200);
    const on = await send(twilioSignature(TOKEN, url, body));
    expect(on.body).toContain('<Gather input="speech"');
    expect(on.body).toContain('not a lawyer');
    const gUrl = 'http://localhost:4000/v1/voice/twilio/the-net/gather';
    const g = { CallSid: body.CallSid, SpeechResult: 'Do I have a case against my employer?' };
    const r = await t.app.inject({ method: 'POST', url: '/v1/voice/twilio/the-net/gather', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': twilioSignature(TOKEN, gUrl, g) }, payload: new URLSearchParams(g).toString() });
    expect(r.body).toContain('Please speak with a licensed attorney');
    const log = (await v(admin, 'GET', '/calls?channel=phone')).json().calls;
    expect(log[0]).toMatchObject({ channel: 'phone', caller: '***0100', adviceDeclined: 1 });
    expect((await v(admin, 'PUT', '/settings', { enabled: false })).statusCode).toBe(200);
  });

  it('refuses to switch phone answering on when no provider is set up on the server', async () => {
    const t2 = await makeApp();
    const r = await t2.app.inject({ method: 'PUT', url: '/v1/voice/settings', headers: admin.auth, payload: { enabled: true, provider: 'twilio' } });
    expect(r.json().error).toBe('voice_provider_not_configured');
    const w = await t2.app.inject({ method: 'POST', url: '/v1/voice/twilio/the-net/inbound', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': 'x' }, payload: 'CallSid=CA1' });
    expect(w.statusCode).toBe(503);
    await t2.app.close(); await t2.db.close();
  });
});
