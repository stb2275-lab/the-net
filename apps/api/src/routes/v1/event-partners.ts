import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, conflict, notFound } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';
import { partnerConsentText } from './events.js';

// E-09 Add to My Site (MBP 11). The host of a published public event invites partner businesses. An approved partner gets a responsive
// embed, a link card and an add-to-calendar download for its own website, and a distinct referral link for each channel. Every link points
// to the same event and the same registration list, so capacity, duplicate protection, cancellations and the waitlist apply once.
// Embeds and link cards carry public fields only and may be framed only by the origins the partner lists.
const uuid = z.string().uuid();
const CHANNELS = ['website', 'embed', 'link_card', 'email', 'social', 'print', 'other'] as const;
const MEMBER_CHANNELS = ['email', 'social', 'other'] as const;
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];

async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }

/** An allowed embed origin is scheme and host only, https, with an optional port. */
export function normalizeOrigin(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    if ((u.pathname && u.pathname !== '/') || u.search || u.hash) return null;
    if (!/^[a-z0-9.-]+$/i.test(u.hostname) || !u.hostname.includes('.')) return null;
    return u.origin.toLowerCase();
  } catch { return null; }
}

export const eventPartnerRoutes: FastifyPluginAsyncZod = async (app) => {
  const web = app.cfg.PUBLIC_WEB_URL;
  const linkView = (l: any) => ({ id: l.id, channel: l.channel, token: l.token, url: `${web}/r/${l.token}`, clicks: l.clicks, registrations: l.regs ?? 0 });

  async function partnerRows(t: Tx, where: string, args: unknown[]) {
    const rows = (await t.query(`select p.*, b.display_name, b.slug, i.title, i.starts_at, i.status as event_status, i.visibility, i.organizer_business_id, i.host_name, app.event_is_network(p.event_id) as network_event
      from event_partners p join businesses b on b.id = p.business_id cross join lateral app.event_partner_info(p.id) i where ${where} order by p.created_at`, args)).rows;
    const out = [];
    for (const p of rows) {
      const links = (await t.query(`select l.*, app.event_link_regs(l.id) as regs from event_partner_links l where l.partner_id = $1 order by l.created_at`, [p.id])).rows;
      out.push({ id: p.id, eventId: p.event_id, eventTitle: p.title, eventStartsAt: p.starts_at, eventStatus: p.event_status, eventVisibility: p.visibility, networkEvent: p.network_event, hostName: p.host_name,
        business: { id: p.business_id, name: p.display_name, slug: p.slug }, status: p.status, allowedOrigins: p.allowed_origins, decidedAt: p.decided_at,
        links: links.map(linkView), embedReady: p.status === 'approved' && p.visibility === 'public' && ['published', 'canceled', 'completed'].includes(p.event_status) });
    }
    return out;
  }

  // Host view: partners of one event with their links and the registrations each link brought in (counts only).
  app.get('/events/:eventId', { schema: { tags: ['event-partners'], params: z.object({ eventId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.eventId])).rows[0].o) throw notFound('event');
      const direct = (await t.query(`select coalesce(sum(quantity),0)::int n from event_registrations where event_id = $1 and partner_link_id is null and status in ('confirmed','pending_payment','waitlisted')`, [req.params.eventId])).rows[0].n;
      return { partners: await partnerRows(t, 'p.event_id = $1', [req.params.eventId]), directRegistrations: direct };
    });
  });

  // The host invites a member business to place the event on its site. The partner's owners and managers are told.
  app.post('/events/:eventId', { schema: { tags: ['event-partners'], params: z.object({ eventId: uuid }), body: z.object({ businessId: uuid }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const e = (await t.query('select id, title, organizer_business_id, visibility, status from events where id = $1', [req.params.eventId])).rows[0];
      if (!e || !(await t.query('select app.event_owner($1) as o', [e.id])).rows[0].o) throw notFound('event');
      if (['canceled', 'completed'].includes(e.status)) throw bad('event_closed');
      if (req.body.businessId === e.organizer_business_id) throw bad('host_is_not_partner', 'The host business already has the event on THE NET calendar.');
      if (!(await t.query('select app.biz_listed($1) as l', [req.body.businessId])).rows[0].l) throw bad('partner_not_in_standing', 'That business is not an active member of THE NET.');
      const old = (await t.query('select id, status from event_partners where event_id = $1 and business_id = $2', [e.id, req.body.businessId])).rows[0];
      let id: string;
      if (old && ['invited', 'approved'].includes(old.status)) throw conflict('already_partner');
      if (old) { await t.query(`update event_partners set status = 'invited', decided_by = null, decided_at = null where id = $1`, [old.id]); id = old.id; }
      else id = (await t.query('insert into event_partners(event_id, business_id, invited_by) values ($1,$2,$3) returning id', [e.id, req.body.businessId, a.userId])).rows[0].id;
      for (const u of await leadsOf(t, req.body.businessId)) await notify(t, { userId: u, event: 'event.partner', title: `You're invited to partner on "${e.title}"`, link: '/portal/events?tab=partner', dedupeKey: `ep-invite:${id}:${Date.now()}` });
      await audit(t, { actor: a.userId, action: 'event.partner_invite', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { partner: req.body.businessId } });
      return { id, status: 'invited' };
    });
    return reply.code(201).send(out);
  });

  // Partner view: the events this business has been invited to place on its site.
  app.get('/mine', { schema: { tags: ['event-partners'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      return { partners: await partnerRows(t, `p.business_id = $1 and p.status <> 'removed'`, [req.query.businessId]) };
    });
  });

  // The partner approves or declines; the host removes a partner. Removing stops the partner's embed and links.
  app.post('/:id', { schema: { tags: ['event-partners'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['approve', 'decline', 'remove']) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query('select p.*, i.title, i.organizer_business_id from event_partners p cross join lateral app.event_partner_info(p.id) i where p.id = $1', [req.params.id])).rows[0];
      if (!p) throw notFound('partner');
      const act = req.body.action;
      if (act === 'remove') {
        if (!(await t.query('select app.event_owner($1) as o', [p.event_id])).rows[0].o) throw notFound('partner');
        if (p.status === 'removed') return { ok: true, status: 'removed' };
      } else {
        await requireBizRole(t, p.business_id, ['owner', 'manager']);
        if (p.status !== 'invited') throw bad('not_pending', 'This invitation was already answered.');
      }
      const st = act === 'approve' ? 'approved' : act === 'decline' ? 'declined' : 'removed';
      await t.query('update event_partners set status = $2, decided_by = $3, decided_at = now() where id = $1', [p.id, st, a.userId]);
      const notifyBiz = act === 'remove' ? p.business_id : p.organizer_business_id;
      for (const u of await leadsOf(t, notifyBiz)) await notify(t, { userId: u, event: 'event.partner', title: act === 'remove' ? `Your business is no longer a partner on "${p.title}"` : `A partner ${act === 'approve' ? 'accepted' : 'declined'} your invitation to partner on "${p.title}"`, link: act === 'remove' ? '/portal/events?tab=partner' : `/portal/events?id=${p.event_id}`, dedupeKey: `ep-${st}:${p.id}:${Date.now()}` });
      await audit(t, { actor: a.userId, action: 'event.partner_' + act, targetType: 'event', targetId: p.event_id, businessId: act === 'remove' ? p.organizer_business_id : p.business_id, detail: { partner: p.business_id } });
      return { ok: true, status: st };
    });
  });

  // The partner lists the website origins allowed to frame its embed (https scheme and host only).
  app.put('/:id/origins', { schema: { tags: ['event-partners'], params: z.object({ id: uuid }), body: z.object({ origins: z.array(z.string().max(200)).max(10) }) } }, async (req) => {
    const a = req.requireUser();
    const norm: string[] = [];
    for (const o of req.body.origins.filter(x => x.trim())) {
      const n = normalizeOrigin(o);
      if (!n) throw bad('bad_origin', `${o.slice(0, 80)} is not a website origin. Use the form https://www.example.com with no path.`);
      if (!norm.includes(n)) norm.push(n);
    }
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query('select * from event_partners where id = $1', [req.params.id])).rows[0];
      if (!p) throw notFound('partner');
      await requireBizRole(t, p.business_id, ['owner', 'manager']);
      if (p.status !== 'approved') throw bad('not_approved');
      await t.query('update event_partners set allowed_origins = $2 where id = $1', [p.id, norm]);
      await audit(t, { actor: a.userId, action: 'event.partner_origins', targetType: 'event', targetId: p.event_id, businessId: p.business_id, detail: { origins: norm } });
      return { ok: true, allowedOrigins: norm };
    });
  });

  // A distinct referral link for one channel. Asking again for the same channel returns the same link.
  app.post('/:id/links', { schema: { tags: ['event-partners'], params: z.object({ id: uuid }), body: z.object({ channel: z.enum(CHANNELS) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      const p = (await t.query('select * from event_partners where id = $1', [req.params.id])).rows[0];
      if (!p) throw notFound('partner');
      await requireBizRole(t, p.business_id, ['owner', 'manager']);
      if (p.status !== 'approved') throw bad('not_approved');
      // RR-162: a members-only event is shared with members only, so its partners get email, social and other links, never website ones.
      const vis = (await t.query('select visibility from app.event_partner_info($1)', [p.id])).rows[0]?.visibility;
      if (vis !== 'public' && !MEMBER_CHANNELS.includes(req.body.channel as any)) throw bad('members_event_channel', 'This event is for members, so it can be shared by email, social post or a direct link, not on a public website.');
      const old = (await t.query('select l.*, app.event_link_regs(l.id) as regs from event_partner_links l where partner_id = $1 and channel = $2', [p.id, req.body.channel])).rows[0];
      if (old) return linkView(old);
      const l = (await t.query('insert into event_partner_links(partner_id, event_id, channel, token, created_by) values ($1,$2,$3,$4,$5) returning *',
        [p.id, p.event_id, req.body.channel, randomBytes(12).toString('base64url'), a.userId])).rows[0];
      return linkView({ ...l, regs: 0 });
    });
    return reply.code(201).send(out);
  });

  // Public: the event's public fields for an embed or link card. Nothing about registrants, and no virtual meeting link.
  app.get('/embed/:token', { schema: { tags: ['event-partners'], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16}$/) }) } }, async (req) => {
    const e = await app.db.system(async t => (await t.query('select * from app.event_embed($1)', [req.params.token])).rows[0]);
    if (!e) throw notFound('event');
    const spotsLeft = e.capacity ? Math.max(0, e.capacity - e.seats_used) : null;
    return { event: { id: e.event_id, title: e.title, description: e.description, kind: e.kind, startsAt: e.starts_at, endsAt: e.ends_at, timeZone: e.time_zone, venueName: e.venue_name,
      address: e.address, isVirtual: e.is_virtual, capacity: e.capacity, spotsLeft, full: spotsLeft === 0, status: e.status, canceledReason: e.status === 'canceled' ? e.canceled_reason : null,
      guestsCanRegister: e.guest_eligibility === 'public', host: { name: e.host_name, slug: e.host_slug }, updatedAt: e.updated_at,
      eventUrl: `${web}/events/${e.event_id}`, calendarUrl: `${app.cfg.API_PUBLIC_URL}/v1/events/${e.event_id}/calendar.ics` },
      partner: { name: e.partner_name, slug: e.partner_slug }, channel: e.channel, allowedOrigins: e.allowed_origins };
  });

  // Public: the member business behind a partner link for this event, name and page only, so the registration form can name it.
  app.get('/link/:token/partner', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['event-partners'], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16}$/) }), querystring: z.object({ eventId: uuid }) } }, async (req) => {
    const p = await app.db.system(async t => (await t.query('select * from app.event_link_partner($1, $2)', [req.params.token, req.query.eventId])).rows[0]);
    if (!p) throw notFound('link');
    return { partner: { name: p.name, slug: p.slug }, consentText: partnerConsentText(p.name) };
  });

  // Public: a click on a referral link. Counted, then the visitor goes to the event page with the link attached to registration.
  app.get('/go/:token', { schema: { tags: ['event-partners'], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16}$/) }) } }, async (req) => {
    const ev = await app.db.system(async t => (await t.query('select app.event_link_click($1) as e', [req.params.token])).rows[0].e);
    if (!ev) throw notFound('link');
    return { eventId: ev, url: `${web}/events/${ev}?ref=${req.params.token}` };
  });
};
