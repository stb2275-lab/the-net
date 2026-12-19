import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { hashToken } from '../../security/tokens.js';
import { createTestimonialRequest, longDate } from '../../lib/testimonial-requests.js';

// RR-204 (Automations "Send Review Request"): a business asks a CRM contact for a testimonial with a one-time link. The person writes it
// on THE NET's own page and agrees to publication; it is stored as a pending testimonial and THE NET office reviews it as before.
const uuid = z.string().uuid();
const tokenP = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{24,64}$/) });
const RELATIONSHIPS = ['customer', 'client', 'partner', 'other'] as const;

export const crmTestimonialRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/:businessId/contacts/:contactId/testimonial-request', { schema: { tags: ['crm'], params: z.object({ businessId: uuid, contactId: uuid }) } }, async (req, reply) => {
    const a = req.requireUser(); const { businessId, contactId } = req.params;
    const out = await app.db.tx(req.ctx(), async t => {
      const role = (await t.query('select app.biz_role($1) r', [businessId])).rows[0]?.r;
      if (!['owner', 'manager', 'sales_rep'].includes(role ?? '')) throw forbidden();
      const c = (await t.query('select id, archived_at, merged_into from crm_contacts where id = $1 and business_id = $2', [contactId, businessId])).rows[0];
      if (!c) throw notFound('contact');
      if (c.archived_at || c.merged_into) throw bad('contact_closed', 'This contact is archived or merged.');
      const r = await createTestimonialRequest(t, app.cfg.PUBLIC_WEB_URL, businessId, contactId, a.userId, 'person');
      await audit(t, { actor: a.userId, action: 'testimonial.request', targetType: 'testimonial_request', targetId: r.id, businessId });
      return r;
    });
    return reply.code(201).send(out);
  });
  app.get('/:businessId/contacts/:contactId/testimonial-requests', { schema: { tags: ['crm'], params: z.object({ businessId: uuid, contactId: uuid }) } }, async (req) => {
    req.requireUser(); const { businessId, contactId } = req.params;
    return app.db.tx(req.ctx(), async t => {
      const role = (await t.query('select app.biz_role($1) r', [businessId])).rows[0]?.r;
      if (!['owner', 'manager', 'sales_rep'].includes(role ?? '')) throw forbidden();
      const rows = (await t.query(`select r.id, r.created_at, r.expires_at, r.used_at, r.via, s.status testimonial_status from testimonial_requests r
        left join testimonials s on s.id = r.testimonial_id where r.business_id = $1 and r.contact_id = $2 order by r.created_at desc limit 20`, [businessId, contactId])).rows;
      return { requests: rows.map(r => ({ id: r.id, createdAt: r.created_at, expiresAt: r.expires_at, via: r.via,
        status: r.used_at ? (r.testimonial_status === 'approved' ? 'published' : r.testimonial_status === 'rejected' ? 'not_published' : 'in_review') : new Date(r.expires_at) < new Date() ? 'expired' : 'waiting' })) };
    });
  });
};

export const publicTestimonialRoutes: FastifyPluginAsyncZod = async (app) => {
  const find = (token: string) => app.db.system(t => t.query(`select r.*, b.display_name from testimonial_requests r join businesses b on b.id = r.business_id
    where r.token_hash = $1 and b.status = 'active'`, [hashToken(token)]).then(x => x.rows[0]));
  app.get('/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['testimonials'], params: tokenP } }, async (req) => {
    const r = await find(req.params.token);
    if (!r) throw notFound('testimonial request');
    const state = r.used_at ? 'used' : new Date(r.expires_at) < new Date() ? 'expired' : 'open';
    return { business: r.display_name, state, expiresAt: r.expires_at, relationships: RELATIONSHIPS };
  });
  app.post('/:token', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { tags: ['testimonials'], params: tokenP, body: z.object({
    giverName: z.string().trim().min(1).max(120), relationship: z.enum(RELATIONSHIPS), materialConnection: z.string().trim().max(300).optional(),
    body: z.string().trim().min(10).max(2000), consent: z.literal(true) }) } }, async (req, reply) => {
    const b = req.body;
    if (b.relationship === 'partner' && !b.materialConnection) throw bad('material_connection_required', 'Say how you work with this business so readers can see the connection.');
    const out = await app.db.system(async t => {
      const r = (await t.query(`select r.*, b.display_name from testimonial_requests r join businesses b on b.id = r.business_id where r.token_hash = $1 and b.status = 'active' for update of r`, [hashToken(req.params.token)])).rows[0];
      if (!r) throw notFound('testimonial request');
      if (r.used_at) throw bad('request_used', 'This link was already used. Thank you.');
      if (new Date(r.expires_at) < new Date()) throw bad('request_expired', 'This link has expired. Ask the business for a new one.');
      const now = new Date();
      const evidence = `Written by ${b.giverName} on THE NET through a one-time request link from ${r.display_name} on ${longDate(now)}. They agreed to publication on the business page on THE NET.`;
      const s = (await t.query(`insert into testimonials(business_id, giver_name, relationship, material_connection, body, consent_evidence, received_at, request_id)
        values ($1,$2,$3,$4,$5,$6,(now() at time zone 'America/Chicago')::date,$7) returning id`, [r.business_id, b.giverName, b.relationship, b.materialConnection ?? null, b.body, evidence, r.id])).rows[0];
      await t.query('update testimonial_requests set used_at = now(), testimonial_id = $2 where id = $1', [r.id, s.id]);
      const c = (await t.query('select owner_user_id from crm_contacts where id = $1', [r.contact_id])).rows[0];
      await t.query(`insert into crm_activities(business_id, contact_id, kind, body, actor_user_id, owner_user_id) values ($1,$2,'note',$3,null,$4)`,
        [r.business_id, r.contact_id, 'Testimonial received through the request link. THE NET reviews it before it shows on your page.', c?.owner_user_id ?? null]);
      return { id: s.id, status: 'pending' };
    });
    return reply.code(201).send(out);
  });
};
