// RR-159 (C21-0204): attendance goes into the host's CRM. Checking in a registrant who agreed to follow-up adds "Attended <event> on <date>"
// to that person's contact in the host business's CRM (the contact made at registration). No consent, no record; checking in twice adds
// one; the host's own people are skipped.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let m1: M; let m2: M; let ev: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const acts = async (user: string) => (await sys(`select a.body from crm_activities a join crm_contacts c on c.id = a.contact_id where c.business_id = $1 and c.linked_user_id = $2 order by a.occurred_at`, [host.business.id, user])).rows.map(r => r.body);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, `Att Host ${n}`); m1 = await makeActiveMember(t, admin, `Att One ${n}`); m2 = await makeActiveMember(t, admin, `Att Two ${n}`);
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'networking', title: `Att Mixer ${n}`, description: 'Meet members',
    startsAt: inDays(4), endsAt: inDays(4, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Attendance in the CRM', () => {
  it('a checked-in registrant who agreed to follow-up gets an attended record on their CRM contact, once', async () => {
    const r = (await go(m1.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true, followupConsent: true })).json();
    expect(await acts(m1.user.id)).toEqual([expect.stringMatching(/^Registered for Att Mixer/)]);
    const code = `thenet:ticket:${r.registrationId}:${r.qrToken}`;
    const c = await go(host.user, 'POST', `/v1/events/${ev}/check-in`, { code });
    expect(c.statusCode, c.body).toBe(200);
    expect((await go(host.user, 'POST', `/v1/events/${ev}/check-in`, { code })).json().alreadyCheckedIn).toBe(true);
    const a = await acts(m1.user.id);
    expect(a).toHaveLength(2);
    expect(a[1]).toMatch(new RegExp(`^Attended Att Mixer ${n} on [A-Z][a-z]+ \\d{1,2}, \\d{4}$`));
    const contact = (await sys(`select id from crm_contacts where business_id = $1 and linked_user_id = $2`, [host.business.id, m1.user.id])).rows;
    expect(contact).toHaveLength(1);
    const view = await go(host.user, 'GET', `/v1/crm/${host.business.id}/contacts/${contact[0].id}`);
    expect(view.statusCode, view.body).toBe(200);
    expect(JSON.stringify(view.json())).toContain(`Attended Att Mixer ${n}`);
  });

  it('no follow-up consent means no CRM record; the host\'s own people are skipped', async () => {
    const r = (await go(m2.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true })).json();
    expect((await go(host.user, 'POST', `/v1/events/${ev}/check-in`, { code: `thenet:ticket:${r.registrationId}:${r.qrToken}` })).statusCode).toBe(200);
    expect(await acts(m2.user.id)).toEqual([]);
    await sys(`insert into event_registrations(event_id, user_id, status, quantity, followup_consent) values ($1,$2,'confirmed',1,true)`, [ev, host.user.id]);
    await sys(`update event_registrations set checked_in_at = now() where event_id = $1 and user_id = $2`, [ev, host.user.id]);
    expect(await acts(host.user.id)).toEqual([]);
  });
});
