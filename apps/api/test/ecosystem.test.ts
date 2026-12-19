import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';
import { contrast, brandProblems, PRESETS } from '../src/routes/v1/ecosystem.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let outsider: User;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/ecosystem' + url, headers: u ? u.auth : {}, payload: payload as any });
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Alpha Roofing');
  b = await makeActiveMember(t, admin, 'Beta Insurance');
  c = await makeActiveMember(t, admin, 'Gamma Plumbing');
  outsider = await register(t, 'Not A Member');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('contact page', () => {
  it('anyone can send a message, it needs consent, and only staff can read it', async () => {
    const body = { name: 'Pat Visitor', email: 'pat@example.com', topic: 'membership', message: 'I would like to learn about joining.', consentReply: true };
    expect((await inj(null, 'POST', '/contact', body)).statusCode).toBe(201);
    expect((await inj(null, 'POST', '/contact', { ...body, consentReply: false })).statusCode).toBe(400);
    expect((await inj(a.user, 'GET', '/contact')).statusCode).toBe(403);
    const list = (await inj(admin, 'GET', '/contact')).json().messages;
    const m = list.find((x: any) => x.email === 'pat@example.com');
    expect(m.topic).toBe('membership');
    expect((await inj(admin, 'POST', `/contact/${m.id}`, { status: 'handled', staffNote: 'Called back' })).statusCode).toBe(200);
    expect((await inj(admin, 'GET', '/contact?status=handled')).json().messages.some((x: any) => x.id === m.id)).toBe(true);
  });
});

describe('saved items and introductions', () => {
  it('saves a business and lists it with its name', async () => {
    expect((await inj(a.user, 'POST', '/saved', { kind: 'business', refId: b.business.id })).json().saved).toBe(true);
    const s = (await inj(a.user, 'GET', '/saved')).json();
    expect(s.items[0]).toMatchObject({ kind: 'business', title: 'Beta Insurance' });
    expect((await inj(b.user, 'GET', '/saved')).json().items.length).toBe(0);
    await inj(a.user, 'POST', '/saved', { kind: 'business', refId: b.business.id, saved: false });
    expect((await inj(a.user, 'GET', '/saved')).json().items.length).toBe(0);
  });
  it('a connector introduces, the target accepts, and outsiders see nothing', async () => {
    const r = await inj(a.user, 'POST', '/intros', { businessId: a.business.id, targetBusinessId: b.business.id, connectorBusinessId: c.business.id, reason: 'We share commercial roofing clients.' });
    expect(r.statusCode).toBe(201);
    const id = r.json().id;
    expect((await inj(a.user, 'POST', '/intros', { businessId: a.business.id, targetBusinessId: b.business.id, reason: 'Asking a second time here.' })).json().error).toBe('intro_open');
    expect((await inj(b.user, 'POST', `/intros/${id}`, { action: 'accept' })).json().error).toBe('intro_not_introduced');
    expect((await inj(a.user, 'POST', `/intros/${id}`, { action: 'introduce' })).statusCode).toBe(403);
    const cv = (await inj(c.user, 'GET', `/intros?businessId=${c.business.id}`)).json();
    expect(cv.toIntroduce.map((x: any) => x.id)).toContain(id);
    expect((await inj(c.user, 'POST', `/intros/${id}`, { action: 'introduce', note: 'You two should talk.' })).statusCode).toBe(200);
    expect((await inj(b.user, 'POST', `/intros/${id}`, { action: 'accept' })).statusCode).toBe(200);
    const av = (await inj(a.user, 'GET', `/intros?businessId=${a.business.id}`)).json();
    expect(av.sent[0]).toMatchObject({ id, status: 'accepted' });
    expect([403, 404]).toContain((await inj(outsider, 'POST', `/intros/${id}`, { action: 'withdraw' })).statusCode); // a non-member outsider is refused at the member tools gate (W-01)
  });
});

describe('storefront inquiries', () => {
  it('inquiries need consent, bookings are for services in the future, and owners cannot inquire about their own listing', async () => {
    const l = await t.app.inject({ method: 'POST', url: '/v1/listings', headers: a.user.auth, payload: { kind: 'service', name: 'Roof inspection', category: 'Roofing',
      description: 'Full drone and hands-on roof inspection with a written report.', pricingMode: 'fixed', priceCents: 25000, primaryAction: 'request_quote', businessId: a.business.id } });
    const lid = l.json().id;
    await t.app.inject({ method: 'POST', url: `/v1/listings/${lid}/publish`, headers: a.user.auth, payload: { publish: true } });
    const base = { kind: 'inquiry', message: 'Do you inspect flat roofs?', consent: true };
    expect((await inj(b.user, 'POST', `/listings/${lid}/inquiries`, { ...base, consent: false })).statusCode).toBe(400);
    expect((await inj(a.user, 'POST', `/listings/${lid}/inquiries`, base)).json().error).toBe('own_listing');
    expect((await inj(b.user, 'POST', `/listings/${lid}/inquiries`, { ...base, kind: 'booking', preferredAt: new Date(Date.now() - 864e5).toISOString() })).json().error).toBe('booking_time_future');
    const ok = await inj(b.user, 'POST', `/listings/${lid}/inquiries`, { ...base, kind: 'booking', preferredAt: inDays(5), fromBusinessId: b.business.id });
    expect(ok.statusCode).toBe(201);
    const recv = (await inj(a.user, 'GET', `/inquiries?businessId=${a.business.id}`)).json().received;
    expect(recv[0]).toMatchObject({ kind: 'booking', status: 'new' });
    expect((await inj(c.user, 'GET', `/inquiries?businessId=${a.business.id}`)).statusCode).toBe(403);
    expect((await inj(a.user, 'POST', `/inquiries/${ok.json().id}`, { action: 'book', reply: 'See you Tuesday.' })).statusCode).toBe(200);
    expect((await inj(b.user, 'GET', '/inquiries')).json().sent[0]).toMatchObject({ status: 'booked', sellerReply: 'See you Tuesday.' });
  });
});

describe('whiteboards and bids', () => {
  it('a business board is private to its team; notes move between lanes', async () => {
    const w = await inj(a.user, 'POST', '/whiteboards', { businessId: a.business.id, title: 'Spring campaign' });
    expect(w.statusCode).toBe(201);
    const n = await inj(a.user, 'POST', `/whiteboards/${w.json().id}/notes`, { body: 'Ribbon cutting on the 12th', color: 'gold' });
    expect(n.statusCode).toBe(201);
    expect((await inj(a.user, 'POST', `/whiteboards/notes/${n.json().id}`, { lane: 'doing' })).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', `/whiteboards/${w.json().id}`)).json().notes[0]).toMatchObject({ lane: 'doing', color: 'gold' });
    expect((await inj(b.user, 'GET', `/whiteboards/${w.json().id}`)).statusCode).toBe(404);
    expect((await inj(b.user, 'POST', `/whiteboards/${w.json().id}/notes`, { body: 'Not mine' })).statusCode).toBe(404);
  });
  it('tracks a bid with its checklist and needs an award amount to mark it awarded', async () => {
    const r = await inj(a.user, 'POST', '/bids', { businessId: a.business.id, title: 'Roof replacement, Station 4', agency: 'City of Dallas', level: 'city', dueAt: inDays(20) });
    expect(r.statusCode).toBe(201);
    const list = (await inj(a.user, 'GET', `/bids?businessId=${a.business.id}`)).json();
    expect(list.bids[0].checklist.length).toBe(list.checklistItems.length);
    expect((await inj(a.user, 'POST', `/bids/${r.json().id}`, { status: 'awarded' })).json().error).toBe('award_value_required');
    expect((await inj(a.user, 'POST', `/bids/${r.json().id}`, { status: 'submitted', done: [list.checklistItems[0]] })).statusCode).toBe(200);
    const after = (await inj(a.user, 'GET', `/bids?businessId=${a.business.id}`)).json().bids[0];
    expect(after.status).toBe('submitted'); expect(after.checklist[0].done).toBe(true);
    expect((await inj(b.user, 'GET', `/bids?businessId=${a.business.id}`)).statusCode).toBe(403);
  });
});

describe('reports, calendar and reminders', () => {
  it('industry report counts live records and is for members only', async () => {
    const r = (await inj(a.user, 'GET', '/industry-report')).json();
    expect(Array.isArray(r.industries)).toBe(true);
    expect((await inj(outsider, 'GET', '/industry-report')).statusCode).toBe(403);
  });
  it('publishing calendar lists the business posts and events for the month', async () => {
    const at = new Date(Date.now() + 2 * 864e5);
    await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: a.user.auth, payload: { kind: 'announcement', body: 'Open house next week', businessId: a.business.id, action: 'schedule', scheduledAt: at.toISOString() } });
    const month = at.toISOString().slice(0, 7);
    const r = (await inj(a.user, 'GET', `/publishing?businessId=${a.business.id}&month=${month}`)).json();
    expect(r.items.some((x: any) => x.type === 'post' && x.status === 'scheduled')).toBe(true);
  });
  it('hosts remind people who have not answered, once a day', async () => {
    const e = await t.app.inject({ method: 'POST', url: '/v1/events', headers: a.user.auth, payload: { organizerBusinessId: a.business.id, kind: 'networking', title: 'Rooftop Mixer',
      description: 'Meet members', startsAt: inDays(9), endsAt: inDays(9, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' } });
    const id = e.json().id;
    await t.app.inject({ method: 'POST', url: `/v1/events/${id}/publish`, headers: a.user.auth });
    await t.app.inject({ method: 'POST', url: `/v1/events/${id}/invites`, headers: a.user.auth, payload: { audience: 'network' } });
    expect((await inj(b.user, 'POST', `/events/${id}/remind`)).statusCode).toBe(403);
    const r = await inj(a.user, 'POST', `/events/${id}/remind`);
    expect(r.statusCode).toBe(200);
    expect(r.json().reminded).toBeGreaterThan(0);
    expect((await inj(a.user, 'POST', `/events/${id}/remind`)).json().error).toBe('reminder_too_soon');
  });
});

describe('white label, chapters and partners', () => {
  it('both presets pass contrast checks and a low contrast custom brand is refused', () => {
    expect(brandProblems(PRESETS.ecosystem.colors)).toEqual([]);
    expect(brandProblems(PRESETS.spotlight.colors)).toEqual([]);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 0);
  });
  it('saves versions, makes one live, rolls back, and members cannot change it', async () => {
    expect((await inj(a.user, 'POST', '/branding/versions', { preset: 'spotlight' })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', '/branding/versions', { preset: 'custom', colors: { light: '#eeeeee', ink: '#dddddd' } })).json().error).toBe('brand_contrast');
    const v1 = (await inj(admin, 'POST', '/branding/versions', { preset: 'ecosystem' })).json();
    const v2 = (await inj(admin, 'POST', '/branding/versions', { preset: 'spotlight' })).json();
    await inj(admin, 'POST', `/branding/versions/${v2.id}/live`);
    expect((await inj(null, 'GET', '/branding')).json().brand).toMatchObject({ preset: 'spotlight', version: v2.version });
    await inj(admin, 'POST', `/branding/versions/${v1.id}/live`);
    expect((await inj(null, 'GET', '/branding')).json().brand).toMatchObject({ preset: 'ecosystem', version: v1.version });
    await inj(admin, 'POST', '/branding/reset');
    expect((await inj(null, 'GET', '/branding')).json().brand.live).toBe(false);
  });
  it('staff create a chapter and member businesses join it', async () => {
    expect((await inj(a.user, 'POST', '/chapters', { name: 'Fort Worth' })).statusCode).toBe(403);
    const ch = await inj(admin, 'POST', '/chapters', { name: 'Fort Worth', city: 'Fort Worth', region: 'TX', meets: 'Second Tuesday, 7:30 AM' });
    expect(ch.statusCode).toBe(201);
    expect((await inj(a.user, 'POST', `/chapters/${ch.json().id}/membership`, { businessId: a.business.id, join: true })).statusCode).toBe(200);
    const list = (await inj(a.user, 'GET', `/chapters?businessId=${a.business.id}`)).json().chapters;
    expect(list.find((x: any) => x.name === 'Fort Worth')).toMatchObject({ members: 1, joined: true });
  });
  it('partnership proposals need another active association', async () => {
    expect((await inj(admin, 'POST', '/partnerships', { toSlug: 'the-net', scope: ['events'] })).json().error).toBe('same_association');
    expect((await inj(admin, 'POST', '/partnerships', { toSlug: 'no-such-network', scope: ['events'] })).statusCode).toBe(404);
    expect((await inj(a.user, 'POST', '/partnerships', { toSlug: 'no-such-network', scope: ['events'] })).statusCode).toBe(403);
  });
});
