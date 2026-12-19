import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { appointmentIcs } from '../../lib/ics.js';
import type { Tx } from '../../db.js';
import { emit } from '../../lib/workflows/engine.js';

// RR-114 (C21-0286, 0292, 0299, 0301, 0302; matching member app R-119): appointments with a CRM contact, and the member record on a
// contact linked to a member. Appointments: title, Central date and time, 5 to 480 minutes, in person, phone call or video call, an address
// or phone, an https video link and notes. A new time cannot be in the past. A scheduled appointment can be edited or marked held, no-show
// or canceled; closed ones stay as they are. Every change is logged to the contact's timeline. The member record reads only what the
// signed-in member can already see, under their own row security.
const uuid = z.string().uuid();
const TZ = 'America/Chicago';
const MODES = ['in_person', 'phone', 'video'] as const;
const MODE_LABEL: Record<string, string> = { in_person: 'in person', phone: 'phone call', video: 'video call' };
const STATUS_LABEL: Record<string, string> = { held: 'Held', no_show: 'No-show', canceled: 'Canceled' };
const when = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) + ' Central';
const fields = {
  title: z.string().trim().min(1).max(160), startsAt: z.string().datetime({ offset: true }), durationMin: z.number().int().min(5).max(480), mode: z.enum(MODES),
  location: z.string().trim().max(300), videoUrl: z.union([z.string().regex(/^https:\/\//).max(500), z.literal('')]), notes: z.string().trim().max(2000),
};

async function role(t: Tx, businessId: string) {
  const r = (await t.query('select app.biz_role($1) as r, app.admin_granted($1) as g', [businessId])).rows[0];
  if (!r.r && !r.g) throw forbidden();
  return r.r as string | null;
}
const view = (a: any) => ({ id: a.id, contactId: a.contact_id, contactName: a.contact_name ?? null, title: a.title, startsAt: new Date(a.starts_at).toISOString(),
  durationMin: a.duration_min, mode: a.mode, location: a.location, videoUrl: a.video_url, notes: a.notes, status: a.status, updatedAt: new Date(a.updated_at).toISOString() });
const SEL = `select a.*, nullif(trim(concat_ws(' ', c.first_name, c.last_name)), '') as contact_name from crm_appointments a join crm_contacts c on c.id = a.contact_id`;

export const crmAppointmentRoutes: FastifyPluginAsyncZod = async (app) => {
  const P = z.object({ businessId: uuid });
  const log = (t: Tx, a: any, body: string, actor: string) => t.query(`insert into crm_activities(business_id, contact_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,'meeting',$3,$4,$5)`,
    [a.business_id, a.contact_id, body, actor, a.owner_user_id]);
  const describe = (a: any) => `${a.title}, ${when(new Date(a.starts_at))}, ${a.duration_min} minutes, ${MODE_LABEL[a.mode]}${a.location ? `, ${a.location}` : ''}${a.video_url ? `, ${a.video_url}` : ''}`;

  app.get('/:businessId/appointments', { schema: { tags: ['crm'], params: P, querystring: z.object({ when: z.enum(['upcoming', 'past', 'all']).default('upcoming'), contactId: uuid.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const w = req.query.when;
      const cond = w === 'upcoming' ? `a.status = 'scheduled' and a.starts_at + make_interval(mins => a.duration_min) >= now()` : w === 'past' ? `not (a.status = 'scheduled' and a.starts_at + make_interval(mins => a.duration_min) >= now())` : 'true';
      const r = await t.query(`${SEL} where a.business_id = $1 and ($2::uuid is null or a.contact_id = $2) and ${cond} order by a.starts_at ${w === 'upcoming' ? 'asc' : 'desc'} limit 300`, [req.params.businessId, req.query.contactId ?? null]);
      return { when: w, timeZone: TZ, appointments: r.rows.map(view) };
    });
  });

  app.post('/:businessId/appointments', { schema: { tags: ['crm'], params: P, body: z.object({ contactId: uuid, title: fields.title, startsAt: fields.startsAt, durationMin: fields.durationMin.default(30),
    mode: fields.mode, location: fields.location.optional(), videoUrl: fields.videoUrl.optional(), notes: fields.notes.optional() }) } }, async (req, reply) => {
    const u = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager', 'sales_rep'].includes(r ?? '')) throw forbidden();
      const c = (await t.query('select id, owner_user_id from crm_contacts where id = $1 and business_id = $2 and merged_into is null', [b.contactId, req.params.businessId])).rows[0];
      if (!c) throw notFound('contact');
      if (new Date(b.startsAt).getTime() <= Date.now()) throw bad('appointment_in_past', 'Choose a time that has not passed yet.');
      const a = (await t.query(`insert into crm_appointments(business_id, contact_id, title, starts_at, duration_min, mode, location, video_url, notes, owner_user_id, created_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`, [req.params.businessId, b.contactId, b.title, b.startsAt, b.durationMin, b.mode, b.location || null, b.videoUrl || null, b.notes || null,
        c.owner_user_id ?? (r === 'sales_rep' ? u.userId : null), u.userId])).rows[0];
      await log(t, a, `Appointment scheduled: ${describe(a)}`, u.userId);
      await emit(t, req.params.businessId, 'appointment.booked', { contactId: a.contact_id, payload: { appointmentId: a.id, title: a.title, startsAt: new Date(a.starts_at).toISOString(), mode: a.mode } });
      return view(a);
    });
    return reply.code(201).send(out);
  });

  app.patch('/:businessId/appointments/:id', { schema: { tags: ['crm'], params: P.extend({ id: uuid }), body: z.object({ title: fields.title.optional(), startsAt: fields.startsAt.optional(),
    durationMin: fields.durationMin.optional(), mode: fields.mode.optional(), location: fields.location.optional(), videoUrl: fields.videoUrl.optional(), notes: fields.notes.optional(),
    status: z.enum(['held', 'no_show', 'canceled']).optional() }) } }, async (req) => {
    const u = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      if (!['owner', 'manager', 'sales_rep'].includes(r ?? '')) throw forbidden();
      const cur = (await t.query('select * from crm_appointments where id = $1 and business_id = $2 for update', [req.params.id, req.params.businessId])).rows[0];
      if (!cur) throw notFound('appointment');
      if (cur.status !== 'scheduled') throw bad('appointment_closed', 'This appointment is already closed.');
      const edits = Object.keys(b).filter(k => k !== 'status' && (b as any)[k] !== undefined);
      if (!edits.length && !b.status) throw bad('nothing_to_change', 'Nothing to change.');
      if (b.startsAt && new Date(b.startsAt).getTime() !== new Date(cur.starts_at).getTime() && new Date(b.startsAt).getTime() <= Date.now()) throw bad('appointment_in_past', 'Choose a time that has not passed yet.');
      const a = (await t.query(`update crm_appointments set title = coalesce($3, title), starts_at = coalesce($4, starts_at), duration_min = coalesce($5, duration_min), mode = coalesce($6, mode),
          location = case when $7::text is null then location else nullif($7, '') end, video_url = case when $8::text is null then video_url else nullif($8, '') end,
          notes = case when $9::text is null then notes else nullif($9, '') end, status = coalesce($10, status)
        where id = $1 and business_id = $2 returning *`, [req.params.id, req.params.businessId, b.title ?? null, b.startsAt ?? null, b.durationMin ?? null, b.mode ?? null,
        b.location ?? null, b.videoUrl ?? null, b.notes ?? null, b.status ?? null])).rows[0];
      if (!a) throw forbidden();
      if (edits.length) await log(t, a, `Appointment changed: ${describe(a)}`, u.userId);
      if (b.status) {
        await log(t, a, `Appointment marked ${STATUS_LABEL[b.status]}: ${a.title}, ${when(new Date(a.starts_at))}`, u.userId);
        await emit(t, req.params.businessId, 'appointment.status', { contactId: a.contact_id, payload: { appointmentId: a.id, title: a.title, status: b.status } });
      }
      return view(a);
    });
  });

  app.get('/:businessId/appointments/:id/ics', { schema: { tags: ['crm'], params: P.extend({ id: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const a = await app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      return (await t.query('select * from crm_appointments where id = $1 and business_id = $2', [req.params.id, req.params.businessId])).rows[0];
    });
    if (!a) throw notFound('appointment');
    const ics = appointmentIcs({ id: a.id, title: a.title, startsAt: new Date(a.starts_at), durationMin: a.duration_min, location: a.location, videoUrl: a.video_url, notes: a.notes, status: a.status, updatedAt: new Date(a.updated_at) });
    return reply.header('cache-control', 'private, no-store').header('content-disposition', `attachment; filename="appointment-${a.id.slice(0, 8)}.ics"`).type('text/calendar; charset=utf-8').send(ics);
  });

  // The member record on a contact linked to a member: only what the signed-in member can already see, read under their own row security.
  app.get('/:businessId/contacts/:contactId/member-record', { schema: { tags: ['crm'], params: P.extend({ contactId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId);
      const c = (await t.query('select id, linked_user_id from crm_contacts where id = $1 and business_id = $2', [req.params.contactId, req.params.businessId])).rows[0];
      if (!c) throw notFound('contact');
      if (!c.linked_user_id) return { linked: false };
      const m = c.linked_user_id; const biz = req.params.businessId;
      const standing = (await t.query('select app.member_in_standing($1) ok', [m])).rows[0].ok as boolean;
      // RR-126 (S25-0569): a member in the dues grace period stays in good standing; the record says since when dues are past due.
      const grace = (await t.query(`select business_name, to_char(paid_through + 1, 'YYYY-MM-DD') since, to_char(last_grace_day, 'YYYY-MM-DD') last from app.member_dues_grace($1)`, [m])).rows;
      const events = (await t.query(`select e.id, e.title, e.starts_at, r.status, r.checked_in_at from event_registrations r join events e on e.id = r.event_id
        where r.user_id = $1 and e.organizer_business_id = $2 order by e.starts_at desc limit 20`, [m, biz])).rows;
      const posts = (await t.query(`select id, body, published_at from posts where author_user_id = $1 and status = 'published' order by published_at desc limit 5`, [m])).rows;
      const postCount = (await t.query(`select count(*)::int n from posts where author_user_id = $1 and status = 'published'`, [m])).rows[0].n;
      const discussions = (await t.query(`select id, title, created_at from discussions where author_user_id = $1 and removed_at is null
        and (community_id is null or app.community_member(community_id)) order by created_at desc limit 5`, [m])).rows;
      const replies = (await t.query(`select count(*)::int n from discussion_replies r join discussions d on d.id = r.discussion_id where r.author_user_id = $1 and r.removed_at is null
        and d.removed_at is null and (d.community_id is null or app.community_member(d.community_id))`, [m])).rows[0].n;
      const communities = (await t.query(`select c.id, c.name, c.slug from industry_community_members cm join industry_communities c on c.id = cm.community_id
        where cm.user_id = $1 and c.status = 'active' order by c.name`, [m])).rows;
      const inquiries = (await t.query(`select i.id, i.kind, i.status, i.created_at, l.name listing from listing_inquiries i left join listings l on l.id = i.listing_id
        where i.business_id = $1 and i.from_user_id = $2 order by i.created_at desc limit 20`, [biz, m])).rows;
      // Classroom: certificates of completion are open to anyone holding the number; lesson completions come from the points record, which
      // members in good standing can read. Course titles come back only for courses the viewer can see.
      const courses = (await t.query(`select ce.certificate_no, ce.issued_at, co.title from certificates ce left join courses co on co.id = ce.course_id
        where ce.user_id = $1 order by ce.issued_at desc limit 20`, [m])).rows;
      const lessons = (await t.query(`select count(*)::int n from point_ledger where user_id = $1 and event_key = 'lesson_completed'`, [m])).rows[0].n;
      return {
        linked: true, membership: standing ? 'in_good_standing' : 'not_in_good_standing',
        duesGrace: grace.map(g => ({ business: g.business_name, pastDueSince: g.since, lastDay: g.last })),
        events: events.map(e => ({ id: e.id, title: e.title, startsAt: new Date(e.starts_at).toISOString(), status: e.status, checkedInAt: e.checked_in_at ? new Date(e.checked_in_at).toISOString() : null })),
        posts: { count: postCount, recent: posts.map(p => ({ id: p.id, excerpt: String(p.body).slice(0, 160), publishedAt: p.published_at ? new Date(p.published_at).toISOString() : null })) },
        discussions: { count: (await t.query(`select count(*)::int n from discussions where author_user_id = $1 and removed_at is null and (community_id is null or app.community_member(community_id))`, [m])).rows[0].n,
          replies, recent: discussions.map(d => ({ id: d.id, title: d.title, createdAt: new Date(d.created_at).toISOString() })) },
        communities: communities.map(x => ({ id: x.id, name: x.name, slug: x.slug })),
        inquiries: inquiries.map(i => ({ id: i.id, kind: i.kind, status: i.status, listing: i.listing, createdAt: new Date(i.created_at).toISOString() })),
        classroom: { lessonsCompleted: lessons, courses: courses.map(x => ({ certificateNo: x.certificate_no, title: x.title ?? null, completedAt: new Date(x.issued_at).toISOString() })) },
      };
    });
  });
};
