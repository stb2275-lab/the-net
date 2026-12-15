import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { parse as parseQs } from 'node:querystring';
import { z } from 'zod';
import { ApiError, bad, notFound, forbidden } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { audit } from '../../lib/audit.js';
import { buildContext, loadAgent, provider, systemFor } from './agents.js';
import type { Tx } from '../../db.js';

// Legal information voice agent. It takes calls and answers questions about THE NET and general legal information.
// It never gives legal advice. A request for advice is declined in plain words with a licensed attorney referral or a person at THE NET.
// Phone answering stays off: VOICE_MODE has only off and test, and no phone provider is bought or connected by this code.

const AGENT = 'legalinfo';
export const DEFAULT_GREETING = 'Thank you for calling THE NET. I am an AI assistant, not a lawyer. I can answer questions about THE NET and share general legal information, but I cannot give legal advice. This call is transcribed for our records. How can I help you today?';
export const DEFAULT_REFERRAL = 'I cannot give legal advice about your situation. For advice, please speak with a licensed attorney. I can also take your name and number so a person at THE NET can call you back.';
const UNAVAILABLE = 'The answering service is not available right now. I can take your name and number so a person at THE NET can call you back.';

// A caller asking how the law applies to their own facts, what they should do, or for a lawyer's work. General questions such as "what is an LLC" are not on this list.
const ADVICE_PATTERNS: RegExp[] = [
  /\bshould i\b/i, /\bshould we\b/i, /\bdo i have a (case|claim)\b/i, /\b(can|could) i sue\b/i, /\b(can|could) (they|he|she|my \w+) sue me\b/i,
  /\bwhat (are|would be) my (chances|rights|options)\b/i, /\bwill i (win|lose|go to jail|get)\b/i, /\bhow much (can|could|will|would) i (get|recover|owe)\b/i,
  /\b(is it|would it be) legal for me\b/i, /\bam i (liable|responsible|allowed|in trouble)\b/i, /\bwhat (should|do) i do\b/i, /\bwhat would you do\b/i,
  /\b(advise|advice for) me\b/i, /\bgive me (legal )?advice\b/i, /\byour (legal )?(advice|opinion)\b/i, /\b(represent|defend) me\b/i,
  /\b(draft|write|review) my (contract|will|lease|agreement|letter|response|answer)\b/i, /\bmy (case|lawsuit|divorce|custody|eviction|arrest|ticket|claim)\b/i,
  /\b(sign|signing) (this|the|my) (contract|lease|agreement)\b/i, /\bhow do i (get out of|break|beat|fight) (my|this|the)\b/i,
  /\b(can|could|may) (i|we) (legally )?(break|end|cancel|terminate|void|get out of|stop paying|withhold|evict|fire|refuse)\b/i, /\b(am i|are we) (able|allowed|required|obligated) to\b/i,
  /\b(do|does) (i|we|my \w+) have to (pay|move|sign|leave|show up|go to court)\b/i, /\bwhat happens (to me )?if i\b/i,
];
// Wording in a drafted answer that tells the caller what to do about their own matter. Such an answer is never spoken; the decline is spoken instead.
const ADVICE_IN_REPLY: RegExp[] = [
  /\byou should (sue|file|sign|not sign|settle|plead|refuse|stop paying|withhold|countersue)\b/i, /\bi (recommend|advise|suggest) (that )?you\b/i,
  /\bin your (case|situation),? you (should|must|need to)\b/i, /\byou (have|don't have|do not have) a (strong |good |valid )?(case|claim)\b/i,
  /\byou (will|would) (likely |probably )?(win|lose)\b/i, /\bmy (legal )?advice\b/i,
];
const HUMAN_PATTERN = /\b(speak|talk|connect|transfer|put me through)\b.{0,30}\b(human|person|someone|somebody|representative|operator|staff|agent)\b|\b(real|live) person\b/i;

// Questions about THE NET itself (membership, dues, events, services) are answered, even when worded like "can I end" or "do I have to pay".
// They stay declined when they also raise a personal legal matter such as a lease, contract, lawsuit or employer dispute.
const ABOUT_NET = /\b(the net|thenet|membership|member(ship)? (fee|fees|plan|plans|type|types|dues)|dues|join|joining|sign up|renew|renewal|my account|my profile|event|events|sponsor|sponsors|spotlight|referral program|chapter)\b/i;
const LEGAL_TOPIC = /\b(lease|landlord|tenant|rent|evict|eviction|contract|agreement|lawsuit|sue|suing|court|judge|attorney|lawyer|divorce|custody|will|estate|employer|employee|fired|wage|injury|accident|police|arrest|criminal|tax|irs|debt|loan|bankruptcy|copyright|trademark|patent|liable|liability|damages|settlement)\b/i;
export const isAdviceRequest = (s: string) => ADVICE_PATTERNS.some(r => r.test(s)) && !(ABOUT_NET.test(s) && !LEGAL_TOPIC.test(s));
export const replyGivesAdvice = (s: string) => ADVICE_IN_REPLY.some(r => r.test(s));

type Settings = { enabled: boolean; provider: 'none' | 'twilio'; greeting: string; referralText: string; humanContact: string | null };
async function settings(t: Tx): Promise<Settings> {
  const s = (await t.query('select * from voice_settings where association_id = app.cur_assoc()')).rows[0];
  return { enabled: !!s?.enabled, provider: s?.provider ?? 'none', greeting: s?.greeting || DEFAULT_GREETING, referralText: s?.referral_text || DEFAULT_REFERRAL, humanContact: s?.human_contact ?? null };
}
async function addTurn(t: Tx, callId: string, speaker: 'caller' | 'agent', body: string, flag: string | null, ai = false) {
  const n = Number((await t.query('select coalesce(max(n),0)+1 n from voice_call_turns where call_id = $1', [callId])).rows[0].n);
  await t.query('insert into voice_call_turns(association_id, call_id, n, speaker, body, flag, ai) values (app.cur_assoc(),$1,$2,$3,$4,$5,$6)', [callId, n, speaker, body.slice(0, 6000), flag, ai]);
}

/** One caller turn in, one agent turn out. Used by test calls and by the phone webhook. */
export async function respond(t: Tx, callId: string, text: string, log: { warn: (o: object, m: string) => void }): Promise<{ say: string; flag: string | null }> {
  const s = await settings(t);
  const said = text.trim().slice(0, 2000);
  if (HUMAN_PATTERN.test(said)) {
    await addTurn(t, callId, 'caller', said, 'human_requested');
    await t.query('update voice_calls set human_requested = true where id = $1', [callId]);
    const say = s.humanContact ? `I will make sure a person follows up with you. You can also reach THE NET at ${s.humanContact}.` : 'I will make sure a person at THE NET follows up with you. Please say your name and the best number to reach you.';
    await addTurn(t, callId, 'agent', say, 'human_requested');
    return { say, flag: 'human_requested' };
  }
  if (isAdviceRequest(said)) {
    await addTurn(t, callId, 'caller', said, 'advice_request');
    await t.query('update voice_calls set advice_declined = advice_declined + 1 where id = $1', [callId]);
    await addTurn(t, callId, 'agent', s.referralText, 'advice_request');
    return { say: s.referralText, flag: 'advice_request' };
  }
  await addTurn(t, callId, 'caller', said, null);
  let p;
  try { await loadAgent(t, AGENT); p = await provider(t); }
  catch (e) {
    if (!(e instanceof ApiError)) throw e;
    await addTurn(t, callId, 'agent', UNAVAILABLE, 'unavailable');
    return { say: UNAVAILABLE, flag: 'unavailable' };
  }
  const a = (await import('../../lib/agents-data.js')).AGENTS.find(x => x.key === AGENT)!;
  const ctx = await buildContext(t, a, '', null);
  const brand = (await t.query('select name from associations where id = app.cur_assoc()')).rows[0]?.name ?? 'THE NET';
  const history = (await t.query('select speaker, body from voice_call_turns where call_id = $1 and flag is distinct from $2 order by n', [callId, 'disclaimer'])).rows;
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const h of history) {
    const role = h.speaker === 'caller' ? 'user' : 'assistant';
    if (messages.length && messages[messages.length - 1]!.role === role) messages[messages.length - 1]!.content += '\n' + h.body; else messages.push({ role, content: h.body });
  }
  if (messages[0]?.role === 'assistant') messages.shift();
  const system = systemFor(a, brand, '', ctx) + `\nThis is a phone call. Answer in two to four short spoken sentences with no lists or links read aloud. You give general legal information only and never legal advice. If the caller asks what they should do, whether they have a case, or how the law applies to their own facts, say: "${s.referralText}"`;
  let text2 = '';
  try { const r = await p.call({ system, messages, model: p.model, effort: 'low', web: false }); text2 = r.refused ? '' : r.text.trim(); }
  catch (e: any) { log.warn({ err: e?.message }, 'voice agent call failed'); }
  if (!text2) { await addTurn(t, callId, 'agent', UNAVAILABLE, 'unavailable'); return { say: UNAVAILABLE, flag: 'unavailable' }; }
  if (replyGivesAdvice(text2)) {
    await t.query('update voice_calls set advice_declined = advice_declined + 1 where id = $1', [callId]);
    await addTurn(t, callId, 'agent', s.referralText, 'advice_blocked', true);
    return { say: s.referralText, flag: 'advice_blocked' };
  }
  await addTurn(t, callId, 'agent', text2, null, true);
  return { say: text2, flag: null };
}

async function endCall(t: Tx, callId: string) {
  await t.query(`update voice_calls c set status = 'ended', ended_at = coalesce(ended_at, now()), outcome = case
      when c.human_requested then 'transferred_human'
      when c.advice_declined > 0 then 'referred_attorney'
      when exists (select 1 from voice_call_turns x where x.call_id = c.id and x.flag = 'unavailable') and not exists (select 1 from voice_call_turns x where x.call_id = c.id and x.ai) then 'agent_unavailable'
      else 'answered' end where id = $1`, [callId]);
}
const callView = (c: any) => ({ id: c.id, channel: c.channel, caller: c.caller, status: c.status, outcome: c.outcome, adviceDeclined: c.advice_declined, humanRequested: c.human_requested, startedAt: c.started_at, endedAt: c.ended_at });
const turnsOf = async (t: Tx, id: string) => (await t.query('select n, speaker, body, flag, ai, created_at from voice_call_turns where call_id = $1 order by n', [id])).rows
  .map(x => ({ n: x.n, speaker: x.speaker, text: x.body, flag: x.flag, ai: x.ai, at: x.created_at }));

// ---------------------------------------------------------------- Twilio request signature (HMAC-SHA1 of the full URL plus sorted POST fields, base64)
export function twilioSignature(token: string, url: string, params: Record<string, string>) {
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join('');
  return createHmac('sha1', token).update(data, 'utf8').digest('base64');
}
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const gather = (say: string, action: string) => `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" action="${xml(action)}" method="POST" speechTimeout="auto"><Say>${xml(say)}</Say></Gather><Say>${xml('Thank you for calling. Goodbye.')}</Say></Response>`;
const hangup = (say: string) => `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${xml(say)}</Say><Hangup/></Response>`;

export const voiceRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    try { const o = parseQs(body as string); const out: Record<string, string> = {}; for (const [k, v] of Object.entries(o)) out[k] = Array.isArray(v) ? v.join(',') : String(v ?? ''); done(null, out); }
    catch (e) { done(e as Error, undefined); }
  });

  // ---------------------------------------------------------------- administration
  app.get('/settings', { schema: { tags: ['voice'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'agents.read_logs');
      const s = await settings(t);
      return { ...s, defaults: { greeting: DEFAULT_GREETING, referralText: DEFAULT_REFERRAL }, voiceMode: app.cfg.VOICE_MODE, providerConfigured: !!app.cfg.TWILIO_AUTH_TOKEN,
        note: s.enabled && app.cfg.VOICE_MODE === 'test' && app.cfg.TWILIO_AUTH_TOKEN ? 'Phone answering is on in test mode.' : 'Phone answering is off. No phone provider is connected. Test calls in the admin area work without one.' };
    });
  });
  app.put('/settings', { schema: { tags: ['voice'], body: z.object({ enabled: z.boolean(), provider: z.enum(['none', 'twilio']).default('none'), greeting: z.string().trim().max(1200).optional(),
    referralText: z.string().trim().max(800).optional(), humanContact: z.string().trim().max(300).optional() }) } }, async (req) => {
    const u = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'agents.manage');
      if (b.enabled && (b.provider !== 'twilio' || app.cfg.VOICE_MODE !== 'test' || !app.cfg.TWILIO_AUTH_TOKEN))
        throw bad('voice_provider_not_configured', 'Phone answering needs a phone provider in test mode, set up by the platform owner in the server settings. Nothing was turned on.');
      await t.query(`insert into voice_settings(association_id, enabled, provider, greeting, referral_text, human_contact, updated_by) values (app.cur_assoc(),$1,$2,$3,$4,$5,$6)
        on conflict (association_id) do update set enabled = excluded.enabled, provider = excluded.provider, greeting = excluded.greeting, referral_text = excluded.referral_text,
        human_contact = excluded.human_contact, updated_by = excluded.updated_by, updated_at = now()`, [b.enabled, b.provider, b.greeting || null, b.referralText || null, b.humanContact || null, u.userId]);
      await audit(t, { actor: u.userId, action: b.enabled ? 'voice.enabled' : 'voice.settings_saved', targetType: 'association', detail: { provider: b.provider } });
      return { ok: true };
    });
  });
  // A test call from the admin area. Typed lines stand in for speech; nothing reaches a phone network.
  app.post('/test-calls', { schema: { tags: ['voice'], body: z.object({ caller: z.string().trim().max(40).optional() }).default({}) } }, async (req, reply) => {
    const u = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'agents.manage');
      const s = await settings(t);
      const c = (await t.query(`insert into voice_calls(association_id, channel, caller, started_by) values (app.cur_assoc(),'test',$1,$2) returning *`, [req.body?.caller || 'Test call', u.userId])).rows[0];
      await addTurn(t, c.id, 'agent', s.greeting, 'disclaimer');
      return { call: callView(c), turns: await turnsOf(t, c.id) };
    });
    return reply.code(201).send(out);
  });
  app.post('/calls/:id/turns', { schema: { tags: ['voice'], params: z.object({ id: z.string().uuid() }), body: z.object({ text: z.string().trim().min(1).max(2000) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'agents.manage');
      const c = (await t.query(`select * from voice_calls where id = $1`, [req.params.id])).rows[0];
      if (!c) throw notFound('call');
      if (c.channel !== 'test') throw forbidden('phone_call', 'Phone call transcripts cannot be added to from here.');
      if (c.status !== 'open') throw bad('call_ended');
      const r = await respond(t, c.id, req.body.text, app.log);
      return { reply: r.say, flag: r.flag, turns: await turnsOf(t, c.id) };
    });
  });
  app.post('/calls/:id/end', { schema: { tags: ['voice'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'agents.manage');
      const c = (await t.query(`select id, channel from voice_calls where id = $1`, [req.params.id])).rows[0];
      if (!c) throw notFound('call');
      await endCall(t, c.id);
      return { call: callView((await t.query('select * from voice_calls where id = $1', [c.id])).rows[0]) };
    });
  });
  app.get('/calls', { schema: { tags: ['voice'], querystring: z.object({ outcome: z.string().optional(), channel: z.enum(['test', 'phone']).optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'agents.read_logs');
      const r = await t.query(`select c.*, (select count(*)::int from voice_call_turns x where x.call_id = c.id) turns from voice_calls c where ($1::text is null or c.outcome = $1) and ($2::text is null or c.channel = $2) order by c.started_at desc limit 200`,
        [req.query.outcome ?? null, req.query.channel ?? null]);
      return { calls: r.rows.map(c => ({ ...callView(c), turns: c.turns })) };
    });
  });
  app.get('/calls/:id', { schema: { tags: ['voice'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'agents.read_logs');
      const c = (await t.query('select * from voice_calls where id = $1', [req.params.id])).rows[0];
      if (!c) throw notFound('call');
      return { call: callView(c), turns: await turnsOf(t, c.id) };
    });
  });

  // ---------------------------------------------------------------- phone provider webhook (Twilio), test mode only
  const phoneOn = () => app.cfg.VOICE_MODE === 'test' && !!app.cfg.TWILIO_AUTH_TOKEN;
  async function verified(req: any, path: string) {
    if (!phoneOn()) throw new ApiError(503, 'voice_off', 'Phone answering is off.');
    const params = (req.body ?? {}) as Record<string, string>;
    const url = app.cfg.API_PUBLIC_URL.replace(/\/$/, '') + path;
    const sig = String(req.headers['x-twilio-signature'] ?? '');
    const want = twilioSignature(app.cfg.TWILIO_AUTH_TOKEN!, url, params);
    if (!sig || sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) throw forbidden('bad_signature');
    return params;
  }
  async function inAssoc<T>(slug: string, fn: (t: Tx) => Promise<T>) {
    return app.db.system(async t => {
      const a = (await t.query(`select id from associations where slug = $1 and status = 'active'`, [slug])).rows[0];
      if (!a) throw notFound('association');
      await t.query(`select set_config('app.association_id', $1, true)`, [a.id]);
      return fn(t);
    });
  }
  const slugParam = z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/) });
  app.post('/twilio/:slug/inbound', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { tags: ['voice'], params: slugParam } }, async (req, reply) => {
    const p = await verified(req, `/v1/voice/twilio/${req.params.slug}/inbound`);
    const xmlOut = await inAssoc(req.params.slug, async t => {
      const s = await settings(t);
      if (!s.enabled || s.provider !== 'twilio') return hangup(UNAVAILABLE);
      const sid = String(p.CallSid ?? '').slice(0, 64);
      if (!sid) throw bad('call_sid_required');
      const caller = String(p.From ?? '').replace(/[^\d+]/g, '').slice(0, 40);
      const c = (await t.query(`insert into voice_calls(association_id, channel, provider_call_id, caller) values (app.cur_assoc(),'phone',$1,$2)
        on conflict (association_id, provider_call_id) do update set caller = voice_calls.caller returning *`, [sid, caller ? '***' + caller.slice(-4) : null])).rows[0];
      if (!(await t.query('select 1 from voice_call_turns where call_id = $1', [c.id])).rowCount) await addTurn(t, c.id, 'agent', s.greeting, 'disclaimer');
      return gather(s.greeting, `${app.cfg.API_PUBLIC_URL.replace(/\/$/, '')}/v1/voice/twilio/${req.params.slug}/gather`);
    });
    return reply.type('text/xml').send(xmlOut);
  });
  app.post('/twilio/:slug/gather', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags: ['voice'], params: slugParam } }, async (req, reply) => {
    const p = await verified(req, `/v1/voice/twilio/${req.params.slug}/gather`);
    const xmlOut = await inAssoc(req.params.slug, async t => {
      const s = await settings(t);
      const c = (await t.query(`select * from voice_calls where provider_call_id = $1 and channel = 'phone'`, [String(p.CallSid ?? '')])).rows[0];
      if (!c || !s.enabled) return hangup(UNAVAILABLE);
      const heard = String(p.SpeechResult ?? '').trim();
      if (!heard) return gather('I did not catch that. Please say your question again.', `${app.cfg.API_PUBLIC_URL.replace(/\/$/, '')}/v1/voice/twilio/${req.params.slug}/gather`);
      const r = await respond(t, c.id, heard, app.log);
      return gather(r.say, `${app.cfg.API_PUBLIC_URL.replace(/\/$/, '')}/v1/voice/twilio/${req.params.slug}/gather`);
    });
    return reply.type('text/xml').send(xmlOut);
  });
  app.post('/twilio/:slug/status', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags: ['voice'], params: slugParam } }, async (req, reply) => {
    const p = await verified(req, `/v1/voice/twilio/${req.params.slug}/status`);
    await inAssoc(req.params.slug, async t => {
      const c = (await t.query(`select id from voice_calls where provider_call_id = $1 and channel = 'phone'`, [String(p.CallSid ?? '')])).rows[0];
      if (c && ['completed', 'busy', 'failed', 'no-answer', 'canceled'].includes(String(p.CallStatus))) await endCall(t, c.id);
    });
    return reply.code(204).send();
  });
};
