// RR-130 (C21-0214, C21-0215; matching member app R-131): collaboration room milestones and meetings, for people in the room only, with
// every change in the room history.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let a: M; let b: M; let out: M; let room: string; let open: string;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
const day = (n: number) => { const d = new Date(Date.now() + n * 864e5); return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); };
const later = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [host, a, b, out] = [await makeActiveMember(t, admin, 'Room Plan Host'), await makeActiveMember(t, admin, 'Room Plan Alpha'), await makeActiveMember(t, admin, 'Room Plan Beta'), await makeActiveMember(t, admin, 'Room Plan Outsider')];
  room = (await inj(host.user, 'POST', '/spotlight/rooms', { name: 'Plano bid team', kind: 'project', openToJoin: false, businessId: host.business.id })).json().id;
  for (const m of [a, b]) {
    const inv = (await inj(host.user, 'POST', `/spotlight/rooms/${room}/invites`, { businessId: m.business.id })).json();
    expect((await inj(m.user, 'POST', `/spotlight/room-invites/${inv.id}`, { accept: true })).statusCode).toBe(200);
  }
  assoc = (await t.db.system(x => x.query('select association_id x from businesses where id = $1', [host.business.id]))).rows[0].x;
  open = (await inj(host.user, 'POST', '/spotlight/rooms', { name: 'Open welding room', kind: 'industry', openToJoin: true })).json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });
let assoc = '';
const asUser = <T>(u: User, fn: (x: any) => Promise<T>) => t.db.tx({ userId: u.id, mfa: false, associationId: assoc }, fn);
const plans = async (u: User) => (await inj(u, 'GET', `/spotlight/rooms/${room}/plans`)).json();

describe('Room milestones', () => {
  it('people in the room add milestones, mark them reached and reopen them; status is Planned, Past target or Reached', async () => {
    expect((await plans(a.user)).milestoneSummary).toBe('No milestones yet');
    const m1 = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/milestones`, { title: 'Pricing sheet done', targetOn: day(10) })).json().id;
    const m2 = (await inj(b.user, 'POST', `/spotlight/rooms/${room}/milestones`, { title: 'Site visit', targetOn: day(-2) })).json().id;
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/milestones`, { title: 'x', targetOn: day(1) })).statusCode).toBe(400);
    let p = await plans(host.user);
    expect(p.milestones.map((x: any) => [x.title, x.statusLabel])).toEqual([['Site visit', 'Past target'], ['Pricing sheet done', 'Planned']]);
    expect(p.milestoneSummary).toBe('0 of 2 milestones reached');
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/milestones/${m2}`, { reached: true })).json()).toEqual({ ok: true });
    p = await plans(a.user);
    expect(p.milestones.find((x: any) => x.id === m2)).toMatchObject({ status: 'reached', statusLabel: 'Reached', reachedBy: expect.any(String) });
    expect(p.milestones.find((x: any) => x.id === m2).reachedAt).toBeTruthy();
    expect(p.milestoneSummary).toBe('1 of 2 milestones reached');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/milestones/${m2}`, { reached: false })).json()).toEqual({ ok: true });
    p = await plans(a.user);
    expect(p.milestones.find((x: any) => x.id === m2)).toMatchObject({ statusLabel: 'Past target', reachedBy: null, reachedAt: null });
    expect(p.milestones.find((x: any) => x.id === m1).statusLabel).toBe('Planned');
    expect(p.history.slice(0, 4).map((h: any) => [h.action, h.detail])).toEqual([['milestone_reopened', 'Site visit'], ['milestone_reached', 'Site visit'],
      ['milestone_added', expect.stringMatching(/^Site visit, target /)], ['milestone_added', expect.stringMatching(/^Pricing sheet done, target /)]]);
  });
});

describe('Room meetings', () => {
  it('a meeting needs a place or an https link and a future time; the scheduler is Going; others answer; ics in Central time', async () => {
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Kickoff', startsAt: later(48), durationMin: 60 })).json().error).toBe('place_or_link_required');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Kickoff', startsAt: later(48), videoUrl: 'http://x.test/m' })).statusCode).toBe(400);
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Kickoff', startsAt: later(-1), place: 'Office' })).json().error).toBe('meeting_in_past');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Kickoff', startsAt: later(48), durationMin: 10, place: 'Office' })).statusCode).toBe(400);
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Kickoff', startsAt: later(48), durationMin: 500, place: 'Office' })).statusCode).toBe(400);
    const id = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Kickoff', startsAt: later(48), durationMin: 90, place: 'Plano office', videoUrl: 'https://meet.example.com/k', agenda: 'Split the scope' })).json().id;
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/meetings/${id}/answer`, { going: false })).json()).toEqual({ ok: true });
    const m = (await plans(host.user)).meetings.find((x: any) => x.id === id);
    expect(m).toMatchObject({ title: 'Kickoff', durationMin: 90, place: 'Plano office', videoUrl: 'https://meet.example.com/k', agenda: 'Split the scope', status: 'scheduled', going: 1, notGoing: 1, myAnswer: 'no_answer', canCancel: true });
    expect(m.when).toMatch(/ Central$/);
    expect(m.answers.map((x: any) => [x.business, x.answer])).toEqual([['Room Plan Host', 'no_answer'], ['Room Plan Alpha', 'going'], ['Room Plan Beta', 'not_going']]);
    expect((await plans(b.user)).meetings.find((x: any) => x.id === id)).toMatchObject({ myAnswer: 'not_going', canCancel: false });
    const ics = await inj(b.user, 'GET', `/spotlight/rooms/${room}/meetings/${id}/ics`);
    expect(ics.statusCode).toBe(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.body).toContain('DTSTART;TZID=America/Chicago:');
    expect(ics.body).toContain('SUMMARY:Kickoff');
    expect(ics.body).toContain('Plano bid team');
    expect(ics.body).toContain('STATUS:CONFIRMED');
  });

  it('only the scheduler or the room host cancels; a canceled meeting takes no answers; the history keeps every step', async () => {
    const id1 = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Review', startsAt: later(72), place: 'Frisco' })).json().id;
    const id2 = (await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings`, { title: 'Walkthrough', startsAt: later(96), place: 'Allen' })).json().id;
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/meetings/${id1}/cancel`, {})).json().error).toBe('scheduler_or_host');
    expect((await inj(a.user, 'POST', `/spotlight/rooms/${room}/meetings/${id1}/cancel`, {})).json()).toEqual({ ok: true });
    expect((await inj(host.user, 'POST', `/spotlight/rooms/${room}/meetings/${id2}/cancel`, {})).json()).toEqual({ ok: true });
    expect((await inj(b.user, 'POST', `/spotlight/rooms/${room}/meetings/${id1}/answer`, { going: true })).json().error).toBe('meeting_canceled');
    const p = await plans(b.user);
    expect(p.meetings.find((x: any) => x.id === id1)).toMatchObject({ status: 'canceled', canCancel: false });
    expect((await inj(b.user, 'GET', `/spotlight/rooms/${room}/meetings/${id1}/ics`)).body).toContain('STATUS:CANCELLED');
    const acts = p.history.map((h: any) => h.action);
    expect(acts.slice(0, 4)).toEqual(['meeting_canceled', 'meeting_canceled', 'meeting_scheduled', 'meeting_scheduled']);
    expect(acts).toContain('meeting_not_going');
    // Nobody edits or removes history, even directly.
    const before = (await t.db.system(x => x.query('select count(*)::int n from collab_room_history where room_id = $1', [room]))).rows[0].n;
    await asUser(a.user, x => x.query('update collab_room_history set detail = $2 where room_id = $1', [room, 'changed'])).catch(() => null);
    await asUser(a.user, x => x.query('delete from collab_room_history where room_id = $1', [room])).catch(() => null);
    expect((await t.db.system(x => x.query(`select count(*)::int n, count(*) filter (where detail = 'changed')::int c from collab_room_history where room_id = $1`, [room]))).rows[0]).toEqual({ n: before, c: 0 });
  });

  it('people outside the room see nothing and change nothing', async () => {
    const meet = (await plans(a.user)).meetings[0].id; const ms = (await plans(a.user)).milestones[0].id;
    expect((await inj(out.user, 'GET', `/spotlight/rooms/${room}/plans`)).statusCode).toBe(404);
    expect((await inj(out.user, 'POST', `/spotlight/rooms/${room}/milestones`, { title: 'Sneaky', targetOn: day(3) })).statusCode).toBe(404);
    expect((await inj(out.user, 'POST', `/spotlight/rooms/${room}/milestones/${ms}`, { reached: true })).statusCode).toBe(404);
    expect((await inj(out.user, 'POST', `/spotlight/rooms/${room}/meetings/${meet}/answer`, { going: true })).statusCode).toBe(404);
    expect((await inj(out.user, 'GET', `/spotlight/rooms/${room}/meetings/${meet}/ics`)).statusCode).toBe(404);
    // An open room the outsider has not joined: 403 until they join.
    expect((await inj(out.user, 'GET', `/spotlight/rooms/${open}/plans`)).json().error).toBe('join_first');
    expect((await inj(out.user, 'POST', `/spotlight/rooms/${open}/join`, {})).statusCode).toBe(200);
    expect((await inj(out.user, 'GET', `/spotlight/rooms/${open}/plans`)).json().milestoneSummary).toBe('No milestones yet');
    // Row rules alone also hide them.
    const n = await asUser(out.user, async x =>
      (await x.query('select (select count(*) from collab_room_milestones where room_id = $1) + (select count(*) from collab_room_meetings where room_id = $1) + (select count(*) from collab_room_history where room_id = $1) n', [room])).rows[0].n);
    expect(Number(n)).toBe(0);
  });
});
