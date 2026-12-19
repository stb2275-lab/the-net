// RR-162: members working together on an event. A host invites a partner business to a members-only event; the partner accepts and gets
// member-facing links (email, social, other) but no website, embed, link card or print link. A member who registers through the partner's
// link and agrees to the partner following up becomes a lead in the partner's CRM as well as the host's; without that agreement the partner
// gets counts only. The registration form can name the partner from the link.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let partner: M; let m1: M; let m2: M; let ev: string; let pid: string; let token: string;
const n = Math.random().toString(36).slice(2, 7);
const go = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: (payload ?? (method === 'POST' ? {} : undefined)) as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
const leadsIn = async (biz: string, u: M) => (await sys(`select a.body from crm_contacts c join crm_activities a on a.contact_id = c.id where c.business_id = $1 and c.linked_user_id = $2 order by a.created_at`, [biz, u.user.id])).rows.map(r => r.body as string);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, `Pm Host ${n}`); partner = await makeActiveMember(t, admin, `Pm Partner ${n}`);
  m1 = await makeActiveMember(t, admin, `Pm One ${n}`); m2 = await makeActiveMember(t, admin, `Pm Two ${n}`);
  const r = await go(host.user, 'POST', '/v1/events', { organizerBusinessId: host.business.id, kind: 'workshop', title: `Partner Workshop ${n}`, description: 'Together',
    startsAt: inDays(3), endsAt: inDays(3, 20), timeZone: 'America/Chicago', address: '200 Main St, Dallas, TX', guestEligibility: 'members_only', visibility: 'members' });
  expect(r.statusCode, r.body).toBe(201); ev = r.json().id;
  expect((await go(host.user, 'POST', `/v1/events/${ev}/publish`)).statusCode).toBeLessThan(300);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Partner businesses on a members-only event', () => {
  it('the host invites a partner to a members event; the partner accepts and gets member links only', async () => {
    const inv = await go(host.user, 'POST', `/v1/event-partners/events/${ev}`, { businessId: partner.business.id });
    expect(inv.statusCode, inv.body).toBe(201); pid = inv.json().id;
    expect((await go(partner.user, 'POST', `/v1/event-partners/${pid}`, { action: 'approve' })).json().status).toBe('approved');
    const web = await go(partner.user, 'POST', `/v1/event-partners/${pid}/links`, { channel: 'embed' });
    expect(web.statusCode).toBe(400); expect(web.json().error).toBe('members_event_channel');
    const soc = await go(partner.user, 'POST', `/v1/event-partners/${pid}/links`, { channel: 'social' });
    expect(soc.statusCode, soc.body).toBe(201); token = soc.json().token;
    expect((await go(null, 'GET', `/v1/event-partners/embed/${token}`)).statusCode).toBe(404); // no public embed for a members event
    const who = await go(null, 'GET', `/v1/event-partners/link/${token}/partner?eventId=${ev}`);
    expect(who.statusCode, who.body).toBe(200); expect(who.json().partner.name).toBe(`Pm Partner ${n}`);
    expect(who.json().consentText).toContain(`Pm Partner ${n}`);
    expect((await go(null, 'GET', `/v1/event-partners/go/${token}`)).json().eventId).toBe(ev);
  });

  it('a member who agrees becomes a lead for host and partner; one who does not gives the partner counts only', async () => {
    const a = await go(m1.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true, followupConsent: true, partnerFollowupConsent: true, ref: token });
    expect(a.statusCode, a.body).toBe(201); expect(a.json().status).toBe('confirmed');
    const b = await go(m2.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true, followupConsent: true, ref: token });
    expect(b.statusCode, b.body).toBe(201);
    expect((await leadsIn(partner.business.id, m1)).join('|')).toContain(`Registered through your link for Partner Workshop ${n}, hosted by Pm Host ${n}`);
    expect(await leadsIn(partner.business.id, m2)).toEqual([]);
    expect((await leadsIn(host.business.id, m1)).join('|')).toContain(`Registered for Partner Workshop ${n}`);
    expect((await leadsIn(host.business.id, m2)).join('|')).toContain(`Registered for Partner Workshop ${n}`);
    const c = (await sys(`select text_shown from consent_records where user_id = $1 and purpose = $2`, [m1.user.id, 'event-partner:' + ev])).rows;
    expect(c).toHaveLength(1); expect(c[0].text_shown).toContain(`Pm Partner ${n}`);
    const hostView = (await go(host.user, 'GET', `/v1/event-partners/events/${ev}`)).json().partners[0];
    expect(hostView.links[0].registrations).toBe(2);
  });

  it('partner consent without a partner link records nothing', async () => {
    const m3 = await makeActiveMember(t, admin, `Pm Three ${n}`);
    const r = await go(m3.user, 'POST', `/v1/events/${ev}/register`, { policyAccepted: true, partnerFollowupConsent: true });
    expect(r.statusCode, r.body).toBe(201);
    expect((await sys(`select partner_followup_consent from event_registrations where event_id = $1 and user_id = $2`, [ev, m3.user.id])).rows[0].partner_followup_consent).toBe(false);
    expect(await leadsIn(partner.business.id, m3)).toEqual([]);
  });
});
