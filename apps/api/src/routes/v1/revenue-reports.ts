import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, notFound } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole } from '../../lib/guard.js';
import { PERIODS, METRIC_KEYS, resolvePeriod, revenueMetrics, metricRecords, leadSources, toCsv } from '../../lib/revenue-metrics.js';

// Member-to-Member Revenue (Steven 2026-12-17): members report revenue they generated from a relationship with a member they met in THE NET.
// The reports are added up as entered. No contracts, retainers, matching, confirmation or auditing: it is information only.
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];
const body = z.object({ businessId: uuid, fromBusinessId: uuid, amountCents: z.number().int().min(1).max(100000000000), earnedOn: day, note: z.string().trim().max(500).optional() });
const view = (r: any) => ({ id: r.id, fromBusiness: { id: r.from_business_id, name: r.from_name }, amountCents: Number(r.amount_cents), currency: r.currency, earnedOn: r.earned_on, note: r.note, createdAt: r.created_at });

export const revenueReportRoutes: FastifyPluginAsyncZod = async (app) => {
  async function network(t: any) {
    const n = (await t.query('select * from app.revenue_network()')).rows[0];
    return { amountCents: n.amount_cents == null ? null : Number(n.amount_cents), reports: n.reports, businesses: n.businesses, since: n.since, shownFrom: 3 };
  }

  // Public: the running tally of revenue members reported generating through THE NET.
  app.get('/network', { schema: { tags: ['revenue'] } }, async (req) => app.db.tx(req.ctx(), async t => ({ network: await network(t) })));

  app.get('/', { schema: { tags: ['revenue'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const rows = (await t.query(`select r.*, b.display_name from_name from revenue_reports r join businesses b on b.id = r.from_business_id where r.business_id = $1 order by r.earned_on desc, r.created_at desc limit 500`, [req.query.businessId])).rows;
      const g = (await t.query('select * from app.revenue_given($1)', [req.query.businessId])).rows[0];
      return { reports: rows.map(view),
        generated: { amountCents: rows.reduce((n, r) => n + Number(r.amount_cents), 0), reports: rows.length, businesses: new Set(rows.map(r => r.from_business_id)).size },
        given: { amountCents: Number(g.amount_cents), reports: g.reports, businesses: g.businesses },
        network: await network(t),
        rule: 'Members report revenue they generated from a relationship with a member they met in THE NET. Every report is added up as entered. This is information only: nothing is matched, confirmed or audited.' };
    });
  });

  app.post('/', { config: { rateLimit: { max: 120, timeWindow: '1 hour' } }, schema: { tags: ['revenue'], body } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.businessId === b.fromBusinessId) throw bad('same_business', 'Choose the other member business the revenue came from.');
    if (b.earnedOn > new Date(Date.now() + 864e5).toISOString().slice(0, 10)) throw bad('future_date', 'The date cannot be in the future.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      await requireBizRole(t, b.businessId, ANY_ROLE);
      if (!(await t.query('select app.biz_listed($1) l', [b.fromBusinessId])).rows[0].l) throw bad('not_member', 'That business is not an active member of THE NET.');
      const r = (await t.query(`insert into revenue_reports(business_id, from_business_id, amount_cents, earned_on, note, reported_by) values ($1,$2,$3,$4,$5,$6) returning id`,
        [b.businessId, b.fromBusinessId, b.amountCents, b.earnedOn, b.note || null, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'revenue.report', targetType: 'revenue_report', targetId: r.id, businessId: b.businessId, detail: {} });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });

  // EI-14: metrics by reporting period, the records behind each metric, and CSV downloads.
  const mq = z.object({ businessId: uuid, period: z.enum(PERIODS).default('month'), from: day.optional(), to: day.optional() });
  async function range(t: any, q: z.infer<typeof mq>) {
    const r = await resolvePeriod(t, q.period, q.from, q.to);
    if ('error' in r) throw bad('bad_period', r.error as string);
    return r;
  }
  app.get('/metrics', { schema: { tags: ['revenue'], querystring: mq } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => { await requireBizRole(t, req.query.businessId, ANY_ROLE); return revenueMetrics(t, req.query.businessId, await range(t, req.query)); });
  });
  app.get('/metrics/records', { schema: { tags: ['revenue'], querystring: mq.extend({ metric: z.enum(METRIC_KEYS as [string, ...string[]]) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const r = await range(t, req.query);
      return { metric: req.query.metric, period: r, ...(await metricRecords(t, req.query.businessId, req.query.metric, r.from, r.to)) };
    });
  });
  // RR-95 (S25-0501): leads by original source with their conversions.
  app.get('/lead-sources', { schema: { tags: ['revenue'], querystring: mq } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => { await requireBizRole(t, req.query.businessId, ANY_ROLE); const r = await range(t, req.query); return { period: r, ...(await leadSources(t, req.query.businessId, r.from, r.to)) }; });
  });
  app.get('/metrics.csv', { schema: { tags: ['revenue'], querystring: mq.extend({ metric: z.enum(METRIC_KEYS as [string, ...string[]]).optional(), report: z.enum(['lead_sources']).optional() }) } }, async (req, reply) => {
    req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const r = await range(t, req.query);
      if (req.query.report === 'lead_sources') {
        const x = await leadSources(t, req.query.businessId, r.from, r.to);
        return { name: `lead-sources-${r.from}-${r.to}`, csv: toCsv(['Period', 'From', 'To', 'Source', 'Leads', 'With an opportunity', 'Converted', 'Conversion', 'Won value'],
          x.sources.map(s => [r.label, r.from, r.to, s.label, s.leads, s.withOpportunity, s.converted, s.conversionPercent == null ? 'Not available' : `${s.conversionPercent}%`, (s.wonValueCents / 100).toFixed(2)])) };
      }
      if (req.query.metric) { const x = await metricRecords(t, req.query.businessId, req.query.metric, r.from, r.to); return { name: `${req.query.metric}-${r.from}-${r.to}`, csv: toCsv(x.columns.length ? x.columns : ['Note'], x.columns.length ? x.rows : [[x.note ?? '']]) }; }
      const m = await revenueMetrics(t, req.query.businessId, r);
      const show = (x: any) => x.value == null ? 'Not available' : x.format === 'money' ? (x.value / 100).toFixed(2) : x.format === 'percent' ? `${x.value}%` : String(x.value);
      return { name: `member-to-member-revenue-${r.from}-${r.to}`, csv: toCsv(['Period', 'From', 'To', 'Group', 'Metric', 'Value', 'Detail', 'Definition'], m.metrics.map((x: any) => [r.label, r.from, r.to, x.group === 'financial' ? 'Financial' : 'Networking', x.label, show(x), x.detail ?? '', x.definition])) };
    });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${out.name}.csv"`).header('cache-control', 'private, no-store').send(out.csv);
  });

  app.post('/:id/delete', { schema: { tags: ['revenue'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('delete from revenue_reports where id = $1 returning business_id', [req.params.id])).rows[0];
      if (!r) throw notFound('report');
      await audit(t, { actor: a.userId, action: 'revenue.delete', targetType: 'revenue_report', targetId: req.params.id, businessId: r.business_id, detail: {} });
      return { ok: true };
    });
  });
};
