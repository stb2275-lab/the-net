import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { generateMonthly, previousPeriod, reportPdf } from '../../lib/monthly-reports.js';

// EI-21 monthly reports: recipients list, read and download their own reports; administrators with finance.read generate a month on demand,
// name industry leaders and record which sponsors' agreements authorize reports. The worker generates last month on the 1st.
const uuid = z.string().uuid();
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const monthlyReportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { tags: ['monthly-reports'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => ({ reports: (await t.query(`select id, kind, subject_name, period, generated_at from monthly_reports where app.uid() = any(recipient_ids) order by period desc, kind, subject_name limit 200`)).rows
      .map(r => ({ id: r.id, kind: r.kind, subject: r.subject_name, period: r.period, generatedAt: r.generated_at })) }));
  });

  app.get('/:id', { schema: { tags: ['monthly-reports'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select id, kind, subject_name, period, data, generated_at from monthly_reports where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('report');
      return { report: { id: r.id, kind: r.kind, subject: r.subject_name, period: r.period, generatedAt: r.generated_at, ...r.data } };
    });
  });

  app.get('/:id/pdf', { schema: { tags: ['monthly-reports'], params: z.object({ id: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const r = await app.db.tx(req.ctx(), async t => (await t.query('select kind, subject_name, period, data, generated_at from monthly_reports where id = $1', [req.params.id])).rows[0]);
    if (!r) throw notFound('report');
    const pdf = await reportPdf(r.data, new Date(r.generated_at));
    const name = `THE NET ${r.period} ${r.kind} report ${String(r.subject_name).replace(/[^A-Za-z0-9 ]/g, '').slice(0, 60)}.pdf`;
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${name}"`).send(pdf);
  });

  app.post('/generate', { schema: { tags: ['monthly-reports'], body: z.object({ period: period.optional() }) } }, async (req) => {
    const a = req.requireUser();
    const p = req.body.period ?? previousPeriod();
    const cur = new Date().toISOString().slice(0, 7);
    if (p > cur) throw bad('future_period', 'Reports can be built for the current month or earlier.');
    const assoc = await app.db.tx(req.ctx(), async t => { await requirePerm(req, t, 'finance.read'); return (await t.query('select app.cur_assoc() a')).rows[0].a as string; });
    const made = await app.db.system(async t => {
      const m = await generateMonthly(t, assoc, p, a.userId);
      await audit(t, { actor: a.userId, action: 'reports.monthly_generate', targetType: 'association', targetId: assoc, detail: { period: p, reports: m.length } });
      return m;
    });
    const by: Record<string, number> = {}; for (const m of made) by[m.kind] = (by[m.kind] ?? 0) + 1;
    return { period: p, reports: made.length, byKind: by };
  });

  app.get('/admin/setup', { schema: { tags: ['monthly-reports'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const leaders = (await t.query(`select l.industry_id, i.name_en industry, l.user_id, u.display_name from industry_leaders l join industries i on i.id = l.industry_id join users u on u.id = l.user_id order by i.name_en, u.display_name`)).rows;
      const sponsors = (await t.query(`select s.id, b.display_name, s.reports_authorized from sponsor_applications s join businesses b on b.id = s.business_id where s.status = 'approved' order by b.display_name`)).rows;
      const counts = (await t.query(`select period, kind, count(*)::int n from monthly_reports group by 1, 2 order by 1 desc, 2 limit 60`)).rows;
      const industries = (await t.query('select id, name_en from industries where parent_id is null order by sort, name_en')).rows.map(i => ({ id: i.id, name: i.name_en }));
      const people = (await t.query(`select distinct u.id, u.display_name, b.display_name biz from users u join business_members bm on bm.user_id = u.id and bm.status = 'active' join businesses b on b.id = bm.business_id
        join memberships m on m.business_id = b.id where b.association_id = app.cur_assoc() and m.status in ('active','past_due','grace') order by u.display_name limit 2000`)).rows.map(p => ({ id: p.id, name: p.display_name, business: p.biz }));
      return { industries, people, leaders: leaders.map(l => ({ industryId: l.industry_id, industry: l.industry, userId: l.user_id, name: l.display_name })),
        sponsors: sponsors.map(s => ({ id: s.id, name: s.display_name, reportsAuthorized: s.reports_authorized })), generated: counts };
    });
  });

  app.post('/admin/industry-leaders', { schema: { tags: ['monthly-reports'], body: z.object({ industryId: z.number().int(), userId: uuid, remove: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      if (b.remove) await t.query('delete from industry_leaders where industry_id = $1 and user_id = $2', [b.industryId, b.userId]);
      else {
        const ind = (await t.query('select parent_id from industries where id = $1', [b.industryId])).rows[0];
        if (!ind || ind.parent_id !== null) throw bad('top_level_industry', 'Choose a top-level industry.');
        await t.query('insert into industry_leaders(industry_id, user_id, added_by) values ($1,$2,$3) on conflict do nothing', [b.industryId, b.userId, a.userId]);
      }
      await audit(t, { actor: a.userId, action: b.remove ? 'reports.industry_leader_remove' : 'reports.industry_leader_add', targetType: 'user', targetId: b.userId, detail: { industryId: b.industryId } });
      return { ok: true };
    });
  });

  app.post('/admin/sponsors/:id', { schema: { tags: ['monthly-reports'], params: z.object({ id: uuid }), body: z.object({ reportsAuthorized: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const r = (await t.query(`update sponsor_applications set reports_authorized = $2, reports_authorized_by = $3, reports_authorized_at = now() where id = $1 and status = 'approved' returning id`, [req.params.id, req.body.reportsAuthorized, a.userId])).rows[0];
      if (!r) throw notFound('approved sponsor');
      await audit(t, { actor: a.userId, action: 'reports.sponsor_authorization', targetType: 'sponsor_application', targetId: req.params.id, detail: { reportsAuthorized: req.body.reportsAuthorized } });
      return { ok: true };
    });
  });
};

export { generateMonthly, previousPeriod };
