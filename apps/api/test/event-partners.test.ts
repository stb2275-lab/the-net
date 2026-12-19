// E-09 Add to My Site (MBP 11 acceptance: publish one approved workshop on the group calendar and two business websites. A guest using both
// links occupies one seat. A date change reaches both embeds. Cancellation stops scheduled posts and leaves a visible notice on the event page.)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, register, type TestApp, type User } from './helpers.js';
import { normalizeOrigin } from '../src/routes/v1/event-partners.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let host: M; let pa: M; let pb: M; let outsider: M; let visitor: User;
let ev = ''; let partA = ''; let partB = ''; let tokA = ''; let tokB = ''; let tokA2 = '';
const ep = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/event-partners' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });
const evr = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/events' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  host = await makeNetworkHost(t, admin, 'Site Host Workshop Co');
  pa = await makeActiveMember(t, admin, 'Site Partner Alpha');
  pb = await makeActiveMember(t, admin, 'Site Partner Beta');
  outsider = await makeActiveMember(t, admin, 'Site Outsider');
  visitor = await register(t, 'Site Visitor');
  const r = await evr(host.user, 'POST', '', { organizerBusinessId: host.business.id, kind: 'workshop', title: 'Pricing Workshop', description: 'Set prices that hold.', startsAt: inDays(10), endsAt: inDays(10, 20),
    timeZone: 'America/Chicago', address: '200 Elm St, Dallas, TX', capacity: 2, visibility: 'public', guestEligibility: 'public' });
  ev = r.json().id;
  await evr(host.user, 'POST', `/${ev}/publish`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Add to My Site', () => {
  it('validates embed origins', () => {
    expect(normalizeOrigin('https://www.Alpha.example.com/')).toBe('https://www.alpha.example.com');
    expect(normalizeOrigin('https://alpha.example.com:8443')).toBe('https://alpha.example.com:8443');
    for (const bad of ['http://alpha.example.com', 'https://alpha.example.com/events', 'https://user:pw@alpha.example.com', 'javascript:alert(1)', 'https://localhost', 'alpha.example.com']) expect(normalizeOrigin(bad)).toBeNull();
  });

  it('only the host invites, and only member businesses in standing; partners approve for themselves', async () => {
    expect((await ep(pa.user, 'POST', `/events/${ev}`, { businessId: pb.business.id })).statusCode).toBe(404);
    expect((await ep(host.user, 'POST', `/events/${ev}`, { businessId: host.business.id })).statusCode).toBe(400);
    partA = (await ep(host.user, 'POST', `/events/${ev}`, { businessId: pa.business.id })).json().id;
    partB = (await ep(host.user, 'POST', `/events/${ev}`, { businessId: pb.business.id })).json().id;
    expect((await ep(host.user, 'POST', `/events/${ev}`, { businessId: pa.business.id })).statusCode).toBe(409);
    expect((await ep(pa.user, 'POST', `/${partA}/links`, { channel: 'website' })).statusCode).toBe(400);
    expect((await ep(outsider.user, 'POST', `/${partA}`, { action: 'approve' })).statusCode).toBe(404);
    expect((await ep(host.user, 'POST', `/${partA}`, { action: 'approve' })).statusCode).toBe(403);
    const ap = await ep(pa.user, 'POST', `/${partA}`, { action: 'approve' });
    expect(ap.json().status).toBe('approved');
    expect((await ep(pb.user, 'POST', `/${partB}`, { action: 'approve' })).json().status).toBe('approved');
    const n = (await t.db.system(s => s.query(`select count(*)::int n from notifications where event_key = 'event.partner' and user_id = $1`, [pa.user.id]))).rows[0].n;
    expect(n).toBeGreaterThanOrEqual(1);
    // RR-150: the host's notice opens the event's manage view, where the partner panel is.
    const hostLinks = (await t.db.system(s => s.query(`select link from notifications where event_key = 'event.partner' and user_id = $1 and title like 'A partner accepted%'`, [host.user.id]))).rows.map(r => r.link);
    expect(hostLinks.length).toBeGreaterThanOrEqual(1);
    expect(new Set(hostLinks)).toEqual(new Set([`/portal/events?id=${ev}`]));
  });

  it('gives each partner and channel a distinct link to the same event, and stores only https origins', async () => {
    tokA = (await ep(pa.user, 'POST', `/${partA}/links`, { channel: 'embed' })).json().token;
    tokA2 = (await ep(pa.user, 'POST', `/${partA}/links`, { channel: 'email' })).json().token;
    tokB = (await ep(pb.user, 'POST', `/${partB}/links`, { channel: 'embed' })).json().token;
    expect(new Set([tokA, tokA2, tokB]).size).toBe(3);
    expect((await ep(pa.user, 'POST', `/${partA}/links`, { channel: 'embed' })).json().token).toBe(tokA);
    expect((await ep(pb.user, 'POST', `/${partA}/links`, { channel: 'social' })).statusCode).toBe(404);
    expect((await ep(pa.user, 'PUT', `/${partA}/origins`, { origins: ['https://alpha.example.com/page'] })).statusCode).toBe(400);
    expect((await ep(pa.user, 'PUT', `/${partA}/origins`, { origins: ['https://alpha.example.com', 'https://ALPHA.example.com/'] })).json().allowedOrigins).toEqual(['https://alpha.example.com']);
  });

  it('exposes public fields only and no embed before the administrator approves', async () => {
    const pending = (await t.db.system(s => s.query(`select status from events where id = $1`, [ev]))).rows[0].status;
    expect(pending).toBe('pending_approval');
    expect((await ep(null, 'GET', `/embed/${tokA}`)).statusCode).toBe(404);
    await evr(admin, 'POST', `/${ev}/review`, { decision: 'approve', reason: 'Approved workshop' });
    const body = (await ep(null, 'GET', `/embed/${tokA}`)).body;
    expect(JSON.parse(body).event.status).toBe('published');
    const a = (await ep(null, 'GET', `/embed/${tokA}`)).json(); const b = (await ep(null, 'GET', `/embed/${tokB}`)).json();
    expect(a.event.id).toBe(ev); expect(b.event.id).toBe(ev);
    expect(a.allowedOrigins).toEqual(['https://alpha.example.com']); expect(b.allowedOrigins).toEqual([]);
    expect(a.partner.name).toBe('Site Partner Alpha');
    expect(a.event.calendarUrl).toMatch(/\/v1\/events\/[0-9a-f-]{36}\/calendar\.ics$/);
    for (const k of ['virtualUrl', 'guest_email', 'guestEmail', 'user_id', 'registrations', 'createdBy']) expect(body).not.toContain(k);
    expect((await ep(null, 'GET', '/embed/AAAAAAAAAAAAAAAA')).statusCode).toBe(404);
    // The event also stays on the group calendar.
    expect((await evr(null, 'GET', '?limit=100')).json().events.map((e: any) => e.id)).toContain(ev);
  });

  it('a guest using both partner links holds one seat on the one registration list', async () => {
    const go = (await ep(null, 'GET', `/go/${tokA}`)).json();
    expect(go.url).toMatch(new RegExp(`/events/${ev}\\?ref=${tokA}$`));
    await ep(null, 'GET', `/go/${tokB}`);
    const g1 = (await evr(null, 'POST', `/${ev}/register-guest`, { name: 'Robin Guest', email: 'robin.guest@example.org', policyAccepted: true, ref: tokA })).json();
    const g2 = (await evr(null, 'POST', `/${ev}/register-guest`, { name: 'Robin Guest', email: 'Robin.Guest@example.org', policyAccepted: true, ref: tokB })).json();
    expect(g1.status).toBe('confirmed'); expect(g2.alreadyRegistered).toBe(true); expect(g2.registrationId).toBe(g1.registrationId);
    const seats = (await t.db.system(s => s.query(`select app.event_seats_used($1) n, (select count(*)::int from event_registrations where event_id = $1) c`, [ev]))).rows[0];
    expect(seats).toEqual({ n: 1, c: 1 });
    // A member registering through partner B's link fills the last seat; the next guest is waitlisted (capacity 2).
    const m = (await evr(visitor, 'POST', `/${ev}/register`, { policyAccepted: true, ref: tokB })).json();
    expect(m.status).toBe('confirmed');
    expect((await evr(visitor, 'POST', `/${ev}/register`, { policyAccepted: true, ref: tokA })).json().alreadyRegistered).toBe(true);
    const w = (await evr(null, 'POST', `/${ev}/register-guest`, { name: 'Lee Guest', email: 'lee.guest@example.org', policyAccepted: true, ref: tokA2 })).json();
    expect(w.status).toBe('waitlisted');
    expect((await ep(null, 'GET', `/embed/${tokA}`)).json().event.full).toBe(true);
    const host1 = (await ep(host.user, 'GET', `/events/${ev}`)).json();
    const byTok = Object.fromEntries(host1.partners.flatMap((p: any) => p.links.map((l: any) => [l.token, l])));
    expect(byTok[tokA]).toMatchObject({ clicks: 1, registrations: 1 });
    expect(byTok[tokB]).toMatchObject({ clicks: 1, registrations: 1 });
    expect(byTok[tokA2]).toMatchObject({ registrations: 1 });
    // A partner sees its own link counts, never the other partner's rows or anyone's registrations.
    const mine = (await ep(pb.user, 'GET', `/mine?businessId=${pb.business.id}`)).json().partners;
    expect(mine).toHaveLength(1); expect(mine[0].links.map((l: any) => l.token)).toEqual([tokB]);
    const assoc = (await t.db.system(s => s.query('select association_id a from event_partners limit 1'))).rows[0].a;
    const seen = (await t.db.tx({ userId: pb.user.id, mfa: false, associationId: assoc }, s => s.query(`select (select count(*) from event_partners)::int p, (select count(*) from event_partner_links)::int l, (select count(*) from event_registrations where event_id = '${ev}')::int r`))).rows[0];
    expect(seen).toEqual({ p: 1, l: 1, r: 0 });
  });

  it('a date change reaches both embeds', async () => {
    const newStart = inDays(14), newEnd = inDays(14, 20);
    expect((await evr(host.user, 'PATCH', `/${ev}`, { startsAt: newStart, endsAt: newEnd })).statusCode).toBe(200);
    for (const tok of [tokA, tokB]) expect(new Date((await ep(null, 'GET', `/embed/${tok}`)).json().event.startsAt).toISOString()).toBe(newStart);
    // The edit changed only the dates; visibility and guest eligibility stay as the host set them.
    expect((await t.db.system(s => s.query('select visibility, guest_eligibility, description from events where id = $1', [ev]))).rows[0]).toEqual({ visibility: 'public', guest_eligibility: 'public', description: 'Set prices that hold.' });
  });

  it('removing a partner stops its embed and links', async () => {
    expect((await ep(pa.user, 'POST', `/${partB}`, { action: 'remove' })).statusCode).toBe(404);
    expect((await ep(host.user, 'POST', `/${partB}`, { action: 'remove' })).json().status).toBe('removed');
    expect((await ep(null, 'GET', `/embed/${tokB}`)).statusCode).toBe(404);
    expect((await ep(null, 'GET', `/go/${tokB}`)).statusCode).toBe(404);
    expect((await ep(null, 'GET', `/embed/${tokA}`)).statusCode).toBe(200);
  });

  it('cancellation stops scheduled posts and leaves a visible notice on the event page and the embed', async () => {
    const at = new Date(Date.now() + 3 * 864e5).toISOString();
    const post = await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: pa.user.auth, payload: { businessId: pa.business.id, kind: 'event', body: 'Join us at the Pricing Workshop', eventId: ev, action: 'schedule', scheduledAt: at, visibility: 'public' } });
    expect(post.statusCode).toBe(201);
    const pid = post.json().id ?? post.json().post?.id;
    expect((await evr(host.user, 'POST', `/${ev}/cancel`, { reason: 'Venue flooded; we will reschedule.' })).statusCode).toBe(200);
    const p = (await t.db.system(s => s.query('select status, scheduled_at from posts where id = $1', [pid]))).rows[0];
    expect(p).toEqual({ status: 'draft', scheduled_at: null });
    const page = (await evr(null, 'GET', `/${ev}`)).json().event;
    expect(page).toMatchObject({ status: 'canceled', canceledReason: 'Venue flooded; we will reschedule.' });
    const em = (await ep(null, 'GET', `/embed/${tokA}`)).json().event;
    expect(em).toMatchObject({ status: 'canceled', canceledReason: 'Venue flooded; we will reschedule.' });
    expect((await evr(null, 'POST', `/${ev}/register-guest`, { name: 'Late Guest', email: 'late.guest@example.org', policyAccepted: true, ref: tokA })).statusCode).toBe(404);
  });
});
