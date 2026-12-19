import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, conflict, forbidden, notFound } from '../../lib/errors.js';
import { requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

// B-08 Digital business card: revocable QR link, opt-in contact fields, services, introduction request, and a contact exchange both sides approve.
const uuid = z.string().uuid();
const level = z.enum(['hidden', 'exchange', 'members', 'public']);
const token = z.string().regex(/^[A-Za-z0-9_-]{24}$/);
const newToken = () => randomBytes(18).toString('base64url');
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];
async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }
const name = async (t: Tx, b: string) => (await t.query('select display_name from businesses where id = $1', [b])).rows[0]?.display_name as string;

const cardBody = z.object({ businessId: uuid, personName: z.string().trim().max(120).optional(), personTitle: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(), email: z.string().trim().email().max(200).optional().or(z.literal('')), address: z.string().trim().max(300).optional(),
  nameLevel: level.default('public'), phoneLevel: level.default('hidden'), emailLevel: level.default('hidden'), addressLevel: level.default('hidden'), websiteLevel: level.default('public'),
  showServices: z.boolean().default(false), hours: z.string().trim().max(300).optional(), hoursLevel: level.default('public'), onPage: z.boolean().default(true) });

// What each audience sees, for the owner's preview. The scan itself is decided in the database by app.card_view.
function preview(c: any, b: any, who: 'guest' | 'member' | 'exchange') {
  const lv = who === 'exchange' ? ['public', 'members', 'exchange'] : who === 'member' ? ['public', 'members'] : ['public'];
  const pick = (v: any, l: string) => (lv.includes(l) ? v ?? null : null);
  return { business: b.display_name, city: b.city, region: b.region, services: c.show_services ? b.services_text : null, personName: pick(c.person_name, c.name_level), personTitle: pick(c.person_title, c.name_level),
    phone: pick(c.phone, c.phone_level), email: pick(c.email, c.email_level), address: pick(c.address, c.address_level), hours: pick(c.hours, c.hours_level), website: pick(b.website, c.website_level) };
}
const cardView = (c: any, b: any, web: string) => ({ token: c.token, link: `${web}/c/${c.token}`, active: c.active, revokedAt: c.revoked_at, scans: c.scans,
  personName: c.person_name, personTitle: c.person_title, phone: c.phone, email: c.email, address: c.address, nameLevel: c.name_level, phoneLevel: c.phone_level, emailLevel: c.email_level,
  addressLevel: c.address_level, websiteLevel: c.website_level, showServices: c.show_services, hours: c.hours, hoursLevel: c.hours_level, onPage: c.on_page, preview: { guest: preview(c, b, 'guest'), member: preview(c, b, 'member'), exchange: preview(c, b, 'exchange') } });
const vcf = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

export const cardRoutes: FastifyPluginAsyncZod = async (app) => {
  const web = app.cfg.PUBLIC_WEB_URL;

  app.get('/mine', { schema: { tags: ['cards'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const b = (await t.query('select * from businesses where id = $1', [req.query.businessId])).rows[0];
      const c = (await t.query('select * from business_cards where business_id = $1', [req.query.businessId])).rows[0];
      return { card: c ? cardView(c, b, web) : null, listed: (await t.query('select app.biz_listed($1) l', [req.query.businessId])).rows[0].l };
    });
  });

  app.put('/mine', { schema: { tags: ['cards'], body: cardBody } }, async (req) => {
    const a = req.requireUser(); const x = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, x.businessId, ['owner', 'manager']);
      const v = [x.businessId, x.personName || null, x.personTitle || null, x.phone || null, x.email || null, x.address || null, x.nameLevel, x.phoneLevel, x.emailLevel, x.addressLevel, x.websiteLevel, x.showServices, x.hours || null, x.hoursLevel, x.onPage];
      const r = (await t.query(`insert into business_cards(business_id, token, person_name, person_title, phone, email, address, name_level, phone_level, email_level, address_level, website_level, show_services, hours, hours_level, on_page)
        values ($1,$16,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        on conflict (business_id) do update set person_name = $2, person_title = $3, phone = $4, email = $5, address = $6, name_level = $7, phone_level = $8, email_level = $9, address_level = $10, website_level = $11, show_services = $12, hours = $13, hours_level = $14, on_page = $15
        returning id`, [...v, newToken()])).rows[0];
      await audit(t, { actor: a.userId, action: 'card.update', targetType: 'business_card', targetId: r.id, businessId: x.businessId });
      return { ok: true };
    });
  });

  // Revoking turns the link off for everyone; a new link replaces the old one, which stays dead.
  app.post('/mine/link', { schema: { tags: ['cards'], body: z.object({ businessId: uuid, action: z.enum(['revoke', 'new']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner', 'manager']);
      const c = (await t.query('select * from business_cards where business_id = $1', [req.body.businessId])).rows[0];
      if (!c) throw notFound('card');
      if (req.body.action === 'revoke') await t.query('update business_cards set active = false, revoked_at = now() where id = $1', [c.id]);
      else await t.query('update business_cards set token = $2, active = true, revoked_at = null, scans = 0 where id = $1', [c.id, newToken()]);
      await audit(t, { actor: a.userId, action: 'card.link_' + req.body.action, targetType: 'business_card', targetId: c.id, businessId: req.body.businessId });
      return { ok: true };
    });
  });

  app.get('/mine/qr.png', { schema: { tags: ['cards'], querystring: z.object({ businessId: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const c = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      return (await t.query('select token, active from business_cards where business_id = $1', [req.query.businessId])).rows[0];
    });
    if (!c || !c.active) throw notFound('card link');
    const png = await QRCode.toBuffer(`${web}/c/${c.token}`, { type: 'png', width: 800, margin: 2, errorCorrectionLevel: 'M' });
    return reply.header('content-type', 'image/png').header('content-disposition', 'attachment; filename="business-card-qr.png"').header('cache-control', 'private, no-store').send(png);
  });

  // A scan, by a guest or a member. viewerBiz is the scanning member's business, used for fields shared after an approved exchange.
  const scan = (req: any, tok: string, viewerBiz?: string) => app.db.tx(req.ctx(), async t => (await t.query('select app.card_view($1, $2) v', [tok, viewerBiz ?? null])).rows[0].v);
  // The contact panel on a member's THE NET page: the card's phone, email, address and hours for this viewer. Nothing links out to a website.
  app.get('/page/:businessId', { schema: { tags: ['cards'], params: z.object({ businessId: uuid }) } }, async (req) => app.db.tx(req.ctx(), async t =>
    ({ contact: (await t.query('select app.page_contact($1) c', [req.params.businessId])).rows[0].c ?? null })));

  app.get('/scan/:token', { schema: { tags: ['cards'], params: z.object({ token }), querystring: z.object({ viewerBiz: uuid.optional() }) } }, async (req) => {
    const v = await scan(req, req.params.token, req.query.viewerBiz);
    if (!v) throw notFound('card');
    return { card: v };
  });

  app.get('/scan/:token/vcard', { schema: { tags: ['cards'], params: z.object({ token }), querystring: z.object({ viewerBiz: uuid.optional() }) } }, async (req, reply) => {
    const v = await scan(req, req.params.token, req.query.viewerBiz);
    if (!v) throw notFound('card');
    const L = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${vcf(v.personName || v.business)}`, `ORG:${vcf(v.business)}`];
    if (v.personTitle) L.push(`TITLE:${vcf(v.personTitle)}`);
    if (v.phone) L.push(`TEL;TYPE=WORK:${vcf(v.phone)}`);
    if (v.email) L.push(`EMAIL;TYPE=WORK:${vcf(v.email)}`);
    if (v.website) L.push(`URL:${vcf(v.website)}`);
    if (v.address) L.push(`ADR;TYPE=WORK:;;${vcf(v.address)};;;;`);
    L.push(`NOTE:${vcf('Card from THE NET' + (v.services ? '. Services: ' + v.services : ''))}`, `URL;TYPE=THENET:${web}/c/${req.params.token}`, 'END:VCARD');
    const file = String(v.business).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'card';
    return reply.header('content-type', 'text/vcard; charset=utf-8').header('content-disposition', `attachment; filename="${file}.vcf"`).header('cache-control', 'private, no-store').send(L.join('\r\n') + '\r\n');
  });

  // A member business asks to exchange contacts with the card's business.
  app.post('/scan/:token/exchange', { schema: { tags: ['cards'], params: z.object({ token }), body: z.object({ businessId: uuid, metAt: z.string().trim().max(200).optional(), metOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().trim().max(1000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const x = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, x.businessId, ['owner', 'manager']);
      if (!(await t.query('select app.active_member() m')).rows[0].m) throw forbidden('members_only', 'Contact exchange is for active members of THE NET.');
      const v = (await t.query('select app.card_view($1, $2) v', [req.params.token, x.businessId])).rows[0].v;
      if (!v) throw notFound('card');
      if (v.businessId === x.businessId) throw bad('own_card', 'This is your own card.');
      if (v.viewer === 'exchange') throw conflict('already_exchanged', 'You already exchanged contacts with this business.');
      const open = (await t.query(`select 1 from card_exchanges where card_business_id = $1 and requester_business_id = $2 and status = 'requested'`, [v.businessId, x.businessId])).rowCount;
      if (open) throw conflict('exchange_open', 'Your request is waiting for their answer.');
      const r = (await t.query(`insert into card_exchanges(card_business_id, requester_business_id, requester_user_id, met_at, met_on, note) values ($1,$2,$3,$4,$5,$6) returning id`,
        [v.businessId, x.businessId, a.userId, x.metAt || null, x.metOn ?? null, x.note || null])).rows[0];
      const me = await name(t, x.businessId);
      for (const u of await leadsOf(t, v.businessId)) await notify(t, { userId: u, event: 'card.exchange_requested', title: `${me} asked to exchange contacts`, body: x.metAt ? `Met at ${x.metAt}` : undefined, link: '/portal/card#exchanges', dedupeKey: `cxr:${r.id}:${u}` });
      await audit(t, { actor: a.userId, action: 'card.exchange_request', targetType: 'card_exchange', targetId: r.id, businessId: x.businessId });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });

  app.get('/exchanges', { schema: { tags: ['cards'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const r = (await t.query(`select x.*, cb.display_name card_name, cb.slug card_slug, rb.display_name req_name, rb.slug req_slug, app.biz_listed(x.card_business_id) card_listed, app.biz_listed(x.requester_business_id) req_listed from card_exchanges x
        join businesses cb on cb.id = x.card_business_id join businesses rb on rb.id = x.requester_business_id
        where x.card_business_id = $1 or x.requester_business_id = $1 order by x.created_at desc limit 200`, [req.query.businessId])).rows;
      return { exchanges: r.map(x => ({ id: x.id, direction: x.card_business_id === req.query.businessId ? 'incoming' : 'outgoing', status: x.status, metAt: x.met_at, metOn: x.met_on, note: x.note,
        createdAt: x.created_at, decidedAt: x.decided_at, savedToCrm: !!x.saved_at,
        other: x.card_business_id === req.query.businessId ? { businessId: x.requester_business_id, name: x.req_name, slug: x.req_listed ? x.req_slug : null } : { businessId: x.card_business_id, name: x.card_name, slug: x.card_listed ? x.card_slug : null } })) };
    });
  });

  // The card's business approves or declines; the requester may withdraw. Approval saves both contacts with the meeting and a follow-up task.
  app.post('/exchanges/:id', { schema: { tags: ['cards'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['approve', 'decline', 'withdraw']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const x = (await t.query('select * from card_exchanges where id = $1', [req.params.id])).rows[0];
      if (!x) throw notFound('exchange');
      const side = req.body.action === 'withdraw' ? x.requester_business_id : x.card_business_id;
      await requireBizRole(t, side, ['owner', 'manager']);
      if (x.status !== 'requested') throw conflict('exchange_closed', 'This request was already answered.');
      const status = req.body.action === 'approve' ? 'approved' : req.body.action === 'decline' ? 'declined' : 'withdrawn';
      await t.query('update card_exchanges set status = $2, decided_by = $3, decided_at = now() where id = $1', [x.id, status, a.userId]);
      if (status === 'approved') {
        await t.query('select app.save_card_exchange($1)', [x.id]);
        const them = await name(t, x.card_business_id);
        for (const u of await leadsOf(t, x.requester_business_id)) await notify(t, { userId: u, event: 'card.exchange_approved', title: `${them} approved your contact exchange`, body: 'Their contact is saved in your CRM with a follow-up task.', link: '/portal/crm', dedupeKey: `cxa:${x.id}:${u}` });
      }
      await audit(t, { actor: a.userId, action: 'card.exchange_' + req.body.action, targetType: 'card_exchange', targetId: x.id, businessId: side });
      return { ok: true };
    });
  });
};
