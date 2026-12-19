import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';

// Tax credit workforce tab (Steven, 19 December 2026, 03:13 UTC): the organizations that place second chance workers with employers.
// The office keeps the list; each entry carries where its details were checked.
const uuid = z.string().uuid();
const KINDS = ['state_agency', 'workforce_board', 'nonprofit', 'staffing'] as const;
const https = z.string().trim().regex(/^https:\/\/\S+$/, 'Use a full https:// address.').max(500);
const body = z.object({
  name: z.string().trim().min(2).max(160), kind: z.enum(KINDS), area: z.string().trim().max(160).optional(), what: z.string().trim().min(10).max(1200),
  website: https.optional(), phone: z.string().trim().max(40).optional(), email: z.string().trim().email().max(200).optional(), address: z.string().trim().max(300).optional(),
  sourceUrl: https, checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), position: z.number().int().min(0).max(10000).default(100),
});
const out = (r: any) => ({ id: r.id, name: r.name, kind: r.kind, area: r.area, what: r.what, website: r.website, phone: r.phone, email: r.email, address: r.address,
  sourceUrl: r.source_url, checkedOn: r.checked_on instanceof Date ? r.checked_on.toISOString().slice(0, 10) : String(r.checked_on).slice(0, 10), position: r.position, active: r.active });

export const workforceRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/partners', { schema: { tags: ['workforce'] } }, async (req) => app.db.tx(req.ctx(), async t =>
    ({ partners: (await t.query('select * from workforce_partners where active order by position, name')).rows.map(out) })));

  app.get('/admin/partners', { schema: { tags: ['workforce'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'workforce.manage');
      return { partners: (await t.query('select * from workforce_partners order by active desc, position, name')).rows.map(out) };
    });
  });

  app.post('/admin/partners', { schema: { tags: ['workforce'], body } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const r = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'workforce.manage');
      const row = (await t.query(`insert into workforce_partners(name, kind, area, what, website, phone, email, address, source_url, checked_on, position, created_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`, [b.name, b.kind, b.area || null, b.what, b.website || null, b.phone || null, b.email || null, b.address || null, b.sourceUrl, b.checkedOn, b.position, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'workforce.partner_added', targetType: 'workforce_partner', targetId: row.id, detail: { name: b.name } });
      return out(row);
    });
    return reply.code(201).send(r);
  });

  app.post('/admin/partners/:id', { schema: { tags: ['workforce'], params: z.object({ id: uuid }), body } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'workforce.manage');
      const row = (await t.query(`update workforce_partners set name = $2, kind = $3, area = $4, what = $5, website = $6, phone = $7, email = $8, address = $9, source_url = $10, checked_on = $11,
        position = $12, updated_at = now() where id = $1 returning *`, [req.params.id, b.name, b.kind, b.area || null, b.what, b.website || null, b.phone || null, b.email || null, b.address || null, b.sourceUrl, b.checkedOn, b.position])).rows[0];
      if (!row) throw notFound('partner');
      await audit(t, { actor: a.userId, action: 'workforce.partner_updated', targetType: 'workforce_partner', targetId: row.id, detail: { name: b.name } });
      return out(row);
    });
  });

  app.post('/admin/partners/:id/active', { schema: { tags: ['workforce'], params: z.object({ id: uuid }), body: z.object({ active: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'workforce.manage');
      const row = (await t.query('update workforce_partners set active = $2, updated_at = now() where id = $1 returning *', [req.params.id, req.body.active])).rows[0];
      if (!row) throw notFound('partner');
      await audit(t, { actor: a.userId, action: req.body.active ? 'workforce.partner_shown' : 'workforce.partner_hidden', targetType: 'workforce_partner', targetId: row.id, detail: {} });
      return out(row);
    });
  });
};
