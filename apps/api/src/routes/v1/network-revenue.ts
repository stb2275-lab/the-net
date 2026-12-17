import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { PERIODS, resolvePeriod, toCsv } from '../../lib/revenue-metrics.js';

// EI-17 network-wide Member-to-Member Revenue for administrators (finance.read), with filters. Revenue is what members reported, added up as
// entered; information only. Reports do not record how the members met, so filtering by transaction source is not available.
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TENURE = ['under_6m', '6_12m', '1_2y', 'over_2y'] as const;
const TENURE_LABEL: Record<string, string> = { under_6m: 'Under 6 months', '6_12m': '6 to 12 months', '1_2y': '1 to 2 years', over_2y: 'Over 2 years' };
const q = z.object({ period: z.enum(PERIODS).default('year'), from: day.optional(), to: day.optional(), city: z.string().trim().max(120).optional(), state: z.string().trim().max(120).optional(),
  country: z.string().trim().max(2).optional(), chapter: z.string().uuid().optional(), category: z.coerce.number().int().optional(), industry: z.coerce.number().int().optional(),
  verification: z.enum(['unverified', 'pending', 'verified', 'rejected']).optional(), tenure: z.enum(TENURE).optional() });
export const NETWORK_METHOD = 'Revenue is what member businesses reported earning from relationships with members they met in THE NET, dated inside the period and added up as entered; it is information only and is not matched, confirmed or audited. Filters apply to the reporting business. Average business per active member divides reported revenue by member businesses in standing that match the filters. Recurring business counts pairs of businesses with revenue reported in two or more months. Retention and cancellation compare businesses in membership at the start of the period with those whose membership ended during it. Tenure is measured from the membership start to the end of the period. Dates use Central time.';

export const networkRevenueRoutes: FastifyPluginAsyncZod = async (app) => {
  async function load(req: any, t: any) {
    await requirePerm(req, t, 'finance.read');
    const r = await resolvePeriod(t, req.query.period, req.query.from, req.query.to);
    if ('error' in r) throw bad('bad_period', r.error as string);
    const { period, from, to, ...flt } = req.query;
    const clean = Object.fromEntries(Object.entries(flt).filter(([, v]) => v !== undefined && v !== ''));
    const d = (await t.query('select app.network_revenue($1,$2,$3) d', [r.from, r.to, JSON.stringify(clean)])).rows[0].d;
    const rev = Number(d.revenueCents);
    const options = {
      chapters: (await t.query(`select id, name from chapters where status <> 'closed' order by name`)).rows,
      categories: (await t.query('select id, name_en name from industries where parent_id is null order by sort, name_en')).rows,
      industries: (await t.query('select id, name_en name from industries order by name_en')).rows,
      verification: ['unverified', 'pending', 'verified', 'rejected'], tenure: TENURE.map(k => ({ key: k, label: TENURE_LABEL[k] })),
    };
    return { period: r, filters: clean, options,
      summary: { revenueCents: rev, reports: d.reports, reportingBusinesses: d.reportingBusinesses, memberToMemberTransactions: d.reports,
        averageTransactionCents: d.reports ? Math.round(rev / d.reports) : null, active: d.active, averagePerActiveMemberCents: d.active ? Math.round(rev / d.active) : null,
        recurringPairs: d.recurringPairs, recurringCents: Number(d.recurringCents), atStart: d.atStart, ended: d.ended, canceledInPeriod: d.canceledInPeriod,
        retentionRate: d.atStart ? Math.round(((d.atStart - d.ended) / d.atStart) * 1000) / 10 : null, cancellationRate: d.atStart ? Math.round((d.ended / d.atStart) * 1000) / 10 : null },
      byState: d.byState.map((x: any) => ({ ...x, revenueCents: Number(x.revenueCents) })), byCity: d.byCity, byCategory: d.byCategory.map((x: any) => ({ ...x, revenueCents: Number(x.revenueCents) })),
      businesses: d.businesses.map((x: any) => ({ ...x, revenueCents: Number(x.revenueCents) })),
      notAvailable: ['Filtering by transaction source: revenue reports do not record how the members met', 'Payment-verified and mutually confirmed revenue: not tracked; members report revenue for information only'],
      method: NETWORK_METHOD };
  }
  app.get('/', { schema: { tags: ['economic'], querystring: q } }, async (req) => { req.requireUser(); return app.db.tx(req.ctx(), t => load(req, t)); });
  app.get('/csv', { schema: { tags: ['economic'], querystring: q } }, async (req, reply) => {
    req.requireUser();
    const d = await app.db.tx(req.ctx(), t => load(req, t));
    const csv = toCsv(['Business', 'City', 'State', 'Industry', 'Reports', 'Revenue reported'], d.businesses.map((b: any) => [b.name, b.city ?? '', b.state ?? '', b.industry ?? '', b.reports, (b.revenueCents / 100).toFixed(2)]));
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="network-revenue-${d.period.from}-${d.period.to}.csv"`).header('cache-control', 'private, no-store').send(csv);
  });
};
