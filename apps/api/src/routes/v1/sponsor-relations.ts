// RR-192 (sponsor program build list items 3 and 4): the sponsor side of the CRM.
// A named sponsor manager for each sponsor, a touchpoint log, a feedback form twice a year, and an introduction log.
// The office introduces a sponsor only to member businesses that said yes to sponsor introductions; the member answers,
// and the sponsor sees the introduction only after the member accepts it. Notices are in-app only.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { bad, notFound } from '../../lib/errors.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { audit } from '../../lib/audit.js';
import type { Tx } from '../../db.js';

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TODAY = `(now() at time zone 'America/Chicago')::date`;

async function officeUsers(t: Tx) {
  return (await t.query(`select distinct a.user_id from admin_role_assignments a join admin_roles r on r.id = a.role_id where a.revoked_at is null
    and ('*' = any(r.permissions) or 'sponsors.manage' = any(r.permissions)) and (a.association_id is null or a.association_id = app.cur_assoc())`)).rows.map(r => r.user_id as string);
}
async function leads(t: Tx, biz: string) {
  return (await t.query('select * from app.biz_leads($1) as u', [biz])).rows.map(r => r.u as string);
}
const introView = (x: any) => ({ id: x.id, sponsorBusinessId: x.sponsor_business_id, memberBusinessId: x.member_business_id, sponsor: x.sponsor, member: x.member,
  purpose: x.purpose, status: x.status, createdAt: x.created_at, answeredAt: x.answered_at, declineNote: x.decline_note });
const INTRO_SELECT = `select i.*, n.sponsor, n.member from sponsor_introductions i cross join lateral app.sponsor_intro_names(i.id) n`;

export const sponsorRelationRoutes: FastifyPluginAsyncZod = async app => {
  // The people who can manage sponsors, for the sponsor manager picker.
  app.get('/sponsors/office-people', { schema: { tags: ['sponsors'] } }, async req => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const ids = await officeUsers(t);
      const people = await app.db.system(s => s.query('select id, display_name from users where id = any($1) order by display_name', [ids]));
      return { people: people.rows.map(p => ({ id: p.id, name: p.display_name })) };
    });
  });

  app.put('/sponsors/:businessId/manager', { schema: { tags: ['sponsors'], params: z.object({ businessId: uuid }), body: z.object({ managerId: uuid }) } }, async req => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      if (!(await officeUsers(t)).includes(req.body.managerId)) throw bad('manager_not_office', 'Choose someone on the sponsorship office team.');
      await t.query(`insert into sponsor_managers(business_id, manager_id, assigned_by) values ($1,$2,$3)
        on conflict (association_id, business_id) do update set manager_id = excluded.manager_id, assigned_by = excluded.assigned_by, assigned_at = now()`, [req.params.businessId, req.body.managerId, a.userId]);
      await audit(t, { actor: a.userId, action: 'sponsor.manager_assigned', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId, detail: { managerId: req.body.managerId } });
      return { ok: true };
    });
  });

  // Everything the office keeps on one sponsor: manager, touchpoints, feedback and introductions with this quarter's count.
  app.get('/sponsors/:businessId/relationship', { schema: { tags: ['sponsors'], params: z.object({ businessId: uuid }) } }, async req => {
    req.requireUser(); const biz = req.params.businessId;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const b = (await t.query('select display_name from businesses where id = $1', [biz])).rows[0];
      if (!b) throw notFound('business');
      const mgr = (await t.query('select * from app.sponsor_manager_of($1)', [biz])).rows[0];
      const touch = (await t.query(`select p.*, to_char(p.happened_on, 'YYYY-MM-DD') day_s, (select display_name from users where id = p.created_by) by_name from sponsor_touchpoints p
        where p.business_id = $1 order by p.happened_on desc, p.created_at desc limit 100`, [biz])).rows;
      const fb = (await t.query(`select f.*, (select display_name from users where id = f.submitted_by) by_name from sponsor_feedback f where f.business_id = $1 order by f.period desc`, [biz])).rows;
      const intros = (await t.query(`${INTRO_SELECT} where i.sponsor_business_id = $1 order by i.created_at desc limit 100`, [biz])).rows;
      const quota = (await t.query(`select max(st.intros_per_quarter) lim,
        (select count(*) from sponsor_introductions i where i.sponsor_business_id = $1 and date_trunc('quarter', i.created_at at time zone 'America/Chicago') = date_trunc('quarter', now() at time zone 'America/Chicago'))::int used
        from sponsor_agreements g join sponsor_tiers st on st.key = g.tier_key and st.association_id = g.association_id where g.business_id = $1 and g.status = 'active'`, [biz])).rows[0];
      return {
        business: b.display_name, active: (await t.query('select app.sponsor_active($1) a', [biz])).rows[0].a as boolean,
        manager: mgr ? { id: mgr.manager_id, name: mgr.name } : null,
        touchpoints: touch.map(p => ({ id: p.id, kind: p.kind, happenedOn: p.day_s, note: p.note, by: p.by_name })),
        feedback: fb.map(f => ({ id: f.id, period: f.period, goalsMet: f.goals_met, mostValue: f.most_value, change: f.change, by: f.by_name, submittedAt: f.submitted_at })),
        introductions: intros.map(introView), introsThisQuarter: quota?.used ?? 0, introsPerQuarter: quota?.lim ?? null,
      };
    });
  });

  app.post('/sponsors/touchpoints', { schema: { tags: ['sponsors'], body: z.object({ businessId: uuid.optional(), inquiryId: uuid.optional(),
    kind: z.enum(['call', 'meeting', 'email', 'event', 'review', 'report', 'other']), happenedOn: day, note: z.string().trim().min(2).max(2000) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!!b.businessId === !!b.inquiryId) throw bad('touchpoint_target', 'Log the touchpoint on one sponsor or one inquiry.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      if ((await t.query(`select $1::date > ${TODAY} f`, [b.happenedOn])).rows[0].f) throw bad('touchpoint_future', 'A touchpoint is logged on or after the day it happened.');
      const id = randomUUID();
      await t.query('insert into sponsor_touchpoints(id, business_id, inquiry_id, kind, happened_on, note, created_by) values ($1,$2,$3,$4,$5,$6,$7)',
        [id, b.businessId ?? null, b.inquiryId ?? null, b.kind, b.happenedOn, b.note, a.userId]);
      return { id };
    });
    return reply.code(201).send(out);
  });
  app.get('/sponsors/inquiries/:id/touchpoints', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }) } }, async req => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const r = (await t.query(`select p.*, to_char(p.happened_on, 'YYYY-MM-DD') day_s from sponsor_touchpoints p where p.inquiry_id = $1 order by p.happened_on desc, p.created_at desc`, [req.params.id])).rows;
      return { touchpoints: r.map(p => ({ id: p.id, kind: p.kind, happenedOn: p.day_s, note: p.note })) };
    });
  });

  // The sponsor's own view: who its manager is, whether this half's feedback form is open, and the introductions members accepted.
  app.get('/sponsors/my-relationship', { schema: { tags: ['sponsors'], querystring: z.object({ businessId: uuid }) } }, async req => {
    req.requireUser(); const biz = req.query.businessId;
    return app.db.tx(req.ctx(), async t => {
      const role = await requireBizRole(t, biz, ['owner', 'manager', 'staff', 'viewer']);
      const mgr = (await t.query('select * from app.sponsor_manager_of($1)', [biz])).rows[0];
      const period = (await t.query(`select app.half_year(${TODAY}) p`)).rows[0].p as string;
      const active = (await t.query('select app.sponsor_active($1) a', [biz])).rows[0].a as boolean;
      const done = (await t.query('select period, goals_met, submitted_at from sponsor_feedback where business_id = $1 order by period desc', [biz])).rows;
      const intros = (await t.query(`${INTRO_SELECT} where i.sponsor_business_id = $1 and i.status = 'accepted' order by i.answered_at desc limit 100`, [biz])).rows;
      return { manager: mgr ? mgr.name : null, active, period, feedbackDue: active && !done.some(d => d.period === period), canAnswer: ['owner', 'manager'].includes(role),
        feedback: done.map(d => ({ period: d.period, goalsMet: d.goals_met, submittedAt: d.submitted_at })), introductions: intros.map(introView) };
    });
  });

  app.post('/sponsors/feedback', { schema: { tags: ['sponsors'], body: z.object({ businessId: uuid, goalsMet: z.enum(['yes', 'partly', 'no']),
    mostValue: z.string().trim().max(2000).optional(), change: z.string().trim().max(2000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ['owner', 'manager']);
      if (!(await t.query('select app.sponsor_active($1) a', [b.businessId])).rows[0].a) throw bad('sponsor_not_active', 'The feedback form is for sponsors with an active agreement.');
      const period = (await t.query(`select app.half_year(${TODAY}) p`)).rows[0].p as string;
      if ((await t.query('select 1 from sponsor_feedback where business_id = $1 and period = $2', [b.businessId, period])).rowCount) throw bad('feedback_already_sent', 'Your feedback for this half of the year is already in. Thank you.');
      const id = randomUUID();
      await t.query('insert into sponsor_feedback(id, business_id, period, goals_met, most_value, change, submitted_by) values ($1,$2,$3,$4,$5,$6,$7)',
        [id, b.businessId, period, b.goalsMet, b.mostValue || null, b.change || null, a.userId]);
      return { id, period };
    });
    await app.db.system(async s => {
      const name = (await s.query('select display_name from businesses where id = $1', [b.businessId])).rows[0]?.display_name ?? 'A sponsor';
      const mgr = (await s.query('select manager_id from sponsor_managers where business_id = $1', [b.businessId])).rows[0]?.manager_id as string | undefined;
      const to = mgr ? [mgr] : (await s.query(`select distinct a.user_id from admin_role_assignments a join admin_roles r on r.id = a.role_id join businesses b on b.id = $1 where a.revoked_at is null
        and ('*' = any(r.permissions) or 'sponsors.manage' = any(r.permissions)) and (a.association_id is null or a.association_id = b.association_id)`, [b.businessId])).rows.map(r => r.user_id as string);
      for (const u of to) await notify(s, { userId: u, event: 'sponsor.feedback', title: `${name} sent its sponsor feedback for ${out.period}`, link: `/portal/sponsors?view=office&rel=${b.businessId}`, dedupeKey: `spfb:${out.id}:${u}` });
    });
    return reply.code(201).send(out);
  });

  // Members choose whether the office may introduce them to sponsors.
  app.get('/sponsors/intro-prefs', { schema: { tags: ['sponsors'], querystring: z.object({ businessId: uuid }) } }, async req => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const role = await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'staff', 'viewer']);
      const p = (await t.query('select open, updated_at from sponsor_intro_prefs where business_id = $1', [req.query.businessId])).rows[0];
      const forYou = (await t.query(`${INTRO_SELECT} where i.member_business_id = $1 order by (i.status = 'proposed') desc, i.created_at desc limit 50`, [req.query.businessId])).rows;
      return { open: p?.open ?? false, updatedAt: p?.updated_at ?? null, canChange: ['owner', 'manager'].includes(role), introductions: forYou.map(introView) };
    });
  });
  app.put('/sponsors/intro-prefs', { schema: { tags: ['sponsors'], body: z.object({ businessId: uuid, open: z.boolean() }) } }, async req => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner', 'manager']);
      await t.query(`insert into sponsor_intro_prefs(business_id, open, updated_by) values ($1,$2,$3)
        on conflict (association_id, business_id) do update set open = excluded.open, updated_by = excluded.updated_by, updated_at = now()`, [req.body.businessId, req.body.open, a.userId]);
      await audit(t, { actor: a.userId, action: req.body.open ? 'sponsor.intros_opened' : 'sponsor.intros_closed', targetType: 'business', targetId: req.body.businessId, businessId: req.body.businessId });
      return { open: req.body.open };
    });
  });

  // Office: member businesses that said yes to sponsor introductions.
  app.get('/sponsors/intro-candidates', { schema: { tags: ['sponsors'], querystring: z.object({ sponsorBusinessId: uuid, q: z.string().trim().max(80).optional() }) } }, async req => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const r = (await t.query(`select b.id, b.display_name from sponsor_intro_prefs p join businesses b on b.id = p.business_id
        where p.open and b.id <> $1 and app.biz_listed(b.id) and ($2::text is null or b.display_name ilike '%' || $2 || '%')
        and not exists (select 1 from sponsor_introductions i where i.sponsor_business_id = $1 and i.member_business_id = b.id and i.status = 'proposed')
        order by b.display_name limit 100`, [req.query.sponsorBusinessId, req.query.q || null])).rows;
      return { businesses: r.map(x => ({ id: x.id, name: x.display_name })) };
    });
  });

  app.post('/sponsors/introductions', { schema: { tags: ['sponsors'], body: z.object({ sponsorBusinessId: uuid, memberBusinessId: uuid, purpose: z.string().trim().min(10).max(1000) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const id = randomUUID();
      await t.query('insert into sponsor_introductions(id, sponsor_business_id, member_business_id, purpose, made_by) values ($1,$2,$3,$4,$5)', [id, b.sponsorBusinessId, b.memberBusinessId, b.purpose, a.userId]);
      const n = (await t.query('select * from app.sponsor_intro_names($1)', [id])).rows[0];
      for (const u of await leads(t, b.memberBusinessId))
        await notify(t, { userId: u, event: 'sponsor.intro', title: `THE NET would like to introduce you to sponsor ${n.sponsor}`, link: '/portal/sponsors#introductions', dedupeKey: `spintro:${id}:${u}` });
      await audit(t, { actor: a.userId, action: 'sponsor.intro_made', targetType: 'sponsor_introduction', targetId: id, businessId: b.sponsorBusinessId, detail: { member: b.memberBusinessId } });
      return { id, status: 'proposed' };
    });
    return reply.code(201).send(out);
  });

  app.post('/sponsors/introductions/:id/answer', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['accept', 'decline']),
    note: z.string().trim().max(500).optional() }) } }, async req => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const x = (await t.query('select * from sponsor_introductions where id = $1', [req.params.id])).rows[0];
      if (!x) throw notFound('introduction');
      await requireBizRole(t, x.member_business_id, ['owner', 'manager']);
      if (x.status !== 'proposed') throw bad('sponsor_intro_answered', 'This introduction already has an answer.');
      const status = b.decision === 'accept' ? 'accepted' : 'declined';
      await t.query('update sponsor_introductions set status = $2, answered_by = $3, answered_at = now(), decline_note = $4 where id = $1',
        [x.id, status, a.userId, status === 'declined' ? (b.note || null) : null]);
      const n = (await t.query('select * from app.sponsor_intro_names($1)', [x.id])).rows[0];
      await app.db.system(async s => {
        await notify(s, { userId: x.made_by, event: 'sponsor.intro_answer', title: `${n.member} ${status === 'accepted' ? 'accepted' : 'declined'} the introduction to ${n.sponsor}`,
          link: `/portal/sponsors?view=office&rel=${x.sponsor_business_id}`, dedupeKey: `spintro-ans:${x.id}:${x.made_by}` });
        if (status === 'accepted') for (const u of await leads(s, x.sponsor_business_id))
          await notify(s, { userId: u, event: 'sponsor.intro_answer', title: `${n.member} accepted an introduction from THE NET`, link: '/portal/sponsors#introductions', dedupeKey: `spintro-ans:${x.id}:${u}` });
      });
      await audit(t, { actor: a.userId, action: 'sponsor.intro_' + status, targetType: 'sponsor_introduction', targetId: x.id, businessId: x.member_business_id });
      return { status };
    });
  });
  // Sponsor plan Section 9 item 6 (Steven, 19 December 2026 03:30 UTC): program underwriting. A sponsor puts its name behind the Incubator,
  // one Academy category or the Tax Credit Workforce program for a term. The office records the term (prices are set by the office outside
  // this record; no money moves here). The program page names the underwriter while the term runs; the sponsor and the office see what the
  // program did during the term, counted from THE NET's own records.
  const PROGRAMS = ['incubator', 'academy', 'workforce'] as const;
  const uwView = (u: any) => ({ id: u.id, businessId: u.business_id, business: u.business ?? null, program: u.program, academyCategory: u.academy_category,
    startsOn: String(u.starts_on instanceof Date ? u.starts_on.toISOString() : u.starts_on).slice(0, 10), endsOn: String(u.ends_on instanceof Date ? u.ends_on.toISOString() : u.ends_on).slice(0, 10),
    note: u.note, status: u.status, createdAt: u.created_at });

  app.get('/sponsors/underwriters', { schema: { tags: ['sponsors'], querystring: z.object({ program: z.enum(PROGRAMS).optional() }) } }, async req =>
    app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from app.program_underwriters($1)', [req.query.program ?? null])).rows;
      return { underwriters: r.map(x => ({ program: x.program, academyCategory: x.academy_category, name: x.name, slug: x.slug,
        endsOn: String(x.ends_on instanceof Date ? x.ends_on.toISOString() : x.ends_on).slice(0, 10) })) };
    }));

  app.get('/sponsors/underwritings', { schema: { tags: ['sponsors'], querystring: z.object({ businessId: uuid.optional() }) } }, async req => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (req.query.businessId) await requireBizRole(t, req.query.businessId, ['owner', 'manager']); else await requirePerm(req, t, 'sponsors.manage');
      const r = (await t.query(`select u.* from sponsor_underwritings u where ($1::uuid is null or u.business_id = $1) order by u.status, u.starts_on desc limit 200`, [req.query.businessId ?? null])).rows;
      const names = new Map((await app.db.system(s => s.query('select id, display_name from businesses where id = any($1)', [[...new Set(r.map(x => x.business_id))]]))).rows.map(x => [x.id, x.display_name]));
      for (const x of r) x.business = names.get(x.business_id) ?? null;
      return { underwritings: r.map(uwView) };
    });
  });

  app.post('/sponsors/underwritings', { schema: { tags: ['sponsors'], body: z.object({ businessId: uuid, program: z.enum(PROGRAMS), academyCategory: z.string().regex(/^[a-z_]{2,40}$/).optional(),
    startsOn: day, endsOn: day, note: z.string().trim().max(500).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      if (b.endsOn <= b.startsOn) throw bad('end_before_start', 'The end of the term must be after the start.');
      if (b.program === 'academy' && !b.academyCategory) throw bad('academy_category_required', 'Choose the Academy category this sponsor underwrites.');
      if (b.program === 'academy' && !(await t.query(`select 1 from courses where category = $1 and status = 'published' limit 1`, [b.academyCategory])).rowCount)
        throw bad('academy_category_unknown', 'That Academy category has no published courses.');
      const name = (await app.db.system(s => s.query('select display_name from businesses where id = $1 and association_id = $2', [b.businessId, req.association?.id ?? null]))).rows[0]?.display_name;
      if (!name) throw notFound('business');
      const r = (await t.query(`insert into sponsor_underwritings(business_id, program, academy_category, starts_on, ends_on, note, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning *`,
        [b.businessId, b.program, b.program === 'academy' ? b.academyCategory : null, b.startsOn, b.endsOn, b.note || null, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'sponsor.underwriting_recorded', targetType: 'sponsor_underwriting', targetId: r.id, businessId: b.businessId,
        detail: { program: b.program, academyCategory: r.academy_category, startsOn: b.startsOn, endsOn: b.endsOn } });
      reply.code(201); return { underwriting: uwView({ ...r, business: name }) };
    });
  });

  app.post('/sponsors/underwritings/:id/withdraw', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }) } }, async req => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'sponsors.manage');
      const r = (await t.query(`update sponsor_underwritings set status = 'withdrawn' where id = $1 and status = 'active' returning business_id`, [req.params.id])).rows[0];
      if (!r) throw notFound('underwriting');
      await audit(t, { actor: a.userId, action: 'sponsor.underwriting_withdrawn', targetType: 'sponsor_underwriting', targetId: req.params.id, businessId: r.business_id });
      return { status: 'withdrawn' };
    });
  });

  app.get('/sponsors/underwritings/:id/report', { schema: { tags: ['sponsors'], params: z.object({ id: uuid }) } }, async req => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select app.underwriting_report($1) r', [req.params.id]).catch(e => { if ((e as { code?: string }).code === '42501') return { rows: [{ r: null }] }; throw e; })).rows[0].r;
      if (!r) throw notFound('underwriting');
      return { report: r };
    });
  });
};
