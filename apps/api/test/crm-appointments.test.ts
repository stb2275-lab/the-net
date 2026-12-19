// RR-114 (C21-0286, 0292, 0299, 0301, 0302; matching member app R-119): CRM appointments and the member record on a contact linked to a
// member. A new appointment cannot be in the past; length is 5 to 480 minutes; the video link must be https. A scheduled appointment can be
// edited or marked held, no-show or canceled, and then stays closed. Every change goes on the contact's timeline. The calendar file uses
// America/Chicago time. The member record shows only what the business owner can already see.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let contact: string; let plain: string;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const crm = () => `/v1/crm/${a.business.id}`;
const future = '2031-07-04T19:30:00.000Z';
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Appt Alpha ${n}`); b = await makeActiveMember(t, admin, `Appt Beta ${n}`); c = await makeActiveMember(t, admin, `Appt Gamma ${n}`);
  const mk = async (body: any) => { const r = (await go(a.user, 'POST', `${crm()}/contacts`, body)).json(); return (r.contact?.id ?? r.id) as string; };
  contact = await mk({ firstName: 'Bea', lastName: 'Member', email: `bea-${n}@example.org` });
  plain = await mk({ firstName: 'Paul', lastName: 'Plain' });
  await sys('update crm_contacts set linked_user_id = $2, linked_business_id = $3 where id = $1', [contact, b.user.id, b.business.id]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM appointments', () => {
  it('refuses a past time, a length outside 5 to 480 minutes and a non-https video link; makes one and logs it', async () => {
    const base = { contactId: contact, title: 'Kitchen walk-through', durationMin: 45, mode: 'video', videoUrl: 'https://meet.example.org/bea' };
    const past = await go(a.user, 'POST', `${crm()}/appointments`, { ...base, startsAt: new Date(Date.now() - 60000).toISOString() });
    expect(past.statusCode).toBe(400); expect(past.json().error).toBe('appointment_in_past');
    expect((await go(a.user, 'POST', `${crm()}/appointments`, { ...base, startsAt: future, durationMin: 4 })).statusCode).toBe(400);
    expect((await go(a.user, 'POST', `${crm()}/appointments`, { ...base, startsAt: future, durationMin: 481 })).statusCode).toBe(400);
    expect((await go(a.user, 'POST', `${crm()}/appointments`, { ...base, startsAt: future, videoUrl: 'http://meet.example.org/bea' })).statusCode).toBe(400);
    expect((await go(a.user, 'POST', `${crm()}/appointments`, { ...base, startsAt: future, mode: 'zoom' })).statusCode).toBe(400);
    expect((await go(b.user, 'POST', `${crm()}/appointments`, { ...base, startsAt: future })).statusCode).toBe(403);
    const r = await go(a.user, 'POST', `${crm()}/appointments`, { ...base, startsAt: future, notes: 'Bring the tile samples' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ contactId: contact, title: 'Kitchen walk-through', startsAt: future, durationMin: 45, mode: 'video', videoUrl: 'https://meet.example.org/bea', notes: 'Bring the tile samples', status: 'scheduled' });
    const tl = (await go(a.user, 'GET', `${crm()}/contacts/${contact}`)).json().timeline.map((e: any) => e.body);
    expect(tl).toContain('Appointment scheduled: Kitchen walk-through, July 4, 2031 at 2:30 PM Central, 45 minutes, video call, https://meet.example.org/bea');
  });

  it('lists upcoming and past and closed, edits a scheduled one, closes it once, and writes the calendar file in Central time', async () => {
    const mk = (title: string, mode = 'in_person', extra = {}) => go(a.user, 'POST', `${crm()}/appointments`, { contactId: contact, title, startsAt: future, durationMin: 30, mode, location: '100 Main St, Dallas', ...extra }).then(r => r.json().id as string);
    const held = await mk(`Held ${n}`); const noshow = await mk(`No-show ${n}`, 'phone', { location: '214-555-0100' }); const cancel = await mk(`Cancel ${n}`); const open = await mk(`Open ${n}`);
    const upcoming = (await go(a.user, 'GET', `${crm()}/appointments?when=upcoming`)).json().appointments.map((x: any) => x.title);
    for (const x of [`Held ${n}`, `No-show ${n}`, `Cancel ${n}`, `Open ${n}`]) expect(upcoming).toContain(x);
    const edit = (await go(a.user, 'PATCH', `${crm()}/appointments/${open}`, { title: `Open moved ${n}`, startsAt: '2031-07-05T15:00:00.000Z', durationMin: 60, mode: 'phone', location: '214-555-0199' })).json();
    expect(edit).toMatchObject({ title: `Open moved ${n}`, startsAt: '2031-07-05T15:00:00.000Z', durationMin: 60, mode: 'phone', location: '214-555-0199', status: 'scheduled' });
    expect((await go(a.user, 'PATCH', `${crm()}/appointments/${open}`, { startsAt: '2020-01-01T15:00:00.000Z' })).statusCode).toBe(400);
    expect((await go(a.user, 'PATCH', `${crm()}/appointments/${held}`, { status: 'held' })).json().status).toBe('held');
    expect((await go(a.user, 'PATCH', `${crm()}/appointments/${noshow}`, { status: 'no_show' })).json().status).toBe('no_show');
    expect((await go(a.user, 'PATCH', `${crm()}/appointments/${cancel}`, { status: 'canceled' })).json().status).toBe('canceled');
    const again = await go(a.user, 'PATCH', `${crm()}/appointments/${held}`, { title: 'Too late' });
    expect(again.statusCode).toBe(400); expect(again.json().error).toBe('appointment_closed');
    expect((await go(a.user, 'PATCH', `${crm()}/appointments/${cancel}`, { status: 'held' })).statusCode).toBe(400);
    const up = (await go(a.user, 'GET', `${crm()}/appointments?when=upcoming&contactId=${contact}`)).json().appointments.map((x: any) => x.title);
    expect(up).toContain(`Open moved ${n}`); expect(up).not.toContain(`Held ${n}`);
    const past = (await go(a.user, 'GET', `${crm()}/appointments?when=past&contactId=${contact}`)).json().appointments.map((x: any) => [x.title, x.status]);
    expect(past).toEqual(expect.arrayContaining([[`Held ${n}`, 'held'], [`No-show ${n}`, 'no_show'], [`Cancel ${n}`, 'canceled']]));
    expect(past.map((x: any) => x[0])).not.toContain(`Open moved ${n}`);
    const tl = (await go(a.user, 'GET', `${crm()}/contacts/${contact}`)).json().timeline.map((e: any) => e.body);
    expect(tl).toContain(`Appointment changed: Open moved ${n}, July 5, 2031 at 10:00 AM Central, 60 minutes, phone call, 214-555-0199`);
    expect(tl).toContain(`Appointment marked Held: Held ${n}, July 4, 2031 at 2:30 PM Central`);
    expect(tl).toContain(`Appointment marked No-show: No-show ${n}, July 4, 2031 at 2:30 PM Central`);
    expect(tl).toContain(`Appointment marked Canceled: Cancel ${n}, July 4, 2031 at 2:30 PM Central`);
    const ics = await go(a.user, 'GET', `${crm()}/appointments/${open}/ics`);
    expect(ics.statusCode).toBe(200); expect(ics.headers['content-type']).toMatch(/text\/calendar/);
    expect(ics.body).toContain('TZID:America/Chicago');
    expect(ics.body).toContain('DTSTART;TZID=America/Chicago:20310705T100000');
    expect(ics.body).toContain('DTEND;TZID=America/Chicago:20310705T110000');
    expect(ics.body).toContain(`SUMMARY:Open moved ${n}`);
    expect((await go(a.user, 'GET', `${crm()}/appointments/${cancel}/ics`)).body).toContain('STATUS:CANCELLED');
    expect((await go(b.user, 'GET', `${crm()}/appointments?when=all`)).statusCode).toBe(403);
    expect((await go(b.user, 'GET', `${crm()}/appointments/${open}/ics`)).statusCode).toBe(403);
  });
});

describe('member record on a linked contact', () => {
  it('shows standing, my events, posts, discussions, communities and inquiries, only what the owner can see', async () => {
    const assoc = `(select association_id from businesses where id = $1)`;
    const ev = (await sys(`insert into events(association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, status, visibility, network_event)
      values (${assoc}, $1, $2, 'networking', $3, '2031-03-12T23:30:00Z', '2031-03-13T01:30:00Z', 'America/Chicago', 'published', 'public', true) returning id`, [a.business.id, a.user.id, `Mixer ${n}`])).rows[0].id;
    await sys(`insert into event_registrations(event_id, user_id, status, checked_in_at) values ($1, $2, 'confirmed', '2031-03-12T23:45:00Z')`, [ev, b.user.id]);
    const other = (await sys(`insert into events(association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, status, visibility, network_event)
      values (${assoc}, $1, $2, 'networking', $3, '2031-03-14T23:30:00Z', '2031-03-15T01:30:00Z', 'America/Chicago', 'published', 'public', true) returning id`, [c.business.id, c.user.id, `Other mixer ${n}`])).rows[0].id;
    await sys(`insert into event_registrations(event_id, user_id, status) values ($1, $2, 'confirmed')`, [other, b.user.id]);
    await sys(`insert into posts(association_id, business_id, author_user_id, kind, visibility, status, published_at, body) values (${assoc}, $1, $2, 'text', 'public', 'published', now(), $3)`, [b.business.id, b.user.id, `New patio season ${n}`]);
    await sys(`insert into posts(association_id, business_id, author_user_id, kind, visibility, status, body) values (${assoc}, $1, $2, 'text', 'public', 'draft', $3)`, [b.business.id, b.user.id, `Draft ${n}`]);
    const com = (await sys(`insert into industry_communities(association_id, slug, name, created_by) values (${assoc}, $2, $3, $4) returning id`, [a.business.id, `pat-${n}`, `Patio Pros ${n}`, admin.id])).rows[0].id;
    const closed = (await sys(`insert into industry_communities(association_id, slug, name, created_by) values (${assoc}, $2, $3, $4) returning id`, [a.business.id, `closed-${n}`, `Closed Circle ${n}`, admin.id])).rows[0].id;
    await sys(`insert into industry_community_members(community_id, user_id) values ($1, $2), ($3, $2), ($3, $4)`, [com, b.user.id, closed, c.user.id]);
    await sys(`insert into discussions(association_id, author_user_id, category, title, body) values (${assoc}, $2, 'general', $3, 'Looking for a good tile supplier nearby')`, [a.business.id, b.user.id, `Tile supplier ${n}`]);
    await sys(`insert into discussions(association_id, author_user_id, category, title, body, community_id) values (${assoc}, $2, 'general', $3, 'Members only talk in the closed circle', $4)`, [a.business.id, b.user.id, `Circle talk ${n}`, closed]);
    const lst = (await sys(`insert into listings(association_id, business_id, kind, name, pricing_mode, primary_action, status) values (${assoc}, $1, 'service', $2, 'request', 'request_information', 'published') returning id`, [a.business.id, `Patio design ${n}`])).rows[0].id;
    await sys(`insert into listing_inquiries(association_id, listing_id, business_id, from_user_id, kind, message, consent_given) values (${assoc}, $2, $1, $3, 'inquiry', 'Can you design a patio for us?', true)`, [a.business.id, lst, b.user.id]);

    const r = (await go(a.user, 'GET', `${crm()}/contacts/${contact}/member-record`)).json();
    expect(r).toMatchObject({ linked: true, membership: 'in_good_standing' });
    expect(r.events).toEqual([{ id: ev, title: `Mixer ${n}`, startsAt: '2031-03-12T23:30:00.000Z', status: 'confirmed', checkedInAt: '2031-03-12T23:45:00.000Z' }]);
    expect(r.posts.count).toBe(1); expect(r.posts.recent[0].excerpt).toBe(`New patio season ${n}`);
    expect(r.discussions).toMatchObject({ count: 1, replies: 0 }); expect(r.discussions.recent.map((d: any) => d.title)).toEqual([`Tile supplier ${n}`]);
    expect(r.communities.map((x: any) => x.name)).toContain(`Patio Pros ${n}`);
    expect(r.inquiries).toEqual([expect.objectContaining({ kind: 'inquiry', status: 'new', listing: `Patio design ${n}` })]);
    expect((await go(a.user, 'GET', `${crm()}/contacts/${plain}/member-record`)).json()).toEqual({ linked: false });
    expect((await go(b.user, 'GET', `${crm()}/contacts/${contact}/member-record`)).statusCode).toBe(403);
    await sys(`update memberships set status = 'suspended' where business_id = $1`, [b.business.id]);
    expect((await go(a.user, 'GET', `${crm()}/contacts/${contact}/member-record`)).json().membership).toBe('not_in_good_standing');
  });
});
