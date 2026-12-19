// RR-165 (feature self-explanation audit E-19, E-22, and the verifier's consent note on RR-159/RR-162).
// My ticket: a confirmed member can open their ticket any time; the code is the same each time and is the one the host's scanner
// checks in. After the event: the host thanks the guests who came and sends the short survey, once each, only after the event ends;
// only checked-in guests are told and can answer, once; the host sees counts and comments. Only the member who registered can change
// their own follow-up consent at the database.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let m1: M; let m2: M; let m3: M; let ev: string; let assoc: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const as = (u: User, q: string, p: unknown[] = []) => t.db.tx({ userId: u.id, mfa: false, associationId: assoc }, x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, `Ticket Host ${n}`); m1 = await makeActiveMember(t, admin, `Ticket One ${n}`);
  m2 = await makeActiveMember(t, admin, `Ticket Two ${n}`); m3 = await makeActiveMember(t, admin, `Ticket Three ${n}`);
  assoc = (await sys('select association_id x from businesses where id = $1', [host.business.id])).rows[0].x;
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: `Ticket Workshop ${n}`, description: 'Hands on',
    startsAt: inDays(3), endsAt: inDays(3, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', capacity: 2 });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('My ticket', () => {
  it('a confirmed member sees the same ticket each time and the host checks it in; others get none', async () => {
    const r1 = await go(m1.user, 'POST', `/v1/events/${ev}/register`, { quantity: 1, followupConsent: true, policyAccepted: true });
    expect(r1.statusCode, r1.body).toBeLessThan(300);
    const qr = r1.json().qrToken as string;
    expect((await go(m2.user, 'POST', `/v1/events/${ev}/register`, { quantity: 1, policyAccepted: true })).statusCode).toBeLessThan(300);
    expect((await go(m3.user, 'POST', `/v1/events/${ev}/register`, { quantity: 1, policyAccepted: true })).json().status).toBe('waitlisted');
    const a = await go(m1.user, 'GET', `/v1/events/${ev}/my-ticket`);
    expect(a.statusCode, a.body).toBe(200);
    const tk = a.json().ticket;
    expect(tk.code).toBe(`thenet:ticket:${tk.registrationId}:${qr}`);
    expect(tk.number).toBe(tk.registrationId.slice(0, 8).toUpperCase());
    expect(tk.qrSvg).toContain('<svg');
    expect((await go(m1.user, 'GET', `/v1/events/${ev}/my-ticket`)).json().ticket.code).toBe(tk.code);
    expect((await t.app.inject({ method: 'GET', url: `/v1/events/registrations/${tk.registrationId}/ticket.png?token=${qr}` })).statusCode).toBe(200);
    expect((await go(m3.user, 'GET', `/v1/events/${ev}/my-ticket`)).json()).toMatchObject({ ticket: null, status: 'waitlisted' });
    expect((await go(host.user, 'GET', `/v1/events/${ev}/my-ticket`)).statusCode).toBe(404);
    expect((await go(m2.user, 'POST', `/v1/events/${ev}/check-in`, { code: tk.code })).statusCode).toBe(403);
    const c = await go(host.user, 'POST', `/v1/events/${ev}/check-in`, { code: tk.code });
    expect(c.statusCode, c.body).toBe(200); expect(c.json().alreadyCheckedIn).toBe(false);
    expect((await go(m1.user, 'GET', `/v1/events/${ev}/my-ticket`)).json().ticket.checkedInAt).toEqual(expect.any(String));
  });

  it('a ticket made before this change is moved to the worked-out code the first time it is opened', async () => {
    const reg = (await sys(`select id from event_registrations where event_id = $1 and user_id = $2`, [ev, m2.user.id])).rows[0].id;
    await sys(`update event_registrations set qr_token_hash = encode(sha256('legacy-random-token'::bytea), 'hex') where id = $1`, [reg]);
    const tk = (await go(m2.user, 'GET', `/v1/events/${ev}/my-ticket`)).json().ticket;
    expect(tk.registrationId).toBe(reg);
    const legacy = await go(host.user, 'POST', `/v1/events/${ev}/check-in`, { code: `thenet:ticket:${reg}:legacy-random-token` });
    expect(legacy.statusCode).toBe(400);
    expect((await go(m2.user, 'GET', `/v1/events/${ev}/my-ticket`)).json().ticket.code).toBe(tk.code);
  });
});

describe('After the event', () => {
  it('thank-you and survey open only after the event ends, go once, and only to guests who were checked in', async () => {
    const before = await go(host.user, 'GET', `/v1/events/${ev}/after`);
    expect(before.statusCode, before.body).toBe(200); expect(before.json().ended).toBe(false);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/after/thank-you`, { message: 'Thanks for coming.' })).json().error).toBe('event_not_ended');
    await sys(`update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = $1`, [ev]);
    expect((await go(m1.user, 'GET', `/v1/events/${ev}/after`)).statusCode).toBe(403);
    expect((await go(m1.user, 'POST', `/v1/events/${ev}/after/thank-you`, { message: 'Thanks for coming.' })).statusCode).toBe(403);
    const th = await go(host.user, 'POST', `/v1/events/${ev}/after/thank-you`, { message: 'Thanks for coming, see you next time.' });
    expect(th.statusCode, th.body).toBe(200); expect(th.json().sent).toBe(1);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/after/thank-you`, { message: 'Again.' })).statusCode).toBe(409);
    const notes = async (u: M) => (await sys(`select title, body, link from notifications where user_id = $1 and event_key = 'event.followup' order by created_at`, [u.user.id])).rows;
    expect(await notes(m1)).toEqual([expect.objectContaining({ title: `Thank you for coming to Ticket Workshop ${n}`, body: 'Thanks for coming, see you next time.' })]);
    expect(await notes(m2)).toEqual([]);

    expect((await go(m1.user, 'GET', `/v1/events/${ev}/survey`)).json().survey).toBeNull();
    const sv = await go(host.user, 'POST', `/v1/events/${ev}/after/survey`);
    expect(sv.statusCode, sv.body).toBe(200); expect(sv.json().sent).toBe(1);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/after/survey`)).statusCode).toBe(409);
    expect((await notes(m1))[1]).toMatchObject({ title: `Two quick questions about Ticket Workshop ${n}`, link: `/events/${ev}#survey` });
    const q = (await go(m1.user, 'GET', `/v1/events/${ev}/survey`)).json().survey;
    expect(q.answered).toBe(false); expect(q.questions.map((x: any) => x.id)).toEqual(['useful', 'again', 'comment']);
    expect((await go(m2.user, 'GET', `/v1/events/${ev}/survey`)).json().survey).toBeNull();
    expect((await go(m2.user, 'POST', `/v1/events/${ev}/survey/responses`, { answers: { useful: 1 } })).statusCode).toBe(403);
    const ans = await go(m1.user, 'POST', `/v1/events/${ev}/survey/responses`, { answers: { useful: 4, again: 'Yes', comment: 'Good room, more time for questions.' } });
    expect(ans.statusCode, ans.body).toBe(200);
    expect((await go(m1.user, 'POST', `/v1/events/${ev}/survey/responses`, { answers: { useful: 1 } })).statusCode).toBe(409);
    expect((await go(m1.user, 'GET', `/v1/events/${ev}/survey`)).json().survey.answered).toBe(true);
    const after = (await go(host.user, 'GET', `/v1/events/${ev}/after`)).json();
    expect(after).toMatchObject({ ended: true, came: 1, agreedToFollowUp: 1, thanks: { count: 1, message: 'Thanks for coming, see you next time.' }, survey: { count: 1 },
      results: { responses: 1, averageRating: 4, wouldComeAgain: 1, wouldNotComeAgain: 0, comments: ['Good room, more time for questions.'] } });
  });
});

describe('Follow-up consent at the database', () => {
  it('the host cannot switch on consent for a guest; the guest can change their own', async () => {
    const reg = (await sys(`select id from event_registrations where event_id = $1 and user_id = $2`, [ev, m2.user.id])).rows[0].id;
    await expect(as(host.user, 'update event_registrations set followup_consent = true where id = $1', [reg])).rejects.toThrow(/only the member who registered/);
    await expect(as(host.user, 'update event_registrations set partner_followup_consent = true where id = $1', [reg])).rejects.toThrow(/only the member who registered/);
    expect((await sys('select followup_consent from event_registrations where id = $1', [reg])).rows[0].followup_consent).toBe(false);
    const own = await as(m2.user, 'update event_registrations set followup_consent = false where id = $1', [reg]);
    expect(own.rowCount).toBeLessThanOrEqual(1);
  });
});
