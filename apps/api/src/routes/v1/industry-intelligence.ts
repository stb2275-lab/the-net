import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { PERIODS, resolvePeriod, toCsv } from '../../lib/revenue-metrics.js';
import { industryIntelligence } from '../../lib/industry-intelligence.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const q = z.object({ period: z.enum(PERIODS).default('month'), from: day.optional(), to: day.optional() });

export const industryIntelligenceRoutes: FastifyPluginAsyncZod = async (app) => {
  async function load(req: any, t: any) {
    await requirePerm(req, t, 'finance.read');
    const r = await resolvePeriod(t, req.query.period, req.query.from, req.query.to);
    if ('error' in r) throw bad('bad_period', r.error as string);
    return industryIntelligence(t, r);
  }
  app.get('/', { schema: { tags: ['economic'], querystring: q } }, async (req) => { req.requireUser(); return app.db.tx(req.ctx(), t => load(req, t)); });
  app.get('/csv', { schema: { tags: ['economic'], querystring: q } }, async (req, reply) => {
    req.requireUser();
    const d = await app.db.tx(req.ctx(), t => load(req, t));
    const c = (n: number) => (n / 100).toFixed(2); const pct = (v: number | null) => v == null ? 'Not available' : `${v}%`;
    const csv = toCsv(['Industry', 'Active businesses', 'Joined in period', 'In membership at start', 'Ended in period', 'Growth', 'Retention', 'Revenue reported', 'Revenue reports', 'Average transaction',
      'Referrals sent', 'Referrals received', 'Open opportunities', 'Open opportunity value', 'Event registrations', 'Businesses at events', 'Government awards', 'Government award value', 'Grant awards', 'Grant award value'],
      d.industries.map((i: any) => [i.name, i.active, i.joined, i.atStart, i.ended, pct(i.growthRate), pct(i.retentionRate), c(i.revenueCents), i.revenueReports, i.averageTransactionCents == null ? 'Not available' : c(i.averageTransactionCents),
        i.referralsOut, i.referralsIn, i.pipelineOpen, c(i.pipelineCents), i.eventRegistrations, i.eventBusinesses, i.govAwards, c(i.govAwardCents), i.grantAwards, c(i.grantAwardCents)]));
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="industry-intelligence-${d.period.from}-${d.period.to}.csv"`).header('cache-control', 'private, no-store').send(csv);
  });
};
