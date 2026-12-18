import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden } from '../../lib/errors.js';

// RR-110 (PROMPT 18 S25-0609): the network publishing calendar for administrators. One month (Central time) of Spotlight of the Month
// publications and ends, event starts, sponsor ad campaign starts and ends, and scheduled or published promotions and public announcements,
// across every business. Open to administrators holding spotlight.manage, events.manage, sponsors.manage or association.manage with a
// verified sign-in. Titles, times and statuses only.
const TZ = 'America/Chicago';
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const LINKS: Record<string, (id: string) => string> = {
  spotlight: () => '/portal/admin?tab=spotlight', event: id => `/events/${id}`, campaign: () => '/portal/governance?tab=ads', post: id => `/social/p/${id}`,
};

export const networkCalendarRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { querystring: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!a.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to use administrative tools.');
      const ok = (await t.query(`select app.has_perm('spotlight.manage') or app.has_perm('events.manage') or app.has_perm('sponsors.manage') or app.has_perm('association.manage') ok`)).rows[0].ok;
      if (!ok) throw forbidden();
      const { month } = req.query;
      const rows = (await t.query(`select * from app.network_calendar(($1 || '-01')::timestamp at time zone '${TZ}', (($1 || '-01')::date + interval '1 month')::timestamp at time zone '${TZ}')`, [month])).rows;
      const items = rows.map(r => ({ type: r.type, id: r.id, at: iso(r.at), endAt: iso(r.end_at), marker: r.marker, status: r.status, title: r.title, business: r.business, slot: r.slot,
        link: r.type === 'post' && r.status !== 'published' ? null : LINKS[r.type]!(r.id) }));
      const counts = Object.fromEntries(['spotlight', 'event', 'campaign', 'post'].map(k => [k, items.filter(i => i.type === k && i.marker === 'start').length]));
      return { month, timeZone: TZ, counts, items };
    });
  });
};
