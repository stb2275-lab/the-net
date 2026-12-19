import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { audit } from '../../lib/audit.js';
import { bad, conflict, forbidden, notFound } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

// THE NET Incubator (Steven, 19 December 2026, 03:12 UTC): volunteer business mentors and trainers, a training program young entrepreneurs
// apply to, cohorts with a training track and sessions, and graduation with a certificate and a graduate badge on the member page.
// Free membership for incubator entrepreneurs is granted by the membership office with the reason "incubator" (RR-185); nothing here charges.
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const STAGES = ['idea', 'starting', 'under_one_year', 'one_to_three_years'] as const;
const d = (x: any) => x ? (x instanceof Date ? x.toISOString().slice(0, 10) : String(x).slice(0, 10)) : null;
const code = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = randomBytes(10); return Array.from(b, x => A[x % A.length]).join(''); };

const cohortOut = (c: any, counts?: Map<string, any>) => ({ id: c.id, name: c.name, description: c.description, startsOn: d(c.starts_on), endsOn: d(c.ends_on), capacity: c.capacity,
  attendanceRequired: c.attendance_required, status: c.status, enrolled: counts?.get(c.id)?.enrolled ?? 0, graduated: counts?.get(c.id)?.graduated ?? 0 });

/** Where an entrepreneur stands: training items signed off and attendance at sessions that have ended. */
async function standing(t: Tx, e: any) {
  const items = (await t.query(`select i.id, i.position, i.title, i.description, p.done_at, p.note, app.incubator_person(p.signed_off_by) signed_by from incubator_track_items i
    left join incubator_progress p on p.item_id = i.id and p.enrollment_id = $2 where i.cohort_id = $1 order by i.position`, [e.cohort_id, e.id])).rows;
  const sessions = (await t.query(`select s.id, s.title, s.description, s.starts_at, s.ends_at, s.location, a.present, (select app.incubator_person(m2.user_id) from incubator_mentors m2 where m2.id = s.trainer_mentor_id) trainer from incubator_sessions s
    left join incubator_attendance a on a.session_id = s.id and a.enrollment_id = $2 left join incubator_mentors tm on tm.id = s.trainer_mentor_id
    where s.cohort_id = $1 order by s.starts_at`, [e.cohort_id, e.id])).rows;
  const ended = sessions.filter(s => new Date(s.ends_at) <= new Date());
  const attended = ended.filter(s => s.present === true).length;
  const pct = ended.length ? Math.round((attended / ended.length) * 100) : 100;
  return {
    track: items.map(i => ({ id: i.id, position: i.position, title: i.title, description: i.description, done: !!i.done_at, doneAt: i.done_at, signedBy: i.signed_by, note: i.note })),
    sessions: sessions.map(s => ({ id: s.id, title: s.title, description: s.description, startsAt: s.starts_at, endsAt: s.ends_at, location: s.location, trainer: s.trainer, present: s.present })),
    itemsDone: items.filter(i => i.done_at).length, itemsTotal: items.length, sessionsEnded: ended.length, sessionsAttended: attended, attendancePct: pct,
  };
}

export const incubatorRoutes: FastifyPluginAsyncZod = async (app) => {
  // ------------------------------------------------------------------ public
  app.get('/overview', { schema: { tags: ['incubator'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const counts = new Map((await t.query('select * from app.incubator_cohort_counts()')).rows.map(r => [r.cohort_id, r]));
    const cohorts = (await t.query(`select * from incubator_cohorts where status in ('open','running','planned') order by starts_on limit 12`)).rows;
    const track = (await t.query(`select cohort_id, position, title from incubator_track_items where cohort_id = any($1::uuid[]) order by position`, [cohorts.map(c => c.id)])).rows;
    const mentors = (await t.query('select * from app.incubator_public_mentors()')).rows;
    const grads = [...counts.values()].reduce((n, r) => n + r.graduated, 0);
    return { cohorts: cohorts.map(c => ({ ...cohortOut(c, counts), track: track.filter(x => x.cohort_id === c.id).map(x => x.title) })),
      mentors: mentors.map(m => ({ id: m.id, name: m.name, business: m.business, expertise: m.expertise })), graduates: grads };
  }));

  app.get('/certificate/:code', { schema: { tags: ['incubator'], params: z.object({ code: z.string().regex(/^[A-Za-z0-9]{10}$/) }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const c = (await t.query('select * from app.incubator_certificate($1)', [req.params.code])).rows[0];
    if (!c) throw notFound('certificate');
    return { name: c.name, business: c.business, cohort: c.cohort, graduatedAt: c.graduated_at, code: req.params.code.toUpperCase() };
  }));

  // ------------------------------------------------------------------ signed in
  app.get('/me', { schema: { tags: ['incubator'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const apps = (await t.query(`select x.*, c.name cohort from incubator_applications x left join incubator_cohorts c on c.id = x.cohort_id where x.user_id = $1 order by x.applied_at desc limit 5`, [a.userId])).rows;
      const enr = (await t.query(`select e.*, c.name cohort, c.starts_on, c.ends_on, c.attendance_required, c.status cohort_status, pm.name mentor_name, pm.business mentor_business
        from incubator_enrollments e join incubator_cohorts c on c.id = e.cohort_id left join app.incubator_public_mentors() pm on pm.id = e.mentor_id where e.user_id = $1 order by e.enrolled_at desc limit 1`, [a.userId])).rows[0];
      const mentor = (await t.query('select * from incubator_mentors where user_id = $1', [a.userId])).rows[0];
      let mentees: any[] = []; let teaching: any[] = [];
      if (mentor?.status === 'approved') {
        const rows = (await t.query(`select e.*, app.incubator_person(e.user_id) display_name, app.incubator_business(e.business_id) business, c.name cohort, c.attendance_required from incubator_enrollments e
          join incubator_cohorts c on c.id = e.cohort_id where e.mentor_id = $1 and e.status <> 'withdrawn' order by c.starts_on, 2`, [mentor.id])).rows;
        mentees = await Promise.all(rows.map(async r => ({ enrollmentId: r.id, name: r.display_name, business: r.business, cohort: r.cohort, status: r.status, attendanceRequired: r.attendance_required, ...(await standing(t, r)) })));
        teaching = (await t.query(`select s.id, s.title, s.starts_at, s.ends_at, s.location, c.name cohort, s.cohort_id from incubator_sessions s join incubator_cohorts c on c.id = s.cohort_id
          where s.trainer_mentor_id = $1 order by s.starts_at`, [mentor.id])).rows;
        for (const s of teaching) s.roster = (await t.query(`select * from app.incubator_session_roster($1)`, [s.id])).rows
          .map(r => ({ enrollmentId: r.enrollment_id, name: r.name, present: r.present }));
      }
      return {
        applications: apps.map(x => ({ id: x.id, status: x.status, cohort: x.cohort, stage: x.stage, appliedAt: x.applied_at, reviewNote: x.review_note, needsFreeMembership: x.needs_free_membership })),
        enrollment: enr ? { id: enr.id, status: enr.status, cohort: { id: enr.cohort_id, name: enr.cohort, startsOn: d(enr.starts_on), endsOn: d(enr.ends_on), status: enr.cohort_status },
          attendanceRequired: enr.attendance_required, mentor: enr.mentor_id ? { name: enr.mentor_name, business: enr.mentor_business } : null,
          graduatedAt: enr.graduated_at, certificateCode: enr.certificate_code, ...(await standing(t, enr)) } : null,
        mentor: mentor ? { id: mentor.id, status: mentor.status, expertise: mentor.expertise, bio: mentor.bio, availability: mentor.availability, reviewNote: mentor.review_note } : null,
        mentees, teaching: teaching.map(s => ({ id: s.id, title: s.title, cohort: s.cohort, startsAt: s.starts_at, endsAt: s.ends_at, location: s.location, roster: s.roster })),
      };
    });
  });

  app.post('/apply', { schema: { tags: ['incubator'], body: z.object({ cohortId: uuid.optional(), businessId: uuid.optional(), businessIdea: z.string().trim().min(20).max(2000),
    stage: z.enum(STAGES), goals: z.string().trim().min(20).max(2000), needsFreeMembership: z.boolean().default(false) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      if (b.businessId) await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if (b.cohortId && !(await t.query(`select 1 from incubator_cohorts where id = $1 and status in ('planned','open')`, [b.cohortId])).rowCount) throw bad('cohort_closed', 'That cohort is not taking applications.');
      if ((await t.query(`select 1 from incubator_enrollments where user_id = $1 and status = 'enrolled'`, [a.userId])).rowCount) throw conflict('already_enrolled', 'You are already in a cohort.');
      if ((await t.query(`select 1 from incubator_applications where user_id = $1 and status = 'applied'`, [a.userId])).rowCount) throw conflict('already_applied', 'Your application is already with the incubator team.');
      const r = (await t.query(`insert into incubator_applications(user_id, business_id, cohort_id, business_idea, stage, goals, needs_free_membership) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [a.userId, b.businessId ?? null, b.cohortId ?? null, b.businessIdea, b.stage, b.goals, b.needsFreeMembership])).rows[0];
      await audit(t, { actor: a.userId, action: 'incubator.applied', targetType: 'incubator_application', targetId: r.id, businessId: b.businessId ?? null, detail: { stage: b.stage, cohortId: b.cohortId ?? null } });
      return { id: r.id, status: 'applied' };
    });
    return reply.code(201).send(out);
  });

  app.post('/applications/:id/withdraw', { schema: { tags: ['incubator'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update incubator_applications set status = 'withdrawn' where id = $1 and user_id = $2 and status = 'applied'`, [req.params.id, a.userId]);
      if (!r.rowCount) throw notFound('application');
      return { ok: true, status: 'withdrawn' };
    });
  });

  // Volunteer mentors and trainers are active members who offer their time.
  app.post('/mentor/apply', { schema: { tags: ['incubator'], body: z.object({ businessId: uuid.optional(), expertise: z.array(z.string().trim().min(2).max(60)).min(1).max(12),
    bio: z.string().trim().min(20).max(1500), availability: z.string().trim().max(300).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (b.businessId) await requireBizRole(t, b.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      const old = (await t.query('select * from incubator_mentors where user_id = $1', [a.userId])).rows[0];
      if (old?.status === 'approved') throw conflict('already_mentor', 'You are already an approved mentor.');
      if (old?.status === 'declined') throw conflict('mentor_declined', 'The incubator team declined this offer. Contact the incubator team.');
      const exp = [...new Set(b.expertise)];
      const r = old
        ? (await t.query(`update incubator_mentors set business_id = $2, expertise = $3, bio = $4, availability = $5, status = 'applied', applied_at = now() where id = $1 returning id`, [old.id, b.businessId ?? null, exp, b.bio, b.availability || null])).rows[0]
        : (await t.query(`insert into incubator_mentors(user_id, business_id, expertise, bio, availability) values ($1,$2,$3,$4,$5) returning id`, [a.userId, b.businessId ?? null, exp, b.bio, b.availability || null])).rows[0];
      await audit(t, { actor: a.userId, action: 'incubator.mentor_applied', targetType: 'incubator_mentor', targetId: r.id, businessId: b.businessId ?? null, detail: { expertise: exp } });
      return { id: r.id, status: 'applied' };
    });
    return reply.code(201).send(out);
  });

  // The mentor signs off a training item for their entrepreneur (or takes the sign-off back).
  app.post('/enrollments/:id/progress/:itemId', { schema: { tags: ['incubator'], params: z.object({ id: uuid, itemId: uuid }), body: z.object({ done: z.boolean(), note: z.string().trim().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const office = (await t.query(`select app.has_perm('incubator.manage') x`)).rows[0].x;
      const mine = (await t.query('select app.incubator_mentors_enrollment($1) x', [req.params.id])).rows[0].x;
      if (!office && !mine) throw forbidden('not_your_mentee', 'Only the assigned mentor or the incubator team signs off training.');
      const e = (await t.query(`select * from incubator_enrollments where id = $1`, [req.params.id])).rows[0];
      if (!e) throw notFound('enrollment');
      if (e.status !== 'enrolled') throw conflict('not_enrolled', 'This entrepreneur is no longer in training.');
      if (!(await t.query('select 1 from incubator_track_items where id = $1 and cohort_id = $2', [req.params.itemId, e.cohort_id])).rowCount) throw notFound('training item');
      if (req.body.done) await t.query(`insert into incubator_progress(enrollment_id, item_id, signed_off_by, note) values ($1,$2,$3,$4) on conflict (enrollment_id, item_id) do nothing`, [e.id, req.params.itemId, a.userId, req.body.note || null]);
      else await t.query('delete from incubator_progress where enrollment_id = $1 and item_id = $2', [e.id, req.params.itemId]);
      await audit(t, { actor: a.userId, action: req.body.done ? 'incubator.item_signed_off' : 'incubator.item_reopened', targetType: 'incubator_enrollment', targetId: e.id, detail: { itemId: req.params.itemId } });
      return { ok: true };
    });
  });

  // A trainer (or the office) marks who came to a session.
  app.post('/sessions/:id/attendance', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ enrollmentId: uuid, present: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const s = (await t.query(`select s.*, m.user_id trainer_user from incubator_sessions s left join incubator_mentors m on m.id = s.trainer_mentor_id where s.id = $1`, [req.params.id])).rows[0];
      const office = (await t.query(`select app.has_perm('incubator.manage') x`)).rows[0].x;
      if (!s || (!office && s.trainer_user !== a.userId)) throw forbidden('not_your_session', 'Only the trainer of this session or the incubator team marks attendance.');
      if (new Date(s.starts_at) > new Date()) throw conflict('session_not_started', 'Attendance is marked once the session has started.');
      if (!(await t.query(`select 1 from incubator_enrollments where id = $1 and cohort_id = $2 and status <> 'withdrawn'`, [req.body.enrollmentId, s.cohort_id])).rowCount) throw notFound('enrollment');
      await t.query(`insert into incubator_attendance(session_id, enrollment_id, present, marked_by) values ($1,$2,$3,$4)
        on conflict (session_id, enrollment_id) do update set present = excluded.present, marked_by = excluded.marked_by, marked_at = now()`, [s.id, req.body.enrollmentId, req.body.present, a.userId]);
      return { ok: true };
    });
  });

  // ------------------------------------------------------------------ incubator office
  app.get('/admin', { schema: { tags: ['incubator'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const counts = new Map((await t.query('select * from app.incubator_cohort_counts()')).rows.map(r => [r.cohort_id, r]));
      const cohorts = (await t.query(`select * from incubator_cohorts order by starts_on desc limit 50`)).rows;
      const track = (await t.query(`select * from incubator_track_items order by cohort_id, position`)).rows;
      const sessions = (await t.query(`select s.*, app.incubator_person(m.user_id) trainer from incubator_sessions s left join incubator_mentors m on m.id = s.trainer_mentor_id order by s.starts_at`)).rows;
      const apps = (await t.query(`select x.*, app.incubator_person(x.user_id) display_name, app.incubator_email(x.user_id) email, app.incubator_business(x.business_id) business, c.name cohort from incubator_applications x
        left join incubator_cohorts c on c.id = x.cohort_id where x.status = 'applied' order by x.applied_at`)).rows;
      const mentors = (await t.query(`select m.*, app.incubator_person(m.user_id) display_name, app.incubator_business(m.business_id) business from incubator_mentors m
        where m.status in ('applied','approved','paused') order by m.status, 2`)).rows;
      const enr = (await t.query(`select e.*, app.incubator_person(e.user_id) display_name, app.incubator_business(e.business_id) business, app.incubator_person(m.user_id) mentor from incubator_enrollments e
        left join incubator_mentors m on m.id = e.mentor_id where e.status <> 'withdrawn' order by 2`)).rows;
      const enrOut = await Promise.all(enr.map(async e => { const s = await standing(t, e); return { id: e.id, cohortId: e.cohort_id, name: e.display_name, business: e.business, mentor: e.mentor, mentorId: e.mentor_id,
        status: e.status, certificateCode: e.certificate_code, itemsDone: s.itemsDone, itemsTotal: s.itemsTotal, attendancePct: s.attendancePct, sessionsEnded: s.sessionsEnded }; }));
      return {
        cohorts: cohorts.map(c => ({ ...cohortOut(c, counts), track: track.filter(x => x.cohort_id === c.id).map(x => ({ id: x.id, position: x.position, title: x.title, description: x.description })),
          sessions: sessions.filter(s => s.cohort_id === c.id).map(s => ({ id: s.id, title: s.title, startsAt: s.starts_at, endsAt: s.ends_at, location: s.location, trainer: s.trainer })),
          enrollments: enrOut.filter(e => e.cohortId === c.id) })),
        applications: apps.map(x => ({ id: x.id, name: x.display_name, email: x.email, business: x.business, cohort: x.cohort, cohortId: x.cohort_id, stage: x.stage, businessIdea: x.business_idea,
          goals: x.goals, needsFreeMembership: x.needs_free_membership, appliedAt: x.applied_at })),
        mentors: mentors.map(m => ({ id: m.id, name: m.display_name, business: m.business, expertise: m.expertise, bio: m.bio, availability: m.availability, status: m.status, appliedAt: m.applied_at })),
      };
    });
  });

  const cohortBody = z.object({ name: z.string().trim().min(3).max(120), description: z.string().trim().max(2000).optional(), startsOn: day, endsOn: day,
    capacity: z.number().int().min(1).max(500).optional(), attendanceRequired: z.number().int().min(0).max(100).default(75) });
  app.post('/admin/cohorts', { schema: { tags: ['incubator'], body: cohortBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.endsOn <= b.startsOn) throw bad('ends_before_start', 'The last day must be after the first day.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const r = (await t.query(`insert into incubator_cohorts(name, description, starts_on, ends_on, capacity, attendance_required, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [b.name, b.description || null, b.startsOn, b.endsOn, b.capacity ?? null, b.attendanceRequired, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'incubator.cohort_created', targetType: 'incubator_cohort', targetId: r.id, detail: { name: b.name } });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });

  app.post('/admin/cohorts/:id/status', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['planned', 'open', 'running', 'finished', 'canceled']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const r = await t.query('update incubator_cohorts set status = $2 where id = $1', [req.params.id, req.body.status]);
      if (!r.rowCount) throw notFound('cohort');
      await audit(t, { actor: a.userId, action: 'incubator.cohort_status', targetType: 'incubator_cohort', targetId: req.params.id, detail: { status: req.body.status } });
      return { ok: true };
    });
  });

  // The training track: one item per line, in order. Items already signed off for someone stay; the rest are replaced.
  app.post('/admin/cohorts/:id/track', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(3).max(160), description: z.string().trim().max(1000).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      if (!(await t.query('select 1 from incubator_cohorts where id = $1', [req.params.id])).rowCount) throw notFound('cohort');
      const pos = (await t.query('select coalesce(max(position), 0) + 1 n from incubator_track_items where cohort_id = $1', [req.params.id])).rows[0].n;
      if (pos > 100) throw bad('track_full', 'A training track holds up to 100 items.');
      const r = (await t.query('insert into incubator_track_items(cohort_id, position, title, description) values ($1,$2,$3,$4) returning id', [req.params.id, pos, req.body.title, req.body.description || null])).rows[0];
      await audit(t, { actor: a.userId, action: 'incubator.track_item_added', targetType: 'incubator_cohort', targetId: req.params.id, detail: { title: req.body.title } });
      return { ok: true, id: r.id, position: pos };
    });
  });

  app.post('/admin/cohorts/:id/sessions', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ title: z.string().trim().min(3).max(160), description: z.string().trim().max(2000).optional(),
    startsAt: z.string().datetime(), endsAt: z.string().datetime(), location: z.string().trim().max(300).optional(), trainerMentorId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (new Date(b.endsAt) <= new Date(b.startsAt)) throw bad('ends_before_start', 'The session must end after it starts.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      if (!(await t.query('select 1 from incubator_cohorts where id = $1', [req.params.id])).rowCount) throw notFound('cohort');
      if (b.trainerMentorId && !(await t.query(`select 1 from incubator_mentors where id = $1 and status = 'approved'`, [b.trainerMentorId])).rowCount) throw bad('trainer_not_approved', 'Pick an approved mentor to train this session.');
      const r = (await t.query(`insert into incubator_sessions(cohort_id, title, description, starts_at, ends_at, location, trainer_mentor_id, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [req.params.id, b.title, b.description || null, b.startsAt, b.endsAt, b.location || null, b.trainerMentorId ?? null, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'incubator.session_added', targetType: 'incubator_cohort', targetId: req.params.id, detail: { title: b.title, startsAt: b.startsAt } });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });

  app.post('/admin/applications/:id/decision', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['accept', 'decline']), cohortId: uuid.optional(), note: z.string().trim().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const x = (await t.query(`select * from incubator_applications where id = $1 for update`, [req.params.id])).rows[0];
      if (!x) throw notFound('application');
      if (x.status !== 'applied') throw conflict('already_decided', 'This application has already been decided.');
      let enrollmentId: string | null = null;
      if (b.decision === 'accept') {
        const cid = b.cohortId ?? x.cohort_id;
        if (!cid) throw bad('cohort_required', 'Pick the cohort this entrepreneur joins.');
        const c = (await t.query(`select * from incubator_cohorts where id = $1 for update`, [cid])).rows[0];
        if (!c || ['finished', 'canceled'].includes(c.status)) throw bad('cohort_closed', 'That cohort is not taking entrepreneurs.');
        const n = (await t.query(`select count(*)::int n from incubator_enrollments where cohort_id = $1 and status <> 'withdrawn'`, [cid])).rows[0].n;
        if (c.capacity && n >= c.capacity) throw conflict('cohort_full', 'That cohort is full.');
        enrollmentId = (await t.query(`insert into incubator_enrollments(cohort_id, user_id, business_id, application_id) values ($1,$2,$3,$4) on conflict (cohort_id, user_id) do nothing returning id`,
          [cid, x.user_id, x.business_id, x.id])).rows[0]?.id ?? null;
        if (!enrollmentId) throw conflict('already_enrolled', 'This entrepreneur is already in that cohort.');
        await t.query(`update incubator_applications set cohort_id = $2 where id = $1`, [x.id, cid]);
      }
      await t.query(`update incubator_applications set status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4 where id = $1`, [x.id, b.decision === 'accept' ? 'accepted' : 'declined', a.userId, b.note || null]);
      await notify(t, { userId: x.user_id, event: 'incubator.decision', title: b.decision === 'accept' ? 'You are in THE NET Incubator' : 'About your THE NET Incubator application',
        body: b.decision === 'accept' ? 'Your cohort, mentor and training schedule are on your Incubator page.' : (b.note || 'The incubator team could not take you into this cohort.'), link: '/portal/incubator', dedupeKey: `inc-app:${x.id}` });
      await audit(t, { actor: a.userId, action: 'incubator.application_' + (b.decision === 'accept' ? 'accepted' : 'declined'), targetType: 'incubator_application', targetId: x.id, businessId: x.business_id, detail: { note: b.note ?? null, enrollmentId } });
      return { ok: true, status: b.decision === 'accept' ? 'accepted' : 'declined', enrollmentId };
    });
  });

  app.post('/admin/mentors/:id/decision', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['approve', 'decline', 'pause']), note: z.string().trim().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const status = b.decision === 'approve' ? 'approved' : b.decision === 'decline' ? 'declined' : 'paused';
      const m = (await t.query(`update incubator_mentors set status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4 where id = $1 returning user_id`, [req.params.id, status, a.userId, b.note || null])).rows[0];
      if (!m) throw notFound('mentor');
      await notify(t, { userId: m.user_id, event: 'incubator.mentor', title: status === 'approved' ? 'You are an approved THE NET Incubator mentor' : status === 'paused' ? 'Your mentoring is paused' : 'About your offer to mentor',
        body: status === 'approved' ? 'Thank you for volunteering. Your entrepreneurs and sessions show on your Incubator page.' : (b.note || ''), link: '/portal/incubator', dedupeKey: `inc-mentor:${req.params.id}:${status}:${Date.now()}` });
      await audit(t, { actor: a.userId, action: 'incubator.mentor_' + status, targetType: 'incubator_mentor', targetId: req.params.id, detail: { note: b.note ?? null } });
      return { ok: true, status };
    });
  });

  app.post('/admin/enrollments/:id/mentor', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ mentorId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const m = (await t.query(`select * from incubator_mentors where id = $1 and status = 'approved'`, [req.body.mentorId])).rows[0];
      if (!m) throw bad('mentor_not_approved', 'Pick an approved mentor.');
      const e = (await t.query(`update incubator_enrollments set mentor_id = $2 where id = $1 and status = 'enrolled' returning user_id`, [req.params.id, m.id])).rows[0];
      if (!e) throw notFound('enrollment');
      if (e.user_id === m.user_id) throw bad('own_mentor', 'A person cannot mentor themselves.');
      await notify(t, { userId: m.user_id, event: 'incubator.mentor', title: 'A new entrepreneur to mentor', body: 'Their training track is on your Incubator page.', link: '/portal/incubator', dedupeKey: `inc-assign:${req.params.id}:${m.id}` });
      await audit(t, { actor: a.userId, action: 'incubator.mentor_assigned', targetType: 'incubator_enrollment', targetId: req.params.id, detail: { mentorId: m.id } });
      return { ok: true };
    });
  });

  // Graduation: every training item signed off and the cohort's attendance bar met at the sessions that have ended.
  app.post('/admin/enrollments/:id/graduate', { schema: { tags: ['incubator'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const e = (await t.query(`select e.*, c.attendance_required, c.name cohort from incubator_enrollments e join incubator_cohorts c on c.id = e.cohort_id where e.id = $1 for update of e`, [req.params.id])).rows[0];
      if (!e) throw notFound('enrollment');
      if (e.status !== 'enrolled') throw conflict('not_enrolled', 'Only an entrepreneur in training can graduate.');
      const s = await standing(t, e);
      if (!s.itemsTotal) throw conflict('no_training_track', 'Add the training track before anyone graduates.');
      if (s.itemsDone < s.itemsTotal) throw conflict('training_not_finished', `${s.itemsTotal - s.itemsDone} of ${s.itemsTotal} training items are not signed off yet.`);
      if (s.attendancePct < e.attendance_required) throw conflict('attendance_short', `Attendance is ${s.attendancePct}%. This cohort needs ${e.attendance_required}%.`);
      const c = code();
      await t.query(`update incubator_enrollments set status = 'graduated', graduated_at = now(), graduated_by = $2, certificate_code = $3 where id = $1`, [e.id, a.userId, c]);
      await notify(t, { userId: e.user_id, event: 'incubator.graduated', title: `You graduated from THE NET Incubator, ${e.cohort}`, body: 'Your certificate is ready, and your business page shows the Incubator graduate badge.',
        link: `/incubator/certificate/${c}`, dedupeKey: `inc-grad:${e.id}` });
      await audit(t, { actor: a.userId, action: 'incubator.graduated', targetType: 'incubator_enrollment', targetId: e.id, businessId: e.business_id, detail: { certificate: c, itemsDone: s.itemsDone, attendancePct: s.attendancePct } });
      return { ok: true, status: 'graduated', certificateCode: c };
    });
  });

  app.post('/admin/enrollments/:id/withdraw', { schema: { tags: ['incubator'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'incubator.manage');
      const r = await t.query(`update incubator_enrollments set status = 'withdrawn', withdrawn_reason = $2 where id = $1 and status = 'enrolled'`, [req.params.id, req.body.reason]);
      if (!r.rowCount) throw notFound('enrollment');
      await audit(t, { actor: a.userId, action: 'incubator.withdrawn', targetType: 'incubator_enrollment', targetId: req.params.id, detail: { reason: req.body.reason } });
      return { ok: true };
    });
  });
};
