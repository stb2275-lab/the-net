import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden } from '../../lib/errors.js';

// RR-111 (PROMPT 18 S25-0600): central referral activity for administrators. One month (Central time) of referrals between member
// businesses with totals by stage and by source, the businesses that sent and received the most, new members credited to referrers, and
// open referrals across the network that have not moved for STALE_DAYS days. Open to administrators holding members.read with a verified
// sign-in. Prospect names, contact details and summaries are never returned; confidential referrals come back without business names.
const TZ = 'America/Chicago';
export const STALE_DAYS = 14;
const CLOSED = ['completed', 'declined', 'lost', 'withdrawn'];
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const tally = (xs: string[]) => Object.entries(xs.reduce<Record<string, number>>((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {}))
  .map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));

export const referralActivityRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { querystring: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!a.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to use administrative tools.');
      if (!(await t.query(`select app.has_perm('members.read') ok`)).rows[0].ok) throw forbidden();
      const { month } = req.query;
      const range = [`(($1 || '-01')::timestamp at time zone '${TZ}')`, `((($1 || '-01')::date + interval '1 month')::timestamp at time zone '${TZ}')`];
      const rows = (await t.query(`select * from app.referral_activity(${range[0]}, ${range[1]}, $2) order by created_at desc`, [month, STALE_DAYS])).rows;
      const view = (r: any) => ({ id: r.id, number: r.referral_no, createdAt: iso(r.created_at), stage: r.stage, stageChangedAt: iso(r.stage_changed_at), source: r.source,
        confidential: r.confidential, from: r.confidential ? null : { name: r.from_name, slug: r.from_slug }, to: r.confidential ? null : { name: r.to_name, slug: r.to_slug },
        estimatedValueCents: r.estimated_value_cents == null ? null : Number(r.estimated_value_cents), followUpDate: r.follow_up_date ? String(r.follow_up_date).slice(0, 10) : null });
      const inRange = rows.filter(r => r.in_range);
      const sum = (xs: any[]) => xs.reduce((s, r) => s + (r.estimated_value_cents == null ? 0 : Number(r.estimated_value_cents)), 0);
      const named = inRange.filter(r => !r.confidential);
      const totals = {
        made: inRange.length,
        open: inRange.filter(r => !CLOSED.includes(r.stage)).length,
        accepted: inRange.filter(r => !['submitted', 'declined', 'withdrawn'].includes(r.stage)).length,
        completed: inRange.filter(r => r.stage === 'completed').length,
        declinedLostWithdrawn: inRange.filter(r => ['declined', 'lost', 'withdrawn'].includes(r.stage)).length,
        confidential: inRange.filter(r => r.confidential).length,
        estimatedValueCents: sum(inRange),
        completedValueCents: sum(inRange.filter(r => r.stage === 'completed')),
        stale: rows.filter(r => r.stale).length,
      };
      const credits = (await t.query(`select count(*) filter (where revoked_at is null)::int credited, count(*) filter (where revoked_at is not null)::int revoked
        from member_referral_credits where credited_at >= ${range[0]} and credited_at < ${range[1]}`, [month])).rows[0];
      return {
        month, timeZone: TZ, staleDays: STALE_DAYS, totals,
        newMembersCredited: { credited: credits.credited, revoked: credits.revoked },
        byStage: tally(inRange.map(r => r.stage)), bySource: tally(inRange.map(r => r.source)),
        topReferrers: tally(named.map(r => r.from_name)).slice(0, 10), topReceivers: tally(named.map(r => r.to_name)).slice(0, 10),
        referrals: inRange.slice(0, 300).map(view),
        stale: rows.filter(r => r.stale).sort((x, y) => +new Date(x.stage_changed_at) - +new Date(y.stage_changed_at)).slice(0, 100).map(view),
      };
    });
  });
};
