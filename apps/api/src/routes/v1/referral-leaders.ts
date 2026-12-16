import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Tx } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { bad, conflict, forbidden, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';

const uuid = z.string().uuid();
const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

// Steven, 16 December 2026: the member who brings in the most new members is highlighted at events more than members who are not as active.
// He chose "New members brought in" as what counts. This rule is shown to members and administrators wherever the referral leader appears.
export const REFERRAL_LEADER_RULE = [
  'A new member counts for the member who referred them when the membership office approves their application and they named that member on the application, used that member\'s referral link, or came through that member\'s Bring Three invitation.',
  'Each new member counts once, for one member.',
  'The referral leader for a month is the member business with the most new members approved during that calendar month.',
  'If two or more members have the same count, the member who reached that count first is chosen.',
  'Only members in good standing can be chosen. Suspended, canceled and expired memberships are left out.',
  'The membership office records the choice, and the referral leader is highlighted at the events the office picks for that month.',
].join(' ');

const IN_STANDING = `m.status in ('active','grace','past_due','approved_unpaid')`;

/** Called when the membership office approves an application. Credits the referring member once, and closes a matching Bring Three invitation. */
export async function creditReferral(t: Tx, app: { id: string; business_id: string; applicant_user_id: string; referred_by_business_id?: string | null; referral_source?: string | null }) {
  const email = (await t.query('select lower(email) e from users where id = $1', [app.applicant_user_id])).rows[0]?.e as string | undefined;
  const invite = email ? (await t.query(`select id, sponsor_business_id from bring_three_invites where lower(contact_email) = $1 and credited_business_id is null
    and status not in ('replaced','declined','expired','invalid') ${app.referred_by_business_id ? 'and sponsor_business_id = $2' : ''} order by created_at limit 1`,
    app.referred_by_business_id ? [email, app.referred_by_business_id] : [email])).rows[0] : undefined;
  const referrer = app.referred_by_business_id ?? invite?.sponsor_business_id ?? null;
  if (!referrer || referrer === app.business_id) return null;
  const source = app.referred_by_business_id ? (app.referral_source ?? 'chosen') : 'bring_three';
  const c = (await t.query(`insert into member_referral_credits(referrer_business_id, new_business_id, application_id, source) values ($1,$2,$3,$4)
    on conflict (new_business_id) do nothing returning id`, [referrer, app.business_id, app.id, source])).rows[0];
  if (!c) return null;
  if (invite && invite.sponsor_business_id === referrer) {
    await t.query(`update bring_three_invites set status = 'approved', credited_business_id = $2, last_activity_at = now() where id = $1`, [invite.id, app.business_id]);
    await t.query(`insert into bring_three_events(invite_id, status, note) values ($1,'approved','Application approved by the membership office')`, [invite.id]);
    await t.query(`update membership_applications set bring_three_invite_id = $2 where id = $1`, [app.id, invite.id]);
  }
  const nb = (await t.query('select display_name from businesses where id = $1', [app.business_id])).rows[0]?.display_name;
  const leads = (await t.query(`select user_id from business_members where business_id = $1 and status = 'active' and role in ('owner','manager')`, [referrer])).rows;
  for (const l of leads) await notify(t, { userId: l.user_id, event: 'referral.credit', title: `${nb} joined THE NET and counts as your referral`, link: '/portal/referrals?tab=leaders', dedupeKey: `mrc:${c.id}:${l.user_id}` });
  return c.id as string;
}

async function standings(t: Tx, month: string) {
  const start = `${month}-01`;
  const r = await t.query(`with c as (
      select cr.referrer_business_id b, cr.credited_at, row_number() over (partition by cr.referrer_business_id order by cr.credited_at) n
      from member_referral_credits cr where cr.revoked_at is null and cr.credited_at >= $1::date and cr.credited_at < ($1::date + interval '1 month'))
    select c.b, b.display_name, b.slug, count(*)::int new_members, max(c.credited_at) last_at,
      (select x.credited_at from c x where x.b = c.b order by x.n desc limit 1) reached_at,
      exists (select 1 from memberships m where m.business_id = c.b and ${IN_STANDING}) eligible
    from c join businesses b on b.id = c.b group by c.b, b.display_name, b.slug
    order by count(*) desc, reached_at asc`, [start]);
  return r.rows.map((x, i) => ({ rank: i + 1, businessId: x.b, name: x.display_name, slug: x.slug, newMembers: x.new_members, reachedAt: x.reached_at, eligible: x.eligible }));
}

async function canChoose(t: Tx) {
  return (await t.query(`select app.has_perm('events.manage') or app.has_perm('members.approve') ok`)).rows[0].ok as boolean;
}

export const referralLeaderRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/rule', { schema: { tags: ['referral-leaders'] } }, async () => ({ rule: REFERRAL_LEADER_RULE, counts: 'New members brought in' }));

  /** Listed member businesses an applicant can name as the member who referred them. Only names already shown in the public directory. */
  app.get('/referrers', { schema: { tags: ['referral-leaders'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = await t.query(`select b.id, b.slug, b.display_name, b.city from businesses b where b.status = 'active' and app.biz_listed(b.id) order by b.display_name limit 5000`);
    return { referrers: r.rows.map(x => ({ id: x.id, slug: x.slug, name: x.display_name, city: x.city })) };
  }));

  app.get('/leaders', { schema: { tags: ['referral-leaders'], querystring: z.object({ month: MONTH.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const month = req.query.month ?? (await t.query(`select to_char(now() at time zone 'America/Chicago', 'YYYY-MM') m`)).rows[0].m;
      const list = await standings(t, month);
      const h = (await t.query(`select h.*, b.display_name, p.display_name chooser from referral_highlights h join businesses b on b.id = h.business_id left join public_people p on p.id = h.chosen_by where h.month = $1::date`, [`${month}-01`])).rows[0];
      const events = h ? (await t.query(`select e.id, e.title, e.starts_at from referral_highlight_events x join events e on e.id = x.event_id where x.highlight_id = $1 order by e.starts_at`, [h.id])).rows : [];
      return { month, rule: REFERRAL_LEADER_RULE, standings: list, canChoose: await canChoose(t),
        highlight: h ? { id: h.id, businessId: h.business_id, name: h.display_name, newMembers: h.new_members, chosenBy: h.chooser, chosenAt: h.chosen_at, note: h.note,
          events: events.map(e => ({ id: e.id, title: e.title, startsAt: e.starts_at })) } : null };
    });
  });

  app.post('/leaders/:month/choose', { schema: { tags: ['referral-leaders'], params: z.object({ month: MONTH }), body: z.object({ note: z.string().max(500).optional() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      if (!a.mfa || !(await canChoose(t))) throw forbidden();
      if ((await t.query(`select 1 from referral_highlights where month = $1::date`, [`${req.params.month}-01`])).rowCount) throw conflict('already_chosen', 'The referral leader for this month is already recorded.');
      const list = await standings(t, req.params.month);
      const top = list.find(x => x.eligible);
      if (!top) throw bad('no_referrals', 'No new members were credited to a member in good standing this month.');
      const h = (await t.query(`insert into referral_highlights(month, business_id, new_members, rule, standings, chosen_by, note) values ($1::date,$2,$3,$4,$5,$6,$7) returning id`,
        [`${req.params.month}-01`, top.businessId, top.newMembers, REFERRAL_LEADER_RULE, JSON.stringify(list), a.userId, req.body.note ?? null])).rows[0];
      const leads = (await t.query(`select user_id from business_members where business_id = $1 and status = 'active' and role in ('owner','manager')`, [top.businessId])).rows;
      for (const l of leads) await notify(t, { userId: l.user_id, event: 'referral.highlight', title: 'You are THE NET referral leader of the month', link: '/portal/referrals?tab=leaders', dedupeKey: `rh:${h.id}:${l.user_id}` });
      await audit(t, { actor: a.userId, action: 'referral_leader.chosen', targetType: 'referral_highlight', targetId: h.id, businessId: top.businessId, detail: { month: req.params.month, newMembers: top.newMembers } });
      return { id: h.id, businessId: top.businessId, name: top.name, newMembers: top.newMembers };
    });
    return reply.code(201).send(out);
  });

  app.post('/highlights/:id/events', { schema: { tags: ['referral-leaders'], params: z.object({ id: uuid }), body: z.object({ eventId: uuid }) } }, async (req, reply) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      if (!a.mfa || !(await canChoose(t))) throw forbidden();
      if (!(await t.query('select 1 from referral_highlights where id = $1', [req.params.id])).rowCount) throw notFound('highlight');
      if (!(await t.query(`select 1 from events where id = $1 and status <> 'canceled'`, [req.body.eventId])).rowCount) throw notFound('event');
      await t.query(`insert into referral_highlight_events(highlight_id, event_id, added_by) values ($1,$2,$3) on conflict do nothing`, [req.params.id, req.body.eventId, a.userId]);
    });
    return reply.code(201).send({ ok: true });
  });

  app.post('/highlights/:id/events/:eventId/remove', { schema: { tags: ['referral-leaders'], params: z.object({ id: uuid, eventId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      if (!a.mfa || !(await canChoose(t))) throw forbidden();
      await t.query('delete from referral_highlight_events where highlight_id = $1 and event_id = $2', [req.params.id, req.params.eventId]);
    });
    return { ok: true };
  });

  app.get('/highlights', { schema: { tags: ['referral-leaders'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = await t.query(`select h.id, to_char(h.month, 'YYYY-MM') as hmonth, h.new_members, b.display_name, b.slug,
      coalesce((select json_agg(json_build_object('id', e.id, 'title', e.title, 'startsAt', e.starts_at) order by e.starts_at) from referral_highlight_events x join events e on e.id = x.event_id where x.highlight_id = h.id), '[]') events
      from referral_highlights h join businesses b on b.id = h.business_id order by h.month desc limit 24`);
    return { rule: REFERRAL_LEADER_RULE, highlights: r.rows.map(x => ({ id: x.id, month: x.hmonth, newMembers: x.new_members, name: x.display_name, slug: x.slug, events: x.events })) };
  }));

  /** Event ids that carry a referral leader highlight, for the public event pages. */
  app.get('/highlights/by-event', { schema: { tags: ['referral-leaders'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = await t.query(`select x.event_id, b.display_name, b.slug, to_char(h.month, 'YYYY-MM') as hmonth from referral_highlight_events x join referral_highlights h on h.id = x.highlight_id
      join businesses b on b.id = h.business_id join events e on e.id = x.event_id where e.starts_at > now() - interval '1 day'`);
    return { events: Object.fromEntries(r.rows.map(x => [x.event_id, { name: x.display_name, slug: x.slug, month: x.hmonth }])) };
  }));

  /** The new members credited to one member business, for that business's CRM and for administrators. */
  app.get('/credits', { schema: { tags: ['referral-leaders'], querystring: z.object({ businessId: uuid.optional(), month: MONTH.optional() }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const admin = (await t.query(`select app.has_perm('members.read') ok`)).rows[0].ok as boolean;
      if (req.query.businessId) { if (!admin && !(await t.query('select app.in_biz($1) ok', [req.query.businessId])).rows[0].ok) throw forbidden(); }
      else if (!admin) throw forbidden();
      const r = await t.query(`select cr.id, cr.source, cr.credited_at, cr.revoked_at, cr.revoked_reason, nb.display_name new_name, nb.slug new_slug, rb.id ref_id, rb.display_name ref_name
        from member_referral_credits cr join businesses nb on nb.id = cr.new_business_id join businesses rb on rb.id = cr.referrer_business_id
        where ($1::uuid is null or cr.referrer_business_id = $1) and ($2::date is null or (cr.credited_at >= $2::date and cr.credited_at < $2::date + interval '1 month'))
        order by cr.credited_at desc limit 500`, [req.query.businessId ?? null, req.query.month ? `${req.query.month}-01` : null]);
      return { credits: r.rows.map(x => ({ id: x.id, source: x.source, creditedAt: x.credited_at, revoked: x.revoked_at ? { at: x.revoked_at, reason: x.revoked_reason } : null,
        newMember: { name: x.new_name, slug: x.new_slug }, referrer: { businessId: x.ref_id, name: x.ref_name } })) };
    });
  });

  app.post('/credits/:id/revoke', { schema: { tags: ['referral-leaders'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.approve');
      const r = await t.query('update member_referral_credits set revoked_at = now(), revoked_reason = $2 where id = $1 and revoked_at is null returning referrer_business_id', [req.params.id, req.body.reason]);
      if (!r.rowCount) throw notFound('credit');
      await audit(t, { actor: a.userId, action: 'referral_credit.revoked', targetType: 'referral_credit', targetId: req.params.id, businessId: r.rows[0].referrer_business_id, detail: { reason: req.body.reason } });
    });
    return { ok: true };
  });
};
