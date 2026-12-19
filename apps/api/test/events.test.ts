import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeAdmin, makeActiveMember, makeNetworkHost, industryId, type TestApp, type User } from './helpers.js';
import { expandRecurrence, zonedToUtc } from '../src/lib/ics.js';
import { sendEventReminders } from '../src/routes/v1/events.js';

let t: TestApp; let admin: User; let host: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); host = await makeNetworkHost(t, admin, 'Host Hall'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
async function makeEvent(extra: Record<string, unknown> = {}) {
  const r = await t.app.inject({ method: 'POST', url: '/v1/events', headers: host.user.auth, payload: { organizerBusinessId: host.business.id, kind: 'networking', title: 'Thursday Mixer',
    description: 'Meet members', startsAt: inDays(7), endsAt: inDays(7, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', ...extra } });
  if (r.statusCode !== 201) throw new Error(r.body);
  const id = r.json().id as string;
  const p = await t.app.inject({ method: 'POST', url: `/v1/events/${id}/publish`, headers: host.user.auth });
  return { id, status: p.json().status as string, occurrenceIds: r.json().occurrenceIds as string[] };
}

describe('event lifecycle', () => {
  it('members-only events publish immediately and create a synced social post', async () => {
    const e = await makeEvent();
    expect(e.status).toBe('published');
    const ev = (await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}`, headers: host.user.auth })).json().event;
    expect(ev.postId).toBeTruthy();
    await t.app.inject({ method: 'PATCH', url: `/v1/events/${e.id}`, headers: host.user.auth, payload: { title: 'Thursday Mixer at the Hall' } });
    const post = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${ev.postId}`, headers: host.user.auth })).json();
    expect(post.post.body.startsWith('Thursday Mixer at the Hall')).toBe(true);
    expect(post.post.kind).toBe('event');
  });

  it('public events wait for administrator approval', async () => {
    const e = await makeEvent({ visibility: 'public', guestEligibility: 'public' });
    expect(e.status).toBe('pending_approval');
    expect((await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}` })).statusCode).toBe(404);
    await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/review`, headers: admin.auth, payload: { decision: 'approve', reason: 'Meets standards' } });
    expect((await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}` })).statusCode).toBe(200);
    const g = await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register-guest`, payload: { name: 'Pat Guest', email: 'pat.guest@example.org', policyAccepted: true } });
    expect(g.json().status).toBe('confirmed');
    const mail = (await t.db.system(s => s.query(`select body_text from outbound_messages where to_address = 'pat.guest@example.org'`))).rows[0];
    expect(mail.body_text).toContain('/ticket.png?token=');
  });

  it('never oversells: 12 members race for 3 seats', async () => {
    const e = await makeEvent({ capacity: 3 });
    const members = await Promise.all(Array.from({ length: 12 }, (_, i) => makeActiveMember(t, admin, `Racer ${i}`)));
    const res = await Promise.all(members.map(m => t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register`, headers: m.user.auth, payload: { policyAccepted: true } })));
    const statuses = res.map(r => r.json().status);
    expect(statuses.filter(s => s === 'confirmed')).toHaveLength(3);
    expect(statuses.filter(s => s === 'waitlisted')).toHaveLength(9);
    const dbCount = (await t.db.system(s => s.query(`select count(*)::int as n from event_registrations where event_id = $1 and status = 'confirmed'`, [e.id]))).rows[0].n;
    expect(dbCount).toBe(3);
    // A confirmed member cancels; the oldest waitlisted member gets the seat.
    const confirmedIdx = statuses.indexOf('confirmed');
    await t.app.inject({ method: 'POST', url: `/v1/events/registrations/${res[confirmedIdx]!.json().registrationId}/cancel`, headers: members[confirmedIdx]!.user.auth });
    const after = (await t.db.system(s => s.query(`select count(*)::int as n from event_registrations where event_id = $1 and status = 'confirmed'`, [e.id]))).rows[0].n;
    expect(after).toBe(3);
  });

  it('the same idempotency key never creates a second registration', async () => {
    const e = await makeEvent();
    const m = await makeActiveMember(t, admin, 'Double Tap');
    const [a, b] = await Promise.all([1, 2].map(() => t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register`, headers: m.user.auth, payload: { policyAccepted: true, idempotencyKey: 'tap-0001' } })));
    const ok = [a!, b!].filter(r => r.statusCode === 201);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const n = (await t.db.system(s => s.query(`select count(*)::int as n from event_registrations where event_id = $1 and user_id = $2`, [e.id, m.user.id]))).rows[0].n;
    expect(n).toBe(1);
  });

  it('paid tickets are refused while payments are off', async () => {
    const e = await makeEvent({ refundPolicy: 'Full refund up to 48 hours before', tickets: [{ name: 'Member ticket', priceCents: 2500 }] });
    const m = await makeActiveMember(t, admin, 'Paid Try');
    const r = await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register`, headers: m.user.auth, payload: { policyAccepted: true } });
    expect(r.json().error).toBe('payments_not_enabled');
    const noPolicy = await t.app.inject({ method: 'POST', url: '/v1/events', headers: host.user.auth, payload: { organizerBusinessId: host.business.id, kind: 'seminar', title: 'Paid seminar',
      startsAt: inDays(9), endsAt: inDays(9, 20), timeZone: 'America/Chicago', address: '1 Elm', tickets: [{ name: 'Seat', priceCents: 1000 }] } });
    expect(noPolicy.json().error).toBe('refund_policy_required');
  });

  it('QR check-in accepts a valid ticket once and rejects a forged code', async () => {
    const e = await makeEvent();
    const m = await makeActiveMember(t, admin, 'Check In Co');
    const r = (await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register`, headers: m.user.auth, payload: { policyAccepted: true, followupConsent: true } })).json();
    const code = `thenet:ticket:${r.registrationId}:${r.qrToken}`;
    const c1 = (await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/check-in`, headers: host.user.auth, payload: { code } })).json();
    expect(c1.alreadyCheckedIn).toBe(false);
    const c2 = (await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/check-in`, headers: host.user.auth, payload: { code } })).json();
    expect(c2.alreadyCheckedIn).toBe(true);
    const forged = await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/check-in`, headers: host.user.auth, payload: { code: `thenet:ticket:${r.registrationId}:AAAAAAAAAAAAAAAAAAAAAAAA` } });
    expect(forged.statusCode).toBe(400);
    const notHost = await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/check-in`, headers: m.user.auth, payload: { code } });
    expect(notHost.statusCode).toBe(403);
    const att = (await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}/attendees`, headers: host.user.auth })).json();
    expect(att.analytics.checkedIn).toBe(1);
    expect(att.attendees[0].email).toBe(m.user.email);
    const consent = (await t.db.system(s => s.query(`select channel, granted from consent_records where user_id = $1`, [m.user.id]))).rows;
    expect(consent).toEqual([{ channel: 'crm_followup', granted: true }]);
  });

  it('emails attendees only when they consented to follow-up', async () => {
    const e = await makeEvent();
    const m = await makeActiveMember(t, admin, 'No Consent Co');
    await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register`, headers: m.user.auth, payload: { policyAccepted: true } });
    const att = (await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}/attendees`, headers: host.user.auth })).json();
    expect(att.attendees[0].email).toBeNull();
  });

  it('ICS download is valid and canceled events update registrants and the post', async () => {
    const e = await makeEvent();
    const m = await makeActiveMember(t, admin, 'Cal Co');
    await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register`, headers: m.user.auth, payload: { policyAccepted: true } });
    const ics = await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}/calendar.ics`, headers: m.user.auth });
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.body).toMatch(/BEGIN:VEVENT[\s\S]*DTSTART:\d{8}T\d{6}Z[\s\S]*END:VCALENDAR\r\n$/);
    await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/cancel`, headers: host.user.auth, payload: { reason: 'Venue flooded' } });
    const ev = (await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}`, headers: m.user.auth })).json().event;
    expect(ev.status).toBe('canceled');
    const post = (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${ev.postId}`, headers: m.user.auth })).json();
    expect(post.post.body.startsWith('Canceled:')).toBe(true);
    const n = (await t.app.inject({ method: 'GET', url: '/v1/notifications', headers: m.user.auth })).json().notifications;
    expect(n.some((x: any) => x.title.includes('was canceled'))).toBe(true);
  });

  it('reminders go out once per registrant at the configured offset', async () => {
    const start = new Date(Date.now() + 55 * 60000).toISOString(); const end = new Date(Date.now() + 120 * 60000).toISOString();
    const e = await makeEvent({ startsAt: start, endsAt: end, reminderOffsetsMinutes: [60] });
    const m = await makeActiveMember(t, admin, 'Remind Co');
    await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/register`, headers: m.user.auth, payload: { policyAccepted: true } });
    await sendEventReminders(t.db); await sendEventReminders(t.db);
    const n = (await t.db.system(s => s.query(`select count(*)::int as n from notifications where user_id = $1 and event_key = 'event.upcoming'`, [m.user.id]))).rows[0].n;
    expect(n).toBe(1);
  });
});

describe('instant invites and one-tap RSVP', () => {
  it('invites an industry audience once, honors opt-out, and Going registers the member', async () => {
    const e = await makeEvent();
    const ind = await industryId(t, 'construction');
    const m1 = await makeActiveMember(t, admin, 'Invitee One');
    const m2 = await makeActiveMember(t, admin, 'Invitee Two');
    await t.app.inject({ method: 'PUT', url: '/v1/notifications/preferences', headers: m2.user.auth, payload: { changes: [{ event: 'event.invite', channel: 'in_app', mode: 'off' }] } });
    const notMember = await register(t);
    const r = (await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/invites`, headers: host.user.auth, payload: { audience: 'industry', industryId: ind } })).json();
    expect(r.sent).toBeGreaterThanOrEqual(1);
    const again = (await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/invites`, headers: host.user.auth, payload: { audience: 'industry', industryId: ind } })).json();
    expect(again.sent).toBe(0);
    const n1 = (await t.app.inject({ method: 'GET', url: '/v1/notifications', headers: m1.user.auth })).json().notifications.find((x: any) => x.event === 'event.invite');
    expect(n1.data.actions).toEqual(['going', 'maybe', 'declined']);
    expect((await t.app.inject({ method: 'GET', url: '/v1/notifications', headers: m2.user.auth })).json().notifications.some((x: any) => x.event === 'event.invite')).toBe(false);
    expect((await t.app.inject({ method: 'GET', url: '/v1/notifications', headers: notMember.auth })).json().notifications.some((x: any) => x.event === 'event.invite')).toBe(false);
    const push = (await t.db.system(s => s.query(`select count(*)::int as n from outbound_messages where user_id = $1 and template_key = 'event.invite' and channel = 'email'`, [m1.user.id]))).rows[0].n;
    expect(push).toBe(0); // email for invites defaults to the daily digest
    const rsvp = (await t.app.inject({ method: 'POST', url: `/v1/events/invites/${n1.data.inviteId}/respond`, headers: m1.user.auth, payload: { response: 'going' } })).json();
    expect(rsvp.registration.status).toBe('confirmed');
    const maybe = (await t.app.inject({ method: 'POST', url: `/v1/events/invites/${n1.data.inviteId}/respond`, headers: m1.user.auth, payload: { response: 'declined' } })).json();
    expect(maybe.response).toBe('declined');
    const reg = (await t.db.system(s => s.query(`select status from event_registrations where event_id = $1 and user_id = $2`, [e.id, m1.user.id]))).rows[0].status;
    expect(reg).toBe('canceled');
    const mineRes = await t.app.inject({ method: 'GET', url: '/v1/events/invites/mine', headers: m1.user.auth }); const mineInv = mineRes.json(); expect(mineRes.statusCode, mineRes.body).toBe(200);
    expect(mineInv.invites.find((i: any) => i.id === n1.data.inviteId)).toMatchObject({ eventId: e.id, response: 'declined' });
    const sum = (await t.app.inject({ method: 'GET', url: `/v1/events/${e.id}/invites/summary`, headers: host.user.auth })).json();
    expect(sum.declined).toBe(1);
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${e.id}/invites`, headers: m1.user.auth, payload: { audience: 'network' } })).statusCode).toBe(403);
  });
});

describe('recurrence and time zones', () => {
  it('weekly events keep local time across the daylight saving change', () => {
    const first = zonedToUtc(2026, 10, 22, 18, 0, 'America/Chicago'); // 6 PM CDT
    const dates = expandRecurrence('FREQ=WEEKLY;COUNT=3', first, 'America/Chicago');
    expect(dates.map(d => d.toISOString())).toEqual(['2026-10-22T23:00:00.000Z', '2026-10-29T23:00:00.000Z', '2026-11-06T00:00:00.000Z']);
  });
  it('monthly on the 31st skips months without one; month-end boundary is correct', () => {
    const first = zonedToUtc(2027, 1, 31, 9, 0, 'America/New_York');
    const dates = expandRecurrence('FREQ=MONTHLY;COUNT=3', first, 'America/New_York');
    expect(dates.map(d => d.toISOString().slice(0, 10))).toEqual(['2027-01-31', '2027-03-31', '2027-05-31']);
  });
  it('creates a series of occurrences through the API', async () => {
    const e = await makeEvent({ recurrenceRule: 'FREQ=WEEKLY;COUNT=4' });
    expect(e.occurrenceIds).toHaveLength(4);
    const st = (await t.db.system(s => s.query(`select count(*)::int as n from events where series_id = (select series_id from events where id = $1) and status = 'published'`, [e.id]))).rows[0].n;
    expect(st).toBe(4);
  });
});
