import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomUUID, createHmac } from 'node:crypto';
import { z } from 'zod';
import QRCode from 'qrcode';
import { audit } from '../../lib/audit.js';
import { bad, notFound, forbidden, conflict } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { notifyChange } from '../../lib/realtime.js';
import { enqueue } from '../../lib/outbox.js';
import { hashToken } from '../../security/tokens.js';
import { eventIcs, expandRecurrence } from '../../lib/ics.js';
import type { Tx } from '../../db.js';
import { eventLaunchRoutes } from './event-launches.js';
import { approvalStep, clearApprovals } from '../../lib/approvals.js';

import { award } from './classroom.js';
const uuid = z.string().uuid();
const KINDS = ['networking', 'grand_opening', 'ribbon_cutting', 'anniversary', 'product_launch', 'seminar', 'workshop', 'webinar', 'training', 'conference', 'trade_show', 'community',
  'member_appreciation', 'virtual_meeting', 'industry'] as const;
const eventBody = z.object({
  organizerBusinessId: uuid, kind: z.enum(KINDS), title: z.string().trim().min(3).max(160), description: z.string().max(8000).default(''),
  coverAssetId: uuid.nullable().optional(), startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }), timeZone: z.string().max(64),
  venueName: z.string().max(160).optional(), address: z.string().max(400).optional(), virtualUrl: z.string().regex(/^https:\/\//).max(500).optional(),
  capacity: z.number().int().min(1).max(100000).optional(), registrationDeadline: z.string().datetime({ offset: true }).optional(),
  guestEligibility: z.enum(['members_only', 'members_and_guests', 'public']).default('members_and_guests'),
  cancellationPolicy: z.string().max(2000).default(''), refundPolicy: z.string().max(2000).default(''),
  agenda: z.array(z.object({ time: z.string().max(40), item: z.string().max(300) })).max(60).default([]),
  speakers: z.array(z.object({ name: z.string().max(120), title: z.string().max(200).optional(), memberUserId: uuid.optional() })).max(40).default([]),
  sponsorsText: z.string().max(1000).optional(), sponsorBusinessIds: z.array(uuid).max(20).optional(), accessibility: z.string().max(2000).optional(), industryId: z.number().int().optional(),
  visibility: z.enum(['public', 'members']).default('members'), recurrenceRule: z.string().regex(/^FREQ=(DAILY|WEEKLY|MONTHLY);[A-Z0-9=;]*$/).max(120).optional(),
  reminderOffsetsMinutes: z.array(z.number().int().min(5).max(20160)).max(4).default([1440, 60]),
  // RR-184: true only for THE NET's own events, set by THE NET's events office. Left out, it follows the creator: the events office posts
  // THE NET events, everyone else posts member events.
  networkEvent: z.boolean().optional(),
  tickets: z.array(z.object({ name: z.string().min(1).max(80), priceCents: z.number().int().min(0).default(0), quantity: z.number().int().min(1).optional(),
    membersOnly: z.boolean().default(false), salesStart: z.string().datetime({ offset: true }).optional(), salesEnd: z.string().datetime({ offset: true }).optional() })).max(10).default([{ name: 'General admission', priceCents: 0, membersOnly: false }]),
});

// An edit changes only the fields it sends. Defaults belong to creation; applying them on an edit would silently reset fields
// such as visibility and guest eligibility (found while building E-09: a date change turned a public event into a members event).
const eventPatchBody = z.object(Object.fromEntries(Object.entries(eventBody.omit({ organizerBusinessId: true, recurrenceRule: true, tickets: true, networkEvent: true }).shape)
  .map(([k, v]) => [k, ((v as any).def?.type === 'default' ? (v as any).unwrap() : v).optional()]))) as unknown as ReturnType<typeof eventPatchTyped>;
function eventPatchTyped() { return eventBody.omit({ organizerBusinessId: true, recurrenceRule: true, tickets: true, networkEvent: true }).partial(); }

/** Sponsor businesses named on an event: each must be a business in good standing. Returns the de-duplicated list. */
async function checkSponsorIds(t: Tx, ids?: string[]) {
  const list = [...new Set(ids ?? [])];
  if (!list.length) return [];
  const ok = (await t.query('select id from businesses where id = any($1) and app.biz_listed(id)', [list])).rows.length;
  if (ok !== list.length) throw bad('sponsor_not_listed', 'Each sponsor must be a member business in good standing.');
  return list;
}

function validTz(tz: string) { try { Intl.DateTimeFormat(undefined, { timeZone: tz }); return true; } catch { return false; } }

/** RR-184: the line every member event carries. Members attend by contacting the host; THE NET does not register anyone for it. */
export const CONTACT_HOST = 'To attend, contact the host.';

function eventView(e: any, viewerRegistered: boolean) {
  return { id: e.id, networkEvent: !!e.network_event, attend: e.network_event ? 'register' : 'contact_host', organizerBusinessId: e.organizer_business_id, organizerName: e.organizer_name, organizerSlug: e.organizer_slug, kind: e.kind, title: e.title, description: e.description,
    coverAssetId: e.cover_asset_id, startsAt: e.starts_at, endsAt: e.ends_at, timeZone: e.time_zone, venueName: e.venue_name, address: e.address,
    virtualUrl: (e.network_event && viewerRegistered) || e.is_owner ? e.virtual_url : null, hasVirtualLink: !!e.virtual_url, capacity: e.capacity, registrationDeadline: e.registration_deadline,
    guestEligibility: e.guest_eligibility, cancellationPolicy: e.cancellation_policy, refundPolicy: e.refund_policy, agenda: e.agenda, speakers: e.speakers,
    sponsorsText: e.sponsors_text, sponsorBusinessIds: e.sponsor_business_ids ?? [], accessibility: e.accessibility, visibility: e.visibility, status: e.status, seriesId: e.series_id, postId: e.post_id,
    confirmed: e.confirmed ?? 0, waitlisted: e.waitlisted ?? 0, spotsLeft: e.capacity ? Math.max(0, e.capacity - (e.confirmed ?? 0)) : null, canceledReason: e.canceled_reason };
}
const SELECT = `select e.*, b.display_name as organizer_name, case when app.biz_listed(b.id) then b.slug end as organizer_slug, app.event_owner(e.id) as is_owner,
  (select coalesce(sum(quantity),0)::int from event_registrations r where r.event_id = e.id and r.status in ('confirmed','pending_payment')) as confirmed,
  (select count(*)::int from event_registrations r where r.event_id = e.id and r.status = 'waitlisted') as waitlisted
  from events e join businesses b on b.id = e.organizer_business_id`;

/** Keeps the event's social post in step with the event (database function app.sync_event_post) and tells connected clients. */
async function syncEventPost(t: Tx, eventId: string) {
  const pid = (await t.query('select app.sync_event_post($1) as p', [eventId])).rows[0]?.p;
  await notifyChange(t, 'event', eventId, { public: true });
  if (pid) await notifyChange(t, 'post', pid, { public: true });
}

/** Moves waitlisted registrations into open spots, oldest first. Called after any cancellation or capacity change. */
async function promoteWaitlist(t: Tx, eventId: string) {
  const title = (await t.query('select title from events where id = $1', [eventId])).rows[0]?.title ?? 'the event';
  const moved = (await t.query('select * from app.promote_waitlist($1)', [eventId])).rows;
  for (const r of moved) {
    if (r.user_id) await notify(t, { userId: r.user_id, event: 'event.registration', title: r.new_status === 'pending_payment' ? `A spot opened at ${title}. Complete your ticket purchase to keep it.` : `You're in: a spot opened at ${title}`, link: `/events/${eventId}`, dedupeKey: `wl-promote:${r.registration_id}` });
  }
}

/** Registrants cannot take a row lock on an event they do not manage (row level security applies
 *  UPDATE policies to SELECT ... FOR UPDATE), so seat allocation serializes on a transaction-scoped
 *  advisory lock keyed by the event id instead. */
async function lockEvent(t: Tx, eventId: string) {
  await t.query(`select pg_advisory_xact_lock(hashtextextended($1::text, 7274))`, [eventId]);
}

/** RR-162: the words a member agrees to when a partner business may follow up. Shown on the form and kept on the consent record. */
const PUBLIC_GUESTS = 'Choose The public site so non-members can find the event.';

export function partnerConsentText(partner: string) { return `Share my name and email with ${partner}, the member business that shared this event, so they can follow up with me.`; }

/** RR-184: thank-you notes and surveys belong to THE NET's own events, which register people. */
async function networkOnly(t: Tx, eventId: string) {
  const r = (await t.query('select network_event from events where id = $1', [eventId])).rows[0];
  if (r && !r.network_event) throw bad('member_event', 'Member events have no sign-up list. ' + CONTACT_HOST);
}

export const eventRoutes: FastifyPluginAsyncZod = async (app) => {
  await app.register(eventLaunchRoutes);
  const ticketToken = (regId: string) => createHmac('sha256', app.cfg.FIELD_ENCRYPTION_KEY).update(`event-ticket|${regId}`).digest('base64url').slice(0, 24);
  app.post('/', { schema: { tags: ['events'], body: eventBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!validTz(b.timeZone)) throw bad('bad_time_zone');
    if (new Date(b.endsAt) <= new Date(b.startsAt)) throw bad('end_before_start', 'The end must be after the start.');
    if (['webinar', 'virtual_meeting'].includes(b.kind) && !b.virtualUrl) throw bad('virtual_link_required');
    if (!b.virtualUrl && !b.address) throw bad('location_required', 'Add an address or a virtual meeting link.');
    if (b.guestEligibility === 'public' && b.visibility !== 'public') throw bad('public_guests_need_public_site', PUBLIC_GUESTS);
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      await requireBizRole(t, b.organizerBusinessId, ['owner', 'manager']);
      const office = (await t.query(`select app.has_perm('events.manage') ok`)).rows[0].ok as boolean;
      if (b.networkEvent && !office) throw forbidden('network_event_staff_only', "Only THE NET's events office can post a THE NET event.");
      const net = b.networkEvent ?? office;
      // RR-184: a member event has no registration, tickets, seat limit or sign-up deadline. People contact the host to attend.
      if (net && b.tickets.some(x => x.priceCents > 0) && !b.refundPolicy.trim()) throw bad('refund_policy_required', 'Paid events must state a refund policy before tickets go on sale.');
      const sponsorIds = await checkSponsorIds(t, b.sponsorBusinessIds);
      const starts = b.recurrenceRule ? expandRecurrence(b.recurrenceRule, new Date(b.startsAt), b.timeZone) : [new Date(b.startsAt)];
      const dur = new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime();
      const seriesId = starts.length > 1 ? randomUUID() : null;
      const ids: string[] = [];
      for (const s of starts) {
        const deadlineShift = b.registrationDeadline ? new Date(b.registrationDeadline).getTime() - new Date(b.startsAt).getTime() : null;
        const r = await t.query(`insert into events(organizer_business_id, created_by, kind, title, description, cover_asset_id, starts_at, ends_at, time_zone, venue_name, address, virtual_url, capacity,
          registration_deadline, guest_eligibility, cancellation_policy, refund_policy, agenda, speakers, sponsors_text, accessibility, industry_id, visibility, recurrence_rule, series_id, reminder_offsets_minutes, sponsor_business_ids, network_event)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28) returning id`,
          [b.organizerBusinessId, a.userId, b.kind, b.title, b.description, b.coverAssetId ?? null, s, new Date(s.getTime() + dur), b.timeZone, b.venueName ?? null, b.address ?? null,
            b.virtualUrl ?? null, net ? b.capacity ?? null : null, net && deadlineShift !== null ? new Date(s.getTime() + deadlineShift) : null, b.guestEligibility, b.cancellationPolicy, net ? b.refundPolicy : '',
            JSON.stringify(b.agenda), JSON.stringify(b.speakers), b.sponsorsText ?? null, b.accessibility ?? null, b.industryId ?? null, b.visibility, b.recurrenceRule ?? null, seriesId, b.reminderOffsetsMinutes, sponsorIds, net]);
        if (net) for (const [i, tk] of b.tickets.entries()) await t.query(`insert into ticket_types(event_id, name, price_cents, quantity, members_only, sales_start, sales_end, sort) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [r.rows[0].id, tk.name, tk.priceCents, tk.quantity ?? null, tk.membersOnly, tk.salesStart ?? null, tk.salesEnd ?? null, i]);
        ids.push(r.rows[0].id);
      }
      await audit(t, { actor: a.userId, action: 'event.create', targetType: 'event', targetId: ids[0], businessId: b.organizerBusinessId, detail: { occurrences: ids.length, networkEvent: net } });
      return { id: ids[0], occurrenceIds: ids, seriesId, networkEvent: net };
    });
    return reply.code(201).send(out);
  });

  app.patch('/:id', { schema: { tags: ['events'], params: z.object({ id: uuid }), body: eventPatchBody } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.timeZone && !validTz(b.timeZone)) throw bad('bad_time_zone');
    return app.db.tx(req.ctx(), async t => {
      const e = (await t.query('select * from events where id = $1 for update', [req.params.id])).rows[0];
      if (!e || !(await t.query('select app.event_owner($1) as o', [e.id])).rows[0].o) throw notFound('event');
      if (['canceled', 'completed'].includes(e.status)) throw bad('event_closed');
      const vis = b.visibility ?? e.visibility;
      if ((b.guestEligibility ?? e.guest_eligibility) === 'public' && vis !== 'public') throw bad('public_guests_need_public_site', PUBLIC_GUESTS);
      if (b.startsAt || b.endsAt) { if (new Date(b.endsAt ?? e.ends_at) <= new Date(b.startsAt ?? e.starts_at)) throw bad('end_before_start', 'The end must be after the start.'); }
      const map: Record<string, string> = { kind: 'kind', title: 'title', description: 'description', coverAssetId: 'cover_asset_id', startsAt: 'starts_at', endsAt: 'ends_at', timeZone: 'time_zone',
        venueName: 'venue_name', address: 'address', virtualUrl: 'virtual_url', capacity: 'capacity', registrationDeadline: 'registration_deadline', guestEligibility: 'guest_eligibility',
        cancellationPolicy: 'cancellation_policy', refundPolicy: 'refund_policy', sponsorsText: 'sponsors_text', accessibility: 'accessibility', industryId: 'industry_id', visibility: 'visibility', reminderOffsetsMinutes: 'reminder_offsets_minutes' };
      const sets: string[] = []; const vals: unknown[] = [e.id];
      for (const [k, v] of Object.entries(b)) {
        if (v === undefined) continue;
        if (!e.network_event && ['capacity', 'registrationDeadline', 'refundPolicy'].includes(k)) continue;
        const col = map[k];
        if (col) { vals.push(v); sets.push(`${col} = $${vals.length}`); }
        if (k === 'agenda' || k === 'speakers') { vals.push(JSON.stringify(v)); sets.push(`${k} = $${vals.length}::jsonb`); }
        if (k === 'sponsorBusinessIds') { vals.push(await checkSponsorIds(t, v as string[])); sets.push(`sponsor_business_ids = $${vals.length}`); }
      }
      if (b.capacity !== undefined && e.capacity && b.capacity < e.capacity) {
        const used = (await t.query(`select app.event_seats_used($1) as n`, [e.id])).rows[0].n;
        if (b.capacity < used) throw bad('capacity_below_registrations', `${used} people are already registered.`);
      }
      if (sets.length) await t.query(`update events set ${sets.join(', ')} where id = $1`, vals);
      // RR-164 (E-04, E-14): a live members event moved to the public site goes back to THE NET for approval; an event waiting for
      // approval that is moved back to members goes live at once, as members events do.
      let status = e.status;
      if (vis !== e.visibility) {
        if (vis === 'public' && e.status === 'published') status = 'pending_approval';
        if (vis === 'members' && e.status === 'pending_approval') status = 'published';
        if (status !== e.status) await t.query('update events set status = $2 where id = $1', [e.id, status]);
      }
      if (b.capacity !== undefined) await promoteWaitlist(t, e.id);
      await syncEventPost(t, e.id);
      const timeChanged = (b.startsAt && new Date(b.startsAt).getTime() !== new Date(e.starts_at).getTime()) || (b.address && b.address !== e.address);
      if (timeChanged && e.status === 'published') {
        const regs = (await t.query(`select distinct user_id from event_registrations where event_id = $1 and status in ('confirmed','pending_payment','waitlisted') and user_id is not null`, [e.id])).rows;
        for (const r of regs) await notify(t, { userId: r.user_id, event: 'event.upcoming', title: `${e.title} has a new time or place`, link: `/events/${e.id}`, dedupeKey: `ev-change:${e.id}:${Date.now()}:${r.user_id}` });
      }
      await audit(t, { actor: a.userId, action: 'event.update', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { fields: Object.keys(b) } });
      return { ok: true, status };
    });
  });

  // Members-only events go live as soon as the host publishes them. Public events wait for an administrator's approval.
  app.post('/:id/publish', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const e = (await t.query('select * from events where id = $1 for update', [req.params.id])).rows[0];
      if (!e || !(await t.query('select app.event_owner($1) as o', [e.id])).rows[0].o) throw notFound('event');
      if (e.status !== 'draft') throw conflict('not_draft');
      const ids = e.series_id ? (await t.query(`select id from events where series_id = $1 and status = 'draft'`, [e.series_id])).rows.map(r => r.id) : [e.id];
      const status = e.visibility === 'public' ? 'pending_approval' : 'published';
      for (const id of ids) { await t.query('update events set status = $2 where id = $1', [id, status]); if (status === 'published') await syncEventPost(t, id); }
      await audit(t, { actor: a.userId, action: 'event.submit', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { status, occurrences: ids.length } });
      return { status };
    });
  });

  // RR-184: THE NET's events office can take a member's event on as a THE NET event (sign-up, tickets, check-in), for example when THE NET
  // runs it with the member. A free general admission ticket is added if the event has none. Moving back is refused once anyone is registered.
  app.post('/:id/network', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ networkEvent: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'events.manage');
      const e = (await t.query('select * from events where id = $1 for update', [req.params.id])).rows[0];
      if (!e) throw notFound('event');
      if (!req.body.networkEvent && (await t.query(`select 1 from event_registrations where event_id = $1 and status <> 'canceled' limit 1`, [e.id])).rowCount) throw conflict('has_registrations', 'People are registered for this event.');
      await t.query('update events set network_event = $2 where id = $1', [e.id, req.body.networkEvent]);
      if (req.body.networkEvent) await t.query('select app.network_event_default_ticket($1)', [e.id]);
      await syncEventPost(t, e.id);
      await audit(t, { actor: a.userId, action: 'event.network', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { networkEvent: req.body.networkEvent } });
      return { ok: true, networkEvent: req.body.networkEvent };
    });
  });

  // RR-119: public events waiting for approval, with any first approval already recorded.
  app.get('/review-queue', { schema: { tags: ['admin'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'events.approve');
      const rows = (await t.query(`select e.id, e.title, e.starts_at, e.time_zone, e.venue_name, b.display_name host, e.created_at,
          (select coalesce(array_agg(coalesce(p.display_name, 'Administrator') order by v.created_at), '{}') from approval_votes v left join public_people p on p.id = v.approver_user_id
            where v.kind = 'event' and v.target_id = e.id) approved_by
        from events e join businesses b on b.id = e.organizer_business_id where e.status = 'pending_approval' order by e.starts_at limit 200`)).rows;
      const need = (await t.query(`select coalesce((select approvals_required from approval_policies where association_id = app.cur_assoc() and kind = 'event'), 1) n`)).rows[0].n;
      return { approvalsRequired: need, events: rows.map(e => ({ id: e.id, title: e.title, startsAt: new Date(e.starts_at).toISOString(), timeZone: e.time_zone, venue: e.venue_name, host: e.host, approvedBy: e.approved_by })) };
    });
  });

  app.post('/:id/review', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ decision: z.enum(['approve', 'suspend', 'cancel', 'return_to_draft']), reason: z.string().min(3).max(1000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'events.approve');
      // RR-119: a second administrator's approval when the office requires two.
      if (req.body.decision === 'approve') {
        const step = await approvalStep(t, 'event', req.params.id, a.userId);
        if (!step.done) {
          if (!(await t.query('select 1 from events where id = $1', [req.params.id])).rowCount) throw notFound('event');
          await audit(t, { actor: a.userId, action: 'event.first_approval', targetType: 'event', targetId: req.params.id, detail: { reason: req.body.reason, approvals: step.have, needed: step.need } });
          return { ok: true, status: 'awaiting_second_approval', approvals: step.have, needed: step.need };
        }
      } else await clearApprovals(t, 'event', req.params.id);
      const st = { approve: 'published', suspend: 'suspended', cancel: 'canceled', return_to_draft: 'draft' }[req.body.decision];
      const e = (await t.query(`update events set status = $2, approved_by = case when $2 = 'published' then $3::uuid else approved_by end, approved_at = case when $2 = 'published' then now() else approved_at end,
        canceled_reason = case when $2 = 'canceled' then $4 else canceled_reason end where id = $1 returning *`, [req.params.id, st, a.userId, req.body.reason])).rows[0];
      if (!e) throw notFound('event');
      await syncEventPost(t, e.id);
      if (st === 'canceled') { await t.query('select app.event_stop_scheduled_posts($1)', [e.id]); await notifyRegistrantsCanceled(t, e); }
      const hosts = (await t.query(`select user_id from business_members where business_id = $1 and status = 'active' and role in ('owner','manager')`, [e.organizer_business_id])).rows;
      for (const h of hosts) await notify(t, { userId: h.user_id, event: 'moderation.decision', title: `Your event "${e.title}" was ${st === 'published' ? 'approved' : st.replace('_', ' ')}`, body: req.body.reason, link: `/portal/events?id=${e.id}`, dedupeKey: `ev-review:${e.id}:${st}:${Date.now()}` });
      await audit(t, { actor: a.userId, action: 'event.' + req.body.decision, targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { reason: req.body.reason } });
      return { ok: true, status: st };
    });
  });

  async function notifyRegistrantsCanceled(t: Tx, e: any) {
    const regs = (await t.query(`select id, user_id, guest_email, status from event_registrations where event_id = $1 and status in ('confirmed','pending_payment','waitlisted')`, [e.id])).rows;
    for (const r of regs) {
      if (r.user_id) await notify(t, { userId: r.user_id, event: 'event.upcoming', title: `${e.title} was canceled`, body: e.canceled_reason ?? '', link: `/events/${e.id}`, dedupeKey: `ev-cancel:${e.id}:${r.id}` });
    }
    // Paid registrations are refunded by the payments module; free ones are simply closed.
    await t.query(`update event_registrations set status = 'canceled' where event_id = $1 and status in ('waitlisted','pending_payment')`, [e.id]);
    await t.query(`update event_registrations set status = 'canceled' where event_id = $1 and status = 'confirmed' and order_id is null`, [e.id]);
  }

  app.post('/:id/cancel', { schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().min(5).max(1000), wholeSeries: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const e = (await t.query('select * from events where id = $1 for update', [req.params.id])).rows[0];
      if (!e || !(await t.query('select app.event_owner($1) as o', [e.id])).rows[0].o) throw notFound('event');
      const targets = req.body.wholeSeries && e.series_id ? (await t.query(`select * from events where series_id = $1 and starts_at >= now() and status not in ('canceled','completed')`, [e.series_id])).rows : [e];
      for (const x of targets) {
        await t.query(`update events set status = 'canceled', canceled_reason = $2 where id = $1`, [x.id, req.body.reason]);
        await t.query('select app.event_stop_scheduled_posts($1)', [x.id]);
        await syncEventPost(t, x.id);
        await notifyRegistrantsCanceled(t, { ...x, canceled_reason: req.body.reason });
      }
      await audit(t, { actor: a.userId, action: 'event.cancel', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { reason: req.body.reason, count: targets.length } });
      return { ok: true, canceled: targets.length };
    });
  });

  // Click test W-12: how many upcoming events are open to members only, so a visitor does not read an active calendar as empty. Count only.
  app.get('/members-only-count', { schema: { tags: ['events'] } }, async (req) => app.db.tx(req.ctx(), async t =>
    ({ count: (await t.query('select app.members_only_upcoming_events() n')).rows[0].n as number })));

  app.get('/', { schema: { tags: ['events'], querystring: z.object({ from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(),
    kind: z.enum(KINDS).optional(), industryId: z.coerce.number().int().optional(), businessId: uuid.optional(), q: z.string().max(120).optional(), mine: z.coerce.boolean().optional(), hosting: z.coerce.boolean().optional(),
    limit: z.coerce.number().int().min(1).max(500).default(30) }) } }, async (req) => {
    const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      const w = [q.hosting ? `app.event_owner(e.id)` : `e.status in ('published','canceled')`]; const v: unknown[] = [];
      v.push(q.from ?? new Date().toISOString()); w.push(`e.ends_at >= $${v.length}`);
      if (q.to) { v.push(q.to); w.push(`e.starts_at <= $${v.length}`); }
      if (q.kind) { v.push(q.kind); w.push(`e.kind = $${v.length}`); }
      if (q.industryId) { v.push(q.industryId); w.push(`e.industry_id = $${v.length}`); }
      if (q.businessId) { v.push(q.businessId); w.push(`e.organizer_business_id = $${v.length}`); }
      if (q.q) { v.push('%' + q.q + '%'); w.push(`(e.title ilike $${v.length} or e.description ilike $${v.length})`); }
      if (q.mine) w.push(`exists (select 1 from event_registrations r where r.event_id = e.id and r.user_id = app.uid() and r.status in ('confirmed','pending_payment','waitlisted'))`);
      v.push(q.limit);
      // RR-177: when more events fall in the window than the limit, live events are kept first and canceled ones fill what is left,
      // so a run of canceled events can never push a published one off a calendar or list. The rows still come back in start order.
      const r = await t.query(`select * from (${SELECT} where ${w.join(' and ')} order by e.status = 'canceled', e.starts_at limit $${v.length}) s order by s.starts_at, s.id`, v);
      // With mine=true each event carries the member's own registration id, so the member can cancel it from a list.
      const regs = new Map<string, { id: string; status: string }>();
      if (q.mine && req.auth && r.rows.length) for (const x of (await t.query(`select distinct on (event_id) event_id, id, status from event_registrations where user_id = $1 and event_id = any($2) and status in ('confirmed','pending_payment','waitlisted') order by event_id, created_at desc`, [req.auth.userId, r.rows.map(e => e.id)])).rows) regs.set(x.event_id, { id: x.id, status: x.status });
      return { events: r.rows.map(e => ({ ...eventView(e, false), ...(q.mine ? { myRegistrationId: regs.get(e.id)?.id ?? null, myRegistrationStatus: regs.get(e.id)?.status ?? null } : {}) })) };
    });
  });

  app.get('/:id', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const e = (await t.query(`${SELECT} where e.id = $1`, [req.params.id])).rows[0];
      if (!e) throw notFound('event');
      const mine = req.auth ? (await t.query(`select id, status, quantity, checked_in_at, waitlist_position from event_registrations where event_id = $1 and user_id = $2 and status <> 'canceled' order by created_at desc limit 1`, [e.id, req.auth.userId])).rows[0] : null;
      const invite = req.auth ? (await t.query('select id, response from event_invites where event_id = $1 and user_id = $2', [e.id, req.auth.userId])).rows[0] : null;
      // RR-184: a member event shows how to reach the host and the member businesses co-hosting it.
      const contact = e.network_event ? null : (await t.query('select app.page_contact($1) c', [e.organizer_business_id])).rows[0].c ?? null;
      const socials = e.network_event ? null : (await t.query(`select instagram_handle, facebook_handle, linkedin_handle, tiktok_handle from businesses where id = $1 and app.biz_listed(id)`, [e.organizer_business_id])).rows[0];
      const cohosts = (await t.query('select * from app.event_cohosts($1)', [e.id])).rows.map(x => ({ businessId: x.business_id, name: x.name, slug: x.slug }));
      const tickets = !e.network_event ? [] : (await t.query(`select tt.id, tt.name, tt.price_cents, tt.currency, tt.quantity, tt.members_only, tt.sales_start, tt.sales_end,
        (select coalesce(sum(quantity),0)::int from event_registrations r where r.ticket_type_id = tt.id and r.status in ('confirmed','pending_payment')) as sold from ticket_types tt where tt.event_id = $1 order by tt.sort`, [e.id])).rows;
      return { event: eventView(e, mine?.status === 'confirmed'), myRegistration: mine ?? null, myInvite: invite ?? null,
        tickets: tickets.map(x => ({ id: x.id, name: x.name, priceCents: x.price_cents, currency: x.currency, membersOnly: x.members_only, salesStart: x.sales_start, salesEnd: x.sales_end,
          remaining: x.quantity ? Math.max(0, x.quantity - x.sold) : null })),
        policies: { cancellation: e.cancellation_policy, refund: e.refund_policy },
        cohosts, host: e.network_event ? null : { name: e.organizer_name, slug: e.organizer_slug, contact, attendLine: CONTACT_HOST,
          socialHandles: socials ? { instagram: socials.instagram_handle, facebook: socials.facebook_handle, linkedin: socials.linkedin_handle, tiktok: socials.tiktok_handle } : {} } };
    });
  });

  // Registration. Capacity is enforced under a row lock on the event, so two people cannot take the last seat at the same time.
  // Paid tickets are held as pending_payment until the payments module confirms the charge.
  async function register(t: Tx, eventId: string, userId: string | null, ticketTypeId: string | null, quantity: number, followupConsent: boolean, ip: string, idem: string | null, guest?: { name: string; email: string }, ref?: string | null, partnerFollowupConsent = false) {
    if (idem) { const dup = (await t.query('select id, status from event_registrations where idempotency_key = $1', [idem])).rows[0]; if (dup) return dup; }
    await lockEvent(t, eventId);
    // One registration list: the same person arriving through several partner links or the event page holds one seat.
    const existing = userId
      ? (await t.query(`select id, status, waitlist_position from event_registrations where event_id = $1 and user_id = $2 and status in ('confirmed','pending_payment','waitlisted')`, [eventId, userId])).rows[0]
      : (await t.query(`select id, status, waitlist_position from event_registrations where event_id = $1 and guest_email = $2 and status in ('confirmed','pending_payment','waitlisted')`, [eventId, guest!.email])).rows[0];
    if (existing) return { ...existing, duplicate: true, waitlistPosition: existing.waitlist_position, title: '', event: null };
    let partnerLinkId: string | null = null;
    if (ref) {
      partnerLinkId = (await t.query('select app.event_link_for($1, $2) as l', [ref, eventId])).rows[0].l ?? null;
    }
    const e = (await t.query(`select * from events where id = $1`, [eventId])).rows[0];
    if (!e || e.status !== 'published') throw notFound('open event');
    if (!e.network_event) throw bad('contact_host', 'This is a member event. ' + CONTACT_HOST);
    if (e.registration_deadline && new Date(e.registration_deadline) < new Date()) throw bad('registration_closed');
    if (new Date(e.ends_at) < new Date()) throw bad('event_over');
    const member = userId ? (await t.query('select app.active_member() as m')).rows[0].m : false;
    if (e.guest_eligibility === 'members_only' && !member) throw forbidden('members_only', 'This event is for active members of THE NET.');
    const tt = ticketTypeId ? (await t.query('select * from ticket_types where id = $1 and event_id = $2', [ticketTypeId, eventId])).rows[0]
      : (await t.query('select * from ticket_types where event_id = $1 order by sort limit 1', [eventId])).rows[0];
    if (!tt) throw bad('ticket_type_invalid');
    if (tt.members_only && !member) throw forbidden('members_only_ticket');
    if ((tt.sales_start && new Date(tt.sales_start) > new Date()) || (tt.sales_end && new Date(tt.sales_end) < new Date())) throw bad('ticket_sales_closed');
    if (tt.price_cents > 0 && app.cfg.PAYMENTS_LIVE === 'off') throw bad('payments_not_enabled', 'Ticket sales are not turned on yet for THE NET.');
    if (tt.price_cents > 0 && (await t.query(`select app.control('payments.paused') as p`)).rows[0].p) throw bad('payments_paused');
    const used = (await t.query(`select app.event_seats_used($1) as n`, [eventId])).rows[0].n;
    const ttUsed = (await t.query(`select app.ticket_seats_used($1) as n`, [tt.id])).rows[0].n;
    const full = (e.capacity && used + quantity > e.capacity) || (tt.quantity && ttUsed + quantity > tt.quantity);
    // RR-165 (E-19): the ticket code is worked out from the registration id with the server key, so the member can open
    // My ticket any time (and a waitlisted member gets a working ticket once promoted). Only its hash is stored, as before.
    const regId = randomUUID();
    const qr = ticketToken(regId);
    let consentId: number | null = null;
    if (followupConsent && userId) {
      const c = await t.query(`insert into consent_records(user_id, channel, purpose, granted, source, text_shown, ip) values ($1,'crm_followup',$2,true,'event_registration',$3,$4) returning id`,
        [userId, 'event:' + eventId, 'Share my name and email with the host so they can follow up with me about this event and their business.', ip]);
      consentId = c.rows[0].id;
    }
    // RR-162: a member who came through a partner's link may also let that partner business follow up. The words shown name the partner.
    let partnerConsent = false;
    if (partnerFollowupConsent && userId && partnerLinkId && ref) {
      const pb = (await t.query('select * from app.event_link_partner($1, $2)', [ref, eventId])).rows[0];
      if (pb && pb.business_id !== e.organizer_business_id) {
        await t.query(`insert into consent_records(user_id, channel, purpose, granted, source, text_shown, ip) values ($1,'crm_followup',$2,true,'event_registration',$3,$4)`,
          [userId, 'event-partner:' + eventId, partnerConsentText(pb.name), ip]);
        partnerConsent = true;
      }
    }
    const status = full ? 'waitlisted' : tt.price_cents > 0 ? 'pending_payment' : 'confirmed';
    const pos = full ? (await t.query(`select app.event_waitlist_count($1) + 1 as n`, [eventId])).rows[0].n : null;
    const r = await t.query(`insert into event_registrations(event_id, ticket_type_id, user_id, guest_name, guest_email, status, quantity, qr_token_hash, followup_consent, consent_record_id, waitlist_position, idempotency_key, partner_link_id, partner_followup_consent, id)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id, status`,
      [eventId, tt.id, userId, guest?.name ?? null, guest?.email ?? null, status, quantity, hashToken(qr), followupConsent, consentId, pos, idem, partnerLinkId, partnerConsent, regId]);
    return { ...r.rows[0], qrToken: status === 'confirmed' ? qr : null, waitlistPosition: pos, priceCents: tt.price_cents, title: e.title, event: e };
  }

  app.post('/:id/register', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({
    ticketTypeId: uuid.optional(), quantity: z.number().int().min(1).max(10).default(1), followupConsent: z.boolean().default(false), partnerFollowupConsent: z.boolean().default(false), policyAccepted: z.literal(true),
    idempotencyKey: z.string().min(8).max(80).optional(), ref: z.string().regex(/^[A-Za-z0-9_-]{16}$/).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const r = await register(t, req.params.id, a.userId, b.ticketTypeId ?? null, b.quantity, b.followupConsent, req.ip, b.idempotencyKey ? `${a.userId}:${b.idempotencyKey}` : null, undefined, b.ref ?? null, b.partnerFollowupConsent);
      if (r.duplicate) return { registrationId: r.id, status: r.status, qrToken: null, waitlistPosition: r.waitlistPosition ?? null, paymentRequired: r.status === 'pending_payment', alreadyRegistered: true };
      if (r.status === 'confirmed') await notify(t, { userId: a.userId, event: 'event.registration', title: `You're registered for ${r.title}`, link: `/events/${req.params.id}`, dedupeKey: `reg:${r.id}` });
      await t.query(`update event_invites set response = 'going', responded_at = now(), registration_id = $3 where event_id = $1 and user_id = $2`, [req.params.id, a.userId, r.id]);
      await notifyChange(t, 'event', req.params.id, { public: true });
      return { registrationId: r.id, status: r.status, qrToken: r.qrToken ?? null, waitlistPosition: r.waitlistPosition ?? null, paymentRequired: r.status === 'pending_payment' };
    });
    return reply.code(201).send(out);
  });

  // Guests without an account can register for public events that admit guests. Their email gets the confirmation; nothing else is shared.
  app.post('/:id/register-guest', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } }, schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({
    name: z.string().trim().min(1).max(120), email: z.string().email().max(254), ticketTypeId: uuid.optional(), policyAccepted: z.literal(true), ref: z.string().regex(/^[A-Za-z0-9_-]{16}$/).optional() }) } }, async (req, reply) => {
    const b = req.body;
    const out = await app.db.system(async t => {
      const e = (await t.query(`select guest_eligibility, visibility from events where id = $1`, [req.params.id])).rows[0];
      if (!e || e.visibility !== 'public' || e.guest_eligibility !== 'public') throw forbidden('guests_not_allowed', 'Sign in or join THE NET to register for this event.');
      const r = await register(t, req.params.id, null, b.ticketTypeId ?? null, 1, false, req.ip, null, { name: b.name, email: b.email.toLowerCase() }, b.ref ?? null);
      if (r.duplicate) return { registrationId: r.id, status: r.status, alreadyRegistered: true };
      if (r.status === 'pending_payment') throw bad('guest_paid_tickets_not_supported', 'Create a free account to buy tickets.');
      await enqueue(t, { userId: null, channel: 'email', to: b.email, template: 'event_registration_guest', locale: 'en', vars: { name: b.name, title: r.title, link: `${app.cfg.PUBLIC_WEB_URL}/events/${req.params.id}`,
        ticket: r.qrToken ? `${app.cfg.API_PUBLIC_URL}/v1/events/registrations/${r.id}/ticket.png?token=${r.qrToken}` : '' }, dedupeKey: `guest-reg:${r.id}` });
      return { registrationId: r.id, status: r.status };
    });
    return reply.code(201).send(out);
  });

  app.post('/registrations/:id/cancel', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`update event_registrations set status = 'canceled' where id = $1 and user_id = $2 and status in ('confirmed','waitlisted','pending_payment') returning event_id, order_id`, [req.params.id, a.userId])).rows[0];
      if (!r) throw notFound('registration');
      if (r.order_id) await app.jobs.send('payments.refund_registration', { registrationId: req.params.id });
      await t.query(`update event_invites set response = 'declined', responded_at = now() where event_id = $1 and user_id = $2`, [r.event_id, a.userId]);
      await promoteWaitlist(t, r.event_id);
      await notifyChange(t, 'event', r.event_id, { public: true });
      return { ok: true, refundRequested: !!r.order_id };
    });
  });

  // RR-165 (E-22): after the event. Once it has ended the host thanks the guests who came and sends the short survey; each goes
  // once, as an in-app notice to members who were checked in. Results are counts and comments only, shown to the host.
  const STANDARD_SURVEY = [
    { id: 'useful', text: 'How useful was this event for your business?', type: 'rating' },
    { id: 'again', text: 'Would you come to this host\'s next event?', type: 'choice', options: ['Yes', 'No'] },
    { id: 'comment', text: 'Anything the host should know?', type: 'text' },
  ];
  async function hostEvent(t: Tx, id: string) {
    const e = (await t.query('select id, title, status, starts_at, ends_at, organizer_business_id from events where id = $1', [id])).rows[0];
    if (!e) throw notFound('event');
    if (!(await t.query('select app.event_owner($1) as o', [id])).rows[0].o) throw forbidden();
    return e;
  }
  const ended = (e: any) => e.status === 'completed' || (e.status === 'published' && new Date(e.ends_at ?? e.starts_at).getTime() < Date.now());
  const cameUsers = async (t: Tx, id: string) => (await t.query(`select distinct user_id from event_registrations where event_id = $1 and status = 'confirmed' and checked_in_at is not null and user_id is not null`, [id])).rows.map(r => r.user_id as string);

  app.get('/:id/after', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const e = await hostEvent(t, req.params.id);
      const f = (await t.query('select * from event_followups where event_id = $1', [e.id])).rows[0];
      const c = (await t.query(`select count(*) filter (where checked_in_at is not null)::int as came, count(*) filter (where checked_in_at is not null and followup_consent)::int as agreed
        from event_registrations where event_id = $1 and status = 'confirmed'`, [e.id])).rows[0];
      const rs = (await t.query('select answers from event_survey_responses where event_id = $1 order by submitted_at desc', [e.id])).rows.map(r => r.answers);
      const ratings = rs.map(a => Number(a.useful)).filter(n => n >= 1 && n <= 5);
      return { ended: ended(e), came: c.came, agreedToFollowUp: c.agreed,
        thanks: f?.thanks_sent_at ? { sentAt: f.thanks_sent_at, count: f.thanks_count, message: f.thanks_message } : null,
        survey: f?.survey_sent_at ? { sentAt: f.survey_sent_at, count: f.survey_count } : null,
        results: { responses: rs.length, averageRating: ratings.length ? Math.round(ratings.reduce((x, y) => x + y, 0) / ratings.length * 10) / 10 : null,
          wouldComeAgain: rs.filter(a => a.again === 'Yes').length, wouldNotComeAgain: rs.filter(a => a.again === 'No').length,
          comments: rs.map(a => typeof a.comment === 'string' ? a.comment.trim() : '').filter(Boolean).slice(0, 50) } };
    });
  });

  app.post('/:id/after/thank-you', { schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({ message: z.string().trim().min(3).max(600) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const e = await hostEvent(t, req.params.id);
      await networkOnly(t, req.params.id);
      if (!ended(e)) throw bad('event_not_ended', 'The thank-you note opens once the event has ended.');
      const f = (await t.query('select thanks_sent_at from event_followups where event_id = $1 for update', [e.id])).rows[0];
      if (f?.thanks_sent_at) throw conflict('already_sent', 'The thank-you note was already sent.');
      const users = await cameUsers(t, e.id);
      if (!users.length) throw bad('nobody_checked_in', 'Nobody was checked in at the door, so there is no one to thank yet.');
      for (const u of users) await notify(t, { userId: u, event: 'event.followup', title: `Thank you for coming to ${e.title}`, body: req.body.message, link: `/events/${e.id}`, dedupeKey: `ev-thanks:${e.id}:${u}` });
      await t.query(`insert into event_followups(event_id, thanks_message, thanks_sent_at, thanks_count) values ($1,$2,now(),$3)
        on conflict (event_id) do update set thanks_message = excluded.thanks_message, thanks_sent_at = excluded.thanks_sent_at, thanks_count = excluded.thanks_count`, [e.id, req.body.message, users.length]);
      await audit(t, { actor: a.userId, action: 'event.thank_you', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { count: users.length } });
      return { ok: true, sent: users.length };
    });
  });

  app.post('/:id/after/survey', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const e = await hostEvent(t, req.params.id);
      await networkOnly(t, req.params.id);
      if (!ended(e)) throw bad('event_not_ended', 'The survey opens once the event has ended.');
      const f = (await t.query('select survey_sent_at from event_followups where event_id = $1 for update', [e.id])).rows[0];
      if (f?.survey_sent_at) throw conflict('already_sent', 'The survey was already sent.');
      const users = await cameUsers(t, e.id);
      if (!users.length) throw bad('nobody_checked_in', 'Nobody was checked in at the door, so there is no one to ask yet.');
      await t.query(`insert into event_surveys(event_id, questions) values ($1,$2) on conflict (event_id) do nothing`, [e.id, JSON.stringify(STANDARD_SURVEY)]);
      for (const u of users) await notify(t, { userId: u, event: 'event.followup', title: `Two quick questions about ${e.title}`, body: 'Your answers go to the host and help make the next event better.', link: `/events/${e.id}#survey`, dedupeKey: `ev-survey:${e.id}:${u}` });
      await t.query(`insert into event_followups(event_id, survey_sent_at, survey_count) values ($1,now(),$2)
        on conflict (event_id) do update set survey_sent_at = excluded.survey_sent_at, survey_count = excluded.survey_count`, [e.id, users.length]);
      await audit(t, { actor: a.userId, action: 'event.survey_sent', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { count: users.length } });
      return { ok: true, sent: users.length };
    });
  });

  // The member's view of the survey: the questions when the host has sent it, and whether this member already answered.
  app.get('/:id/survey', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const s = (await t.query('select questions from event_surveys where event_id = $1', [req.params.id])).rows[0];
      const reg = (await t.query(`select id from event_registrations where event_id = $1 and user_id = $2 and status = 'confirmed' and checked_in_at is not null`, [req.params.id, a.userId])).rows[0];
      if (!s || !reg) return { survey: null };
      const done = (await t.query('select 1 from event_survey_responses where event_id = $1 and registration_id = $2', [req.params.id, reg.id])).rowCount;
      return { survey: { questions: s.questions, answered: !!done } };
    });
  });

  // RR-165 (E-19): My ticket. The signed-in member's confirmed registration for this event, with the QR picture, the full code
  // the host's scanner reads and a short ticket number. A registration made before RR-165 gets its code moved to the worked-out one.
  app.get('/:id/my-ticket', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    const regs = await app.db.tx(req.ctx(), t => t.query(`select r.id, r.status, r.quantity, r.checked_in_at, r.qr_token_hash, e.title, e.starts_at, e.time_zone
      from event_registrations r join events e on e.id = r.event_id where r.event_id = $1 and r.user_id = $2 and r.status <> 'canceled' order by r.created_at desc limit 1`, [req.params.id, a.userId]));
    const r = regs.rows[0];
    if (!r) throw notFound('registration');
    if (r.status !== 'confirmed') return { ticket: null, status: r.status };
    const tok = ticketToken(r.id);
    if (r.qr_token_hash !== hashToken(tok)) await app.db.system(t => t.query('update event_registrations set qr_token_hash = $3 where id = $1 and user_id = $2', [r.id, a.userId, hashToken(tok)]));
    const code = `thenet:ticket:${r.id}:${tok}`;
    return { status: r.status, ticket: { registrationId: r.id, number: r.id.slice(0, 8).toUpperCase(), quantity: r.quantity, checkedInAt: r.checked_in_at, title: r.title, startsAt: r.starts_at, timeZone: r.time_zone,
      code, qrSvg: await QRCode.toString(code, { type: 'svg', margin: 2, width: 280 }) } };
  });

  app.get('/registrations/:id/ticket.png', { schema: { tags: ['events'], params: z.object({ id: uuid }), querystring: z.object({ token: z.string().min(10).max(60) }) } }, async (req, reply) => {
    const ok = (await app.db.system(t => t.query(`select 1 from event_registrations where id = $1 and qr_token_hash = $2 and status = 'confirmed'`, [req.params.id, hashToken(req.query.token)]))).rowCount;
    if (!ok) throw notFound('ticket');
    const png = await QRCode.toBuffer(`thenet:ticket:${req.params.id}:${req.query.token}`, { width: 600, margin: 2 });
    return reply.header('content-type', 'image/png').header('cache-control', 'private, no-store').send(png);
  });

  app.post('/:id/check-in', { schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({ code: z.string().regex(/^thenet:ticket:[0-9a-f-]{36}:[\w-]{10,60}$/) }) } }, async (req) => {
    const a = req.requireUser();
    const [, , regId, token] = req.body.code.split(':');
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.id])).rows[0].o) throw forbidden();
      const r = (await t.query(`select r.*, coalesce(u.display_name, r.guest_name) as name from event_registrations r left join users u on u.id = r.user_id where r.id = $1 and r.event_id = $2 for update of r`, [regId, req.params.id])).rows[0];
      if (!r || r.qr_token_hash !== hashToken(token!)) throw bad('ticket_not_valid', 'This ticket is not valid for this event.');
      if (r.status !== 'confirmed') throw bad('ticket_not_confirmed', `This registration is ${r.status.replace('_', ' ')}.`);
      if (r.checked_in_at) return { ok: true, alreadyCheckedIn: true, name: r.name, checkedInAt: r.checked_in_at, quantity: r.quantity };
      await t.query('update event_registrations set checked_in_at = now(), checked_in_by = $2 where id = $1', [r.id, a.userId]);
      if (r.user_id) await award(t, r.user_id, 'event_attended', req.params.id);
      return { ok: true, alreadyCheckedIn: false, name: r.name, quantity: r.quantity };
    });
  });

  // RR-162: check-in at the door from the website. The host (or a team member running the event) taps Check in next to a confirmed
  // registration on the door list; no ticket scan is needed because the host sees the person. Same effects as a scanned check-in.
  app.post('/:id/attendees/:regId/check-in', { schema: { tags: ['events'], params: z.object({ id: uuid, regId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.id])).rows[0].o) throw forbidden();
      const r = (await t.query(`select * from event_registrations where id = $1 and event_id = $2 for update`, [req.params.regId, req.params.id])).rows[0];
      if (!r) throw notFound('registration');
      if (r.checked_in_at) return { ok: true, alreadyCheckedIn: true, checkedInAt: r.checked_in_at, quantity: r.quantity };
      if (r.status !== 'confirmed') throw bad('ticket_not_confirmed', `This registration is ${r.status.replace('_', ' ')}.`);
      await t.query('update event_registrations set checked_in_at = now(), checked_in_by = $2 where id = $1', [r.id, a.userId]);
      if (r.user_id) await award(t, r.user_id, 'event_attended', req.params.id);
      return { ok: true, alreadyCheckedIn: false, quantity: r.quantity };
    });
  });

  app.get('/:id/attendees', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.id])).rows[0].o) throw forbidden();
      // RR-55: names and businesses of other members come through app.event_attendee_names, since row security hides their users rows from the host.
      const r = await t.query(`select r.id, r.status, r.quantity, r.checked_in_at, r.followup_consent, r.created_at, r.waitlist_position, r.user_id,
        n.name, app.attendee_email(r.id) as email, n.business,
        (select c.id from crm_contacts c join events e on e.id = r.event_id where r.followup_consent and c.business_id = e.organizer_business_id and c.archived_at is null and c.merged_into is null
           and (c.linked_user_id = r.user_id or (r.user_id is null and c.email = r.guest_email)) order by c.created_at limit 1) as crm_contact_id
        from event_registrations r left join app.event_attendee_names($1) n on n.registration_id = r.id where r.event_id = $1 order by r.created_at`, [req.params.id]);
      const rows = r.rows;
      const confirmed = rows.filter(x => x.status === 'confirmed');
      return { attendees: rows.map(x => ({ id: x.id, name: x.name, business: x.business, status: x.status, quantity: x.quantity, checkedInAt: x.checked_in_at,
        followupConsent: x.followup_consent, crmContactId: x.crm_contact_id ?? null, email: x.email ?? null, registeredAt: x.created_at, waitlistPosition: x.waitlist_position })),
        analytics: { registered: confirmed.reduce((s, x) => s + x.quantity, 0), checkedIn: confirmed.filter(x => x.checked_in_at).reduce((s, x) => s + x.quantity, 0),
          waitlisted: rows.filter(x => x.status === 'waitlisted').length, canceled: rows.filter(x => x.status === 'canceled').length, consentedToFollowUp: rows.filter(x => x.followup_consent).length } };
    });
  });

  // RR-156 (S25-0305): event results for the host. Page visits count one per visitor per Central day (bots and the host's own people left
  // out); registered and checked-in count seats of confirmed registrations; attendance is checked in over registered; registered from visits
  // is confirmed registrations over visits. Partner registrations came through a partner website link.
  app.get('/:id/analytics', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.id])).rows[0].o) throw forbidden();
      const r = (await t.query(`select
          (select count(*) from page_views v where v.kind = 'event' and v.ref_id = $1)::int visits,
          (select count(*) from page_views v where v.kind = 'event' and v.ref_id = $1 and v.day >= ((now() at time zone 'America/Chicago')::date - 6))::int visits7,
          coalesce(sum(r.quantity) filter (where r.status = 'confirmed'), 0)::int registered,
          count(*) filter (where r.status = 'confirmed')::int registrations,
          coalesce(sum(r.quantity) filter (where r.status = 'confirmed' and r.checked_in_at is not null), 0)::int checked_in,
          count(*) filter (where r.status = 'waitlisted')::int waitlisted,
          count(*) filter (where r.status = 'pending_payment')::int pending_payment,
          count(*) filter (where r.status in ('canceled', 'refunded'))::int canceled,
          count(*) filter (where r.followup_consent and r.status not in ('canceled', 'refunded'))::int follow_up,
          count(*) filter (where r.partner_link_id is not null and r.status = 'confirmed')::int from_partners,
          count(*) filter (where r.user_id is null and r.status = 'confirmed')::int guests
        from event_registrations r where r.event_id = $1`, [req.params.id])).rows[0];
      const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
      return { eventId: req.params.id, visits: r.visits, visitsLast7Days: r.visits7, registrations: r.registrations, registered: r.registered, checkedIn: r.checked_in,
        attendancePct: pct(r.checked_in, r.registered), registeredFromVisitsPct: pct(r.registrations, r.visits), waitlisted: r.waitlisted, pendingPayment: r.pending_payment,
        canceled: r.canceled, followUpConsent: r.follow_up, fromPartners: r.from_partners, guests: r.guests,
        definitions: { visits: 'Visits to the public event page, one per visitor per day. Bots and your own people are not counted.',
          attendancePct: 'Checked-in seats out of registered seats.', registeredFromVisitsPct: 'Confirmed registrations out of page visits. Registrations from the app or a direct link also count.' } };
    });
  });

  app.get('/:id/calendar.ics', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req, reply) => {
    const e = await app.db.tx(req.ctx(), async t => (await t.query(`${SELECT} where e.id = $1`, [req.params.id])).rows[0]);
    if (!e) throw notFound('event');
    const ics = eventIcs({ id: e.id, title: e.title, description: e.description, startsAt: new Date(e.starts_at), endsAt: new Date(e.ends_at),
      location: e.address ?? e.venue_name ?? (e.virtual_url ? 'Online' : null), url: `${app.cfg.PUBLIC_WEB_URL}/events/${e.id}`, status: e.status, updatedAt: new Date(e.updated_at), organizer: e.organizer_name });
    return reply.header('content-type', 'text/calendar; charset=utf-8').header('content-disposition', `attachment; filename="event-${e.id.slice(0, 8)}.ics"`).send(ics);
  });

  // Instant invites. The host chooses an audience; the database resolves it without exposing the member list, and each member is invited at most once per event.
  app.post('/:id/invites', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } }, schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({
    audience: z.enum(['selected', 'followers', 'industry', 'city', 'network', 'attendees_of_past']), userIds: z.array(uuid).max(500).default([]),
    industryId: z.number().int().optional(), city: z.string().max(80).optional(), note: z.string().max(280).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.audience === 'selected' && !b.userIds.length) throw bad('choose_members');
    if (b.audience === 'industry' && !b.industryId) throw bad('choose_industry');
    if (b.audience === 'city' && !b.city) throw bad('choose_city');
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const e = (await t.query(`${SELECT} where e.id = $1`, [req.params.id])).rows[0];
      if (!e || !e.is_owner) throw forbidden();
      if (e.status !== 'published') throw bad('publish_first', 'Publish the event before sending invites.');
      if (new Date(e.ends_at) < new Date()) throw bad('event_over');
      const host = (await t.query('select display_name from users where id = $1', [a.userId])).rows[0].display_name;
      const ids = (await t.query('select * from app.invite_audience($1,$2,$3,$4,$5) as id', [e.id, b.audience, b.industryId ?? null, b.city ?? null, b.userIds])).rows.map(r => r.id as string);
      let sent = 0;
      for (const uid of ids) {
        const r = await t.query(`insert into event_invites(event_id, user_id, invited_by, audience) values ($1,$2,$3,$4) on conflict (event_id, user_id) do nothing returning id`, [e.id, uid, a.userId, b.audience]);
        if (!r.rowCount) continue;
        const when = new Date(e.starts_at).toLocaleString('en-US', { timeZone: e.time_zone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
        await notify(t, { userId: uid, event: 'event.invite', title: `${e.organizer_name} invited you to ${e.title}`, body: `${when}${b.note ? ' · ' + b.note : ''}`, link: `/events/${e.id}?invite=${r.rows[0].id}`,
          data: { eventId: e.id, inviteId: r.rows[0].id, actions: ['going', 'maybe', 'declined'] }, dedupeKey: `invite:${r.rows[0].id}` });
        sent++;
      }
      await t.query(`insert into event_invite_sends(event_id, sent_by, audience, audience_detail, recipients) values ($1,$2,$3,$4,$5)`,
        [e.id, a.userId, b.audience, JSON.stringify({ industryId: b.industryId ?? null, city: b.city ?? null, selected: b.userIds.length }), sent]);
      await audit(t, { actor: a.userId, action: 'event.invites_sent', targetType: 'event', targetId: e.id, businessId: e.organizer_business_id, detail: { audience: b.audience, sent } });
      return { sent, alreadyInvitedOrOptedOut: ids.length - sent };
    });
  });

  // One-tap RSVP from the invite notification. Going registers immediately (or waitlists when full).
  // The member's own invites, newest first, for one-tap answers on the website and in the apps.
  app.get('/invites/mine', { schema: { tags: ['events'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`select i.id, i.response, i.sent_at, e.id event_id, e.title, e.starts_at, e.time_zone, e.venue_name, e.status, e.network_event, b.display_name organizer, p.display_name inviter
        from event_invites i join events e on e.id = i.event_id join businesses b on b.id = e.organizer_business_id left join public_people p on p.id = i.invited_by
        where i.user_id = $1 and e.ends_at > now() - interval '1 day' order by e.starts_at limit 100`, [a.userId])).rows;
      return { invites: r.map(x => ({ id: x.id, response: x.response, eventId: x.event_id, title: x.title, startsAt: x.starts_at, timeZone: x.time_zone, venueName: x.venue_name, status: x.status, networkEvent: x.network_event, organizer: x.organizer, invitedBy: x.inviter, invitedAt: x.sent_at })) };
    });
  });
  app.post('/invites/:inviteId/respond', { schema: { tags: ['events'], params: z.object({ inviteId: uuid }), body: z.object({ response: z.enum(['going', 'maybe', 'declined']), followupConsent: z.boolean().default(false) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const inv = (await t.query('select * from event_invites where id = $1 and user_id = $2 for update', [req.params.inviteId, a.userId])).rows[0];
      if (!inv) throw notFound('invite');
      let registration: { id: string; status: string; qrToken?: string | null } | null = null;
      // RR-184: on a member event the answer is only the member's answer to the host. Nobody is registered, and to attend they contact the host.
      const network = (await t.query('select network_event from events where id = $1', [inv.event_id])).rows[0]?.network_event ?? false;
      if (!network) {
        await t.query('update event_invites set response = $2, responded_at = now() where id = $1', [inv.id, req.body.response]);
        await notifyChange(t, 'event', inv.event_id, { public: true });
        return { ok: true, response: req.body.response, registration: null, attend: 'contact_host', attendLine: CONTACT_HOST };
      }
      if (req.body.response === 'going') {
        const existing = (await t.query(`select id, status from event_registrations where event_id = $1 and user_id = $2 and status in ('confirmed','pending_payment','waitlisted')`, [inv.event_id, a.userId])).rows[0];
        registration = existing ?? await register(t, inv.event_id, a.userId, null, 1, req.body.followupConsent, req.ip, null);
        // RR-162: saying yes to follow-up later on an existing registration records it (it is never taken away here).
        if (existing && req.body.followupConsent && !(await t.query('select followup_consent from event_registrations where id = $1', [existing.id])).rows[0].followup_consent) {
          const c = await t.query(`insert into consent_records(user_id, channel, purpose, granted, source, text_shown, ip) values ($1,'crm_followup',$2,true,'event_registration',$3,$4) returning id`,
            [a.userId, 'event:' + inv.event_id, 'Share my name and email with the host so they can follow up with me about this event and their business.', req.ip]);
          await t.query('update event_registrations set followup_consent = true, consent_record_id = $2 where id = $1', [existing.id, c.rows[0].id]);
        }
        if (registration!.status === 'confirmed' && !existing) await notify(t, { userId: a.userId, event: 'event.registration', title: `You're registered`, link: `/events/${inv.event_id}`, dedupeKey: `reg:${registration!.id}` });
      } else {
        const r = await t.query(`update event_registrations set status = 'canceled' where event_id = $1 and user_id = $2 and status in ('confirmed','waitlisted','pending_payment') and order_id is null returning id`, [inv.event_id, a.userId]);
        if (r.rowCount) await promoteWaitlist(t, inv.event_id);
      }
      await t.query('update event_invites set response = $2, responded_at = now(), registration_id = $3 where id = $1', [inv.id, req.body.response, registration?.id ?? null]);
      await notifyChange(t, 'event', inv.event_id, { public: true });
      return { ok: true, response: req.body.response, registration: registration ? { id: registration.id, status: registration.status, qrToken: (registration as any).qrToken ?? null } : null };
    });
  });

  app.get('/:id/invites/summary', { schema: { tags: ['events'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.id])).rows[0].o) throw forbidden();
      const r = (await t.query(`select count(*)::int as invited, count(*) filter (where response = 'going')::int as going, count(*) filter (where response = 'maybe')::int as maybe,
        count(*) filter (where response = 'declined')::int as declined, count(*) filter (where response is null)::int as no_response from event_invites where event_id = $1`, [req.params.id])).rows[0];
      return { invited: r.invited, going: r.going, maybe: r.maybe, declined: r.declined, noResponse: r.no_response };
    });
  });

  app.put('/:id/survey', { schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({ questions: z.array(z.object({ id: z.string().max(20), text: z.string().min(3).max(300),
    type: z.enum(['rating', 'text', 'choice']), options: z.array(z.string().max(80)).max(10).optional() })).min(1).max(20) }) } }, async (req) => {
    req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.id])).rows[0].o) throw forbidden();
      await networkOnly(t, req.params.id);
      await t.query(`insert into event_surveys(event_id, questions) values ($1,$2) on conflict (event_id) do update set questions = excluded.questions`, [req.params.id, JSON.stringify(req.body.questions)]);
    });
    return { ok: true };
  });

  app.post('/:id/survey/responses', { schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({ answers: z.record(z.string(), z.union([z.string().max(2000), z.number().min(1).max(5)])) }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      // RR-165: answers come from guests who were checked in, once each, to a survey the host sent.
      if (!(await t.query('select 1 from event_surveys where event_id = $1', [req.params.id])).rowCount) throw notFound('survey');
      const reg = (await t.query(`select id from event_registrations where event_id = $1 and user_id = $2 and status = 'confirmed' and checked_in_at is not null`, [req.params.id, a.userId])).rows[0];
      if (!reg) throw forbidden('attendees_only');
      const ins = await t.query(`insert into event_survey_responses(event_id, registration_id, answers) values ($1,$2,$3) on conflict (event_id, registration_id) do nothing`, [req.params.id, reg.id, JSON.stringify(req.body.answers)]);
      if (!ins.rowCount) throw conflict('already_answered', 'You already answered this survey. Thank you.');
    });
    return { ok: true };
  });

  app.post('/:id/media', { schema: { tags: ['events'], params: z.object({ id: uuid }), body: z.object({ assetId: uuid, kind: z.enum(['photo', 'video', 'recording']) }) } }, async (req) => {
    req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.event_owner($1) as o', [req.params.id])).rows[0].o) throw forbidden();
      await t.query('insert into event_media(event_id, asset_id, kind) values ($1,$2,$3) on conflict do nothing', [req.params.id, req.body.assetId, req.body.kind]);
    });
    return { ok: true };
  });
};

/** Sends reminders at each event's configured offsets. Runs every five minutes; the dedupe key makes each reminder go once per registrant. */
export async function sendEventReminders(db: import('../../db.js').Db) {
  return db.system(async t => {
    const due = (await t.query(`select e.id, e.title, e.starts_at, e.time_zone, off from events e, unnest(e.reminder_offsets_minutes) off
      where e.status = 'published' and e.starts_at - make_interval(mins => off) <= now() and e.starts_at - make_interval(mins => off) > now() - interval '30 minutes'`)).rows;
    let n = 0;
    for (const d of due) {
      const regs = (await t.query(`select id, user_id from event_registrations where event_id = $1 and status = 'confirmed' and user_id is not null`, [d.id])).rows;
      for (const r of regs) if (await notify(t, { userId: r.user_id, event: 'event.upcoming', title: `Reminder: ${d.title} starts ${d.off >= 1440 ? 'tomorrow' : d.off >= 60 ? `in ${Math.round(d.off / 60)} hour${d.off >= 120 ? 's' : ''}` : `in ${d.off} minutes`}`,
        link: `/events/${d.id}`, dedupeKey: `reminder:${d.id}:${d.off}:${r.id}` })) n++;
    }
    await t.query(`update events set status = 'completed' where status = 'published' and ends_at < now() - interval '1 hour'`);
    return n;
  });
}
