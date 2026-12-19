import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { requirePerm } from '../../lib/guard.js';
import type { Tx } from '../../db.js';

// RR-102 (PROMPT 23 S25-0802, PROMPT 18 S25-0604): homepage sections an administrator with association.manage shows, hides, orders and
// renames from the admin portal. The hero always shows first. Sections nobody has changed keep their default order and heading.
export const HOMEPAGE_SECTIONS: { key: string; label: string; heading: string }[] = [
  { key: 'tally', label: 'Member-to-Member Revenue total', heading: 'What members have made from each other' },
  { key: 'spotlight', label: 'Spotlight of the Month', heading: 'Spotlight of the Month' },
  { key: 'members', label: 'Our members', heading: 'Our members' },
  { key: 'find', label: 'Directory search and Find Me Someone Like This', heading: 'Look up a member' },
  { key: 'products', label: 'Products and services', heading: 'What members sell' },
  { key: 'posts', label: 'Recent public posts', heading: 'Latest from members' },
  { key: 'stories', label: 'Business success stories', heading: 'Member wins' }, // RR-122 (S25-0778)
  { key: 'communities', label: 'Industry communities', heading: 'Members in your line of work' },
  { key: 'events', label: 'Upcoming events', heading: 'Coming up' },
  { key: 'how', label: 'How it works', heading: 'How joining works' },
  { key: 'features', label: 'Inside the network', heading: 'What you get as a member' },
  { key: 'join', label: 'Become a member', heading: 'Ready to join' },
];
const KEYS = HOMEPAGE_SECTIONS.map(s => s.key);

async function load(t: Tx) {
  const saved = new Map((await t.query('select key, visible, position, heading, updated_at from homepage_sections')).rows.map(r => [r.key as string, r]));
  return HOMEPAGE_SECTIONS.map((s, i) => {
    const r = saved.get(s.key);
    return { key: s.key, label: s.label, defaultHeading: s.heading, heading: r?.heading ?? s.heading, visible: r ? r.visible as boolean : true, position: r ? r.position as number : i + 1, updatedAt: r?.updated_at ?? null };
  }).sort((a, b) => a.position - b.position || KEYS.indexOf(a.key) - KEYS.indexOf(b.key));
}

// The form sends show_<key> (true or false), pos_<key> (1 to 50) and head_<key> (blank keeps the default heading) for every section.
const form = z.object(Object.fromEntries(KEYS.flatMap(k => [
  [`show_${k}`, z.boolean()], [`pos_${k}`, z.number().int().min(1).max(50)], [`head_${k}`, z.string().trim().max(120).optional()],
])) as Record<string, z.ZodTypeAny>);

export const siteRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/homepage', async (req) => app.db.tx(req.ctx(), async t => ({ sections: await load(t) })));
  app.put('/homepage', { schema: { body: form } }, async (req) => {
    const a = req.requireUser(); const b = req.body as Record<string, any>;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.manage');
      for (const s of HOMEPAGE_SECTIONS) {
        const head = (b[`head_${s.key}`] ?? '').trim();
        await t.query(`insert into homepage_sections(key, visible, position, heading, updated_by) values ($1,$2,$3,$4,$5)
          on conflict (association_id, key) do update set visible = excluded.visible, position = excluded.position, heading = excluded.heading, updated_by = excluded.updated_by, updated_at = now()`,
          [s.key, b[`show_${s.key}`], b[`pos_${s.key}`], head && head !== s.heading ? head.slice(0, 120) : null, a.userId]);
      }
      const sections = await load(t);
      await audit(t, { actor: a.userId, action: 'homepage.sections_update', targetType: 'homepage', detail: { sections: sections.map(s => ({ key: s.key, visible: s.visible, position: s.position, heading: s.heading })) } });
      return { ok: true, sections };
    });
  });
};
