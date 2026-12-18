import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { appointmentIcs } from '../../lib/ics.js';
import type { Tx } from '../../db.js';

// RR-130 (C21-0214 milestones, C21-0215 meetings; matching member app R-131). Inside a collaboration room, anyone in the room can add a
// milestone (title and target date), mark it reached or reopen it, and schedule a meeting (title, Central date and time, 15 to 480 minutes,
// a place or an https link, agenda). Each person answers Going or Not going; the person who schedules is Going. The scheduler or the room
// host can cancel. Only people in the room see any of it, and every change goes to the room history.
const uuid = z.string().uuid();
const TZ = 'America/Chicago';
const when = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) + ' Central';
const dayText = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T00:00:00Z'));
const centralToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function member(t: Tx, room: string) {
  const r = (await t.query(`select r.id, r.name, r.status, app.room_member(r.id) m, app.room_host(r.id) h from collab_rooms r where r.id = $1`, [room])).rows[0];
  if (!r) throw notFound('room');
  if (!r.m) throw forbidden('join_first', 'Only people in the room can see its milestones and meetings.');
  return r as { id: string; name: string; status: string; h: boolean };
}
const history = (t: Tx, room: string, action: string, detail: string) =>
  t.query('insert into collab_room_history(room_id, user_id, action, detail) values ($1, app.uid(), $2, $3)', [room, action, detail.slice(0, 400)]);

export async function roomPlans(t: Tx, room: string) {
  const today = centralToday();
  const ms = (await t.query(`select x.*, to_char(x.target_on, 'YYYY-MM-DD') target, p.display_name reached_name from collab_room_milestones x left join public_people p on p.id = x.reached_by
    where x.room_id = $1 order by x.target_on, x.created_at`, [room])).rows;
  const milestones = ms.map(x => ({ id: x.id, title: x.title, targetOn: x.target, status: x.reached_at ? 'reached' : x.target < today ? 'past_target' : 'planned',
    statusLabel: x.reached_at ? 'Reached' : x.target < today ? 'Past target' : 'Planned', reachedBy: x.reached_name ?? null, reachedAt: x.reached_at ? new Date(x.reached_at).toISOString() : null }));
  const reached = milestones.filter(m => m.status === 'reached').length;
  const mt = (await t.query(`select x.*, p.display_name scheduler, app.room_host(x.room_id) host from collab_room_meetings x join public_people p on p.id = x.created_by
    where x.room_id = $1 order by x.starts_at desc limit 100`, [room])).rows;
  const people = (await t.query(`select m.user_id, p.display_name, b.display_name biz from collab_room_members m join public_people p on p.id = m.user_id
    left join businesses b on b.id = m.business_id where m.room_id = $1 order by m.joined_at`, [room])).rows;
  const rs = mt.length ? (await t.query('select meeting_id, user_id, going from collab_room_meeting_rsvps where meeting_id = any($1)', [mt.map(x => x.id)])).rows : [];
  const me = (await t.query('select app.uid() u')).rows[0].u as string;
  const meetings = mt.map(x => {
    const ans = new Map(rs.filter(r => r.meeting_id === x.id).map(r => [r.user_id as string, r.going as boolean]));
    const answers = people.map(p => ({ name: p.display_name, business: p.biz ?? null, answer: ans.has(p.user_id) ? (ans.get(p.user_id) ? 'going' : 'not_going') : 'no_answer' }));
    const end = new Date(new Date(x.starts_at).getTime() + x.duration_min * 60000);
    return { id: x.id, title: x.title, startsAt: new Date(x.starts_at).toISOString(), when: when(new Date(x.starts_at)), durationMin: x.duration_min, place: x.place, videoUrl: x.video_url,
      agenda: x.agenda, status: x.status, past: end < new Date(), scheduledBy: x.scheduler, canceledAt: x.canceled_at ? new Date(x.canceled_at).toISOString() : null,
      myAnswer: ans.has(me) ? (ans.get(me) ? 'going' : 'not_going') : 'no_answer', going: answers.filter(a => a.answer === 'going').length,
      notGoing: answers.filter(a => a.answer === 'not_going').length, answers, canCancel: x.status === 'scheduled' && (x.created_by === me || x.host) };
  });
  const hist = (await t.query(`select h.*, p.display_name from collab_room_history h join public_people p on p.id = h.user_id where h.room_id = $1 order by h.created_at desc, h.id desc limit 100`, [room])).rows;
  return {
    milestones, milestoneSummary: milestones.length ? `${reached} of ${milestones.length} milestone${milestones.length === 1 ? '' : 's'} reached` : 'No milestones yet',
    meetings, timeZone: TZ,
    history: hist.map(h => ({ by: h.display_name, action: h.action, detail: h.detail, at: new Date(h.created_at).toISOString() })),
  };
}

export const roomPlanRoutes: FastifyPluginAsyncZod = async (app) => {
  const P = z.object({ id: uuid });
  const active = (r: { status: string }) => { if (r.status !== 'active') throw bad('room_archived', 'This room is archived.'); };

  app.get('/rooms/:id/plans', { schema: { tags: ['rooms'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => { await member(t, req.params.id); return roomPlans(t, req.params.id); });
  });

  app.post('/rooms/:id/milestones', { schema: { tags: ['rooms'], params: P, body: z.object({ title: z.string().trim().min(2).max(160), targetOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }) } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await member(t, req.params.id); active(r);
      const m = (await t.query('insert into collab_room_milestones(room_id, title, target_on, created_by) values ($1,$2,$3, app.uid()) returning id', [r.id, b.title, b.targetOn])).rows[0];
      await history(t, r.id, 'milestone_added', `${b.title}, target ${dayText(b.targetOn)}`);
      return m;
    });
    return reply.code(201).send(out);
  });

  app.post('/rooms/:id/milestones/:mid', { schema: { tags: ['rooms'], params: P.extend({ mid: uuid }), body: z.object({ reached: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await member(t, req.params.id); active(r);
      const m = (await t.query('select * from collab_room_milestones where id = $1 and room_id = $2', [req.params.mid, r.id])).rows[0];
      if (!m) throw notFound('milestone');
      if (req.body.reached === !!m.reached_at) return { ok: true, unchanged: true };
      if (req.body.reached) await t.query('update collab_room_milestones set reached_at = now(), reached_by = app.uid() where id = $1', [m.id]);
      else await t.query('update collab_room_milestones set reached_at = null, reached_by = null where id = $1', [m.id]);
      await history(t, r.id, req.body.reached ? 'milestone_reached' : 'milestone_reopened', m.title);
      return { ok: true };
    });
  });

  app.post('/rooms/:id/meetings', { schema: { tags: ['rooms'], params: P, body: z.object({ title: z.string().trim().min(2).max(160), startsAt: z.string().datetime({ offset: true }),
    durationMin: z.number().int().min(15).max(480).default(60), place: z.string().trim().max(300).optional(), videoUrl: z.union([z.string().trim().regex(/^https:\/\//).max(500), z.literal('')]).optional(),
    agenda: z.string().trim().max(2000).optional() }) } }, async (req, reply) => {
    req.requireUser(); const b = req.body;
    const place = b.place && b.place.length >= 2 ? b.place : null; const link = b.videoUrl || null;
    if (!place && !link) throw bad('place_or_link_required', 'Give a place or an https meeting link.');
    if (new Date(b.startsAt).getTime() <= Date.now()) throw bad('meeting_in_past', 'Choose a time that has not passed yet.');
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await member(t, req.params.id); active(r);
      const m = (await t.query(`insert into collab_room_meetings(room_id, title, starts_at, duration_min, place, video_url, agenda, created_by) values ($1,$2,$3,$4,$5,$6,$7, app.uid()) returning id`,
        [r.id, b.title, b.startsAt, b.durationMin, place, link, b.agenda || null])).rows[0];
      await t.query('insert into collab_room_meeting_rsvps(meeting_id, user_id, going) values ($1, app.uid(), true)', [m.id]);
      await history(t, r.id, 'meeting_scheduled', `${b.title}, ${when(new Date(b.startsAt))}, ${b.durationMin} minutes`);
      return m;
    });
    return reply.code(201).send(out);
  });

  app.post('/rooms/:id/meetings/:mid/answer', { schema: { tags: ['rooms'], params: P.extend({ mid: uuid }), body: z.object({ going: z.boolean() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await member(t, req.params.id);
      const m = (await t.query('select * from collab_room_meetings where id = $1 and room_id = $2', [req.params.mid, r.id])).rows[0];
      if (!m) throw notFound('meeting');
      if (m.status !== 'scheduled') throw bad('meeting_canceled', 'This meeting was canceled.');
      if (new Date(m.starts_at).getTime() + m.duration_min * 60000 < Date.now()) throw bad('meeting_over', 'This meeting is over.');
      await t.query(`insert into collab_room_meeting_rsvps(meeting_id, user_id, going) values ($1, app.uid(), $2)
        on conflict (meeting_id, user_id) do update set going = excluded.going, answered_at = now()`, [m.id, req.body.going]);
      await history(t, r.id, req.body.going ? 'meeting_going' : 'meeting_not_going', m.title);
      return { ok: true };
    });
  });

  app.post('/rooms/:id/meetings/:mid/cancel', { schema: { tags: ['rooms'], params: P.extend({ mid: uuid }), body: z.object({}).default({}) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await member(t, req.params.id);
      const m = (await t.query('select *, created_by = app.uid() mine from collab_room_meetings where id = $1 and room_id = $2', [req.params.mid, r.id])).rows[0];
      if (!m) throw notFound('meeting');
      if (!m.mine && !r.h) throw forbidden('scheduler_or_host', 'Only the person who scheduled the meeting or the room host can cancel it.');
      if (m.status === 'canceled') return { ok: true, unchanged: true };
      await t.query(`update collab_room_meetings set status = 'canceled', canceled_by = app.uid(), canceled_at = now(), updated_at = now() where id = $1`, [m.id]);
      await history(t, r.id, 'meeting_canceled', `${m.title}, ${when(new Date(m.starts_at))}`);
      return { ok: true };
    });
  });

  app.get('/rooms/:id/meetings/:mid/ics', { schema: { tags: ['rooms'], params: P.extend({ mid: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const m = await app.db.tx(req.ctx(), async t => {
      const r = await member(t, req.params.id);
      const x = (await t.query('select * from collab_room_meetings where id = $1 and room_id = $2', [req.params.mid, r.id])).rows[0];
      return x ? { ...x, room: r.name } : null;
    });
    if (!m) throw notFound('meeting');
    const notes = [`Collaboration room: ${m.room}`, m.agenda].filter(Boolean).join('\n\n');
    const ics = appointmentIcs({ id: m.id, title: m.title, startsAt: new Date(m.starts_at), durationMin: m.duration_min, location: m.place, videoUrl: m.video_url, notes, status: m.status, updatedAt: new Date(m.updated_at) });
    return reply.header('cache-control', 'private, no-store').header('content-disposition', `attachment; filename="room-meeting-${m.id.slice(0, 8)}.ics"`).type('text/calendar; charset=utf-8').send(ics);
  });
};
