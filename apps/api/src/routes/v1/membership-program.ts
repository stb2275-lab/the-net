// Membership types, access rules and the membership drive.
// Amounts stay open (null) until an administrator enters them; an open amount is never charged.
// Three membership types at most are offered at one time. Each lists the products it grants.
// While a membership drive runs, every active member has complete access. A drive can be extended as often as needed;
// each extension keeps its reason, who made it and the old and new end dates.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { audit } from '../../lib/audit.js';
import { bad, notFound, conflict } from '../../lib/errors.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';
import { PRODUCTS, PRODUCT_KEYS } from '../../lib/access.js';
import { addMonthsClamped } from '../../lib/waiver.js';
import type { Tx } from '../../db.js';

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().int().min(0).max(10_000_000).nullable();
const label = new Map(PRODUCTS.map(p => [p.key, p.label]));
const d = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

const dayBefore = (iso: string) => new Date(Date.parse(iso + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);

function driveOut(x: any, today: string) {
  return { id: x.id, name: x.name, startsOn: d(x.starts_on), endsOn: d(x.ends_on), months: x.months, priceCents: x.price_cents, interval: x.billing_interval,
    amountOpen: x.price_cents == null, fullAccess: x.full_access, status: x.status,
    running: x.status === 'active' && x.full_access && today >= d(x.starts_on)! && today < d(x.ends_on)!,
    lastDay: dayBefore(d(x.ends_on)!),
    startedAt: x.started_at, endedAt: x.ended_at, endedReason: x.ended_reason };
}
function typeOut(p: any) {
  const products = (p.products ?? []) as string[];
  return { id: p.id, tierRank: p.tier_rank, whoFor: p.who_for ?? null, name: p.name_en, nameEs: p.name_es, description: p.description_en, descriptionEs: p.description_es,
    priceCents: p.price_cents, interval: p.billing_interval, amountOpen: p.price_cents == null, active: p.active,
    products: products.filter(k => label.has(k)).map(k => ({ key: k, label: label.get(k)! })) };
}
async function today(t: Tx) {
  return d((await t.query(`select (now() at time zone a.time_zone)::date as d from associations a where a.id = app.cur_assoc()`)).rows[0]?.d) ?? new Date().toISOString().slice(0, 10);
}
async function types(t: Tx, activeOnly: boolean) {
  return (await t.query(`select p.*, coalesce(array_agg(e.feature_key) filter (where e.feature_key is not null), '{}') as products
    from membership_plans p left join plan_entitlements e on e.plan_id = p.id
    where p.tier_rank is not null ${activeOnly ? 'and p.active' : ''} group by p.id order by p.tier_rank, p.active desc, p.created_at desc`)).rows;
}
async function setProducts(t: Tx, planId: string, products: string[]) {
  await t.query('delete from plan_entitlements where plan_id = $1', [planId]);
  for (const k of new Set(products)) await t.query('insert into plan_entitlements(plan_id, feature_key) values ($1,$2)', [planId, k]);
}

// Steven, 19 December 2026: no free memberships on sign-up; an administrator grants one for a reason he named.
export const COMP_CATEGORIES = ['small_business', 'young_owner', 'grant_funded', 'cannot_afford', 'incubator', 'other'] as const;
export const compBody = z.object({ reason: z.string().trim().min(5).max(500), until: isoDate.optional(), access: z.enum(['complete', 'type']).default('complete'), planId: z.string().uuid().optional(),
  category: z.enum(COMP_CATEGORIES).optional() })
  .refine(x => x.access === 'complete' || !!x.planId, { message: 'Choose the membership type the free membership uses.', path: ['planId'] });

// ---------------------------------------------------------------- complimentary membership (no dues)
// An administrator lets a member in for free when needed. The reason is required, the last day is optional,
// and every grant, change and end is kept in membership_comp_history and the audit log. Nothing is charged.
// access: complete gives every product while free; type gives the products of the chosen membership type.
// When the free period ends the member goes back to their own type and, if their paid dues still run, their paid standing.
// The caller checks subscriptions.manage first.
export async function grantComplimentary(t: Tx, userId: string, businessId: string, b: z.infer<typeof compBody>) {
  const m = (await t.query('select * from memberships where business_id = $1 for update', [businessId])).rows[0];
  if (!m) throw conflict('no_membership', 'The business needs an approved membership application first.');
  if (m.status === 'suspended') throw conflict('membership_suspended', 'Reactivate the membership first.');
  if (m.stripe_subscription_id) throw conflict('subscription_in_place', 'This membership has a card subscription. Cancel it with the card processor before making the membership complimentary.');
  if (b.until && b.until < await today(t)) throw bad('until_in_past', 'The last day cannot be in the past.');
  if (b.planId && !(await t.query('select 1 from membership_plans where id = $1 and tier_rank is not null', [b.planId])).rowCount) throw notFound('membership_type');
  const full = b.access === 'complete';
  const cat = b.category ?? 'other';
  // The member's own type and standing are kept from the first grant so they can be put back when the free period ends.
  if (!m.complimentary) await t.query('update memberships set comp_prior_plan_id = plan_id, comp_prior_status = status, comp_prior_paid_through = paid_through where id = $1', [m.id]);
  await t.query(`update memberships set status = 'active', complimentary = true, comp_full_access = $6, comp_until = $2, comp_reason = $3, comp_granted_by = $4, comp_granted_at = now(), comp_category = $7,
    plan_id = case when $6 then coalesce(comp_prior_plan_id, plan_id) else $5 end, paid_through = $2, current_period_end = case when $2::date is null then null else ($2::date + 1)::timestamptz end,
    started_at = coalesce(started_at, now()), cancel_at_period_end = false, canceled_at = null where id = $1`, [m.id, b.until ?? null, b.reason, userId, full ? null : b.planId, full, cat]);
  const action = m.complimentary ? 'changed' : 'granted';
  await t.query('insert into membership_comp_history(association_id, membership_id, business_id, action, until, reason, by_user, full_access, plan_id, category) values ($9,$1,$2,$3,$4,$5,$6,$7,$8,$10)',
    [m.id, businessId, action, b.until ?? null, b.reason, userId, full, full ? null : b.planId, m.association_id, cat]);
  await audit(t, { actor: userId, action: 'membership.complimentary_' + action, targetType: 'membership', targetId: m.id, businessId, detail: { until: b.until ?? null, reason: b.reason, category: cat, access: b.access, planId: full ? null : b.planId, fromStatus: m.status } });
  return { ok: true, status: 'active', complimentary: { until: b.until ?? null, access: b.access, category: cat } };
}

export const membershipProgramRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- public and member
  app.get('/membership/program', { schema: { tags: ['membership'] } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const now = await today(t);
      const dr = (await t.query(`select * from membership_drives where status = 'active' order by starts_on desc limit 1`)).rows[0];
      const ext = dr ? (await t.query('select count(*)::int as n from membership_drive_extensions where drive_id = $1', [dr.id])).rows[0].n : 0;
      const st = (await t.query('select tiers_enforced from membership_settings where association_id = app.cur_assoc()')).rows[0];
      return { drive: dr ? { ...driveOut(dr, now), extensions: ext } : null, types: (await types(t, true)).map(typeOut), tiersEnforced: !!st?.tiers_enforced,
        products: PRODUCTS.map(p => ({ key: p.key, label: p.label })) };
    });
  });

  app.get('/membership/access', { schema: { tags: ['membership'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'sales_rep', 'assistant']);
      await applyDuesGrace(t);
      const m = (await t.query(`select m.status, m.plan_id, m.drive_id, m.complimentary, m.comp_full_access, m.comp_until, p.name_en, p.tier_rank, p.price_cents, p.billing_interval,
          coalesce(array_agg(e.feature_key) filter (where e.feature_key is not null), '{}') as products
        from memberships m left join membership_plans p on p.id = m.plan_id left join plan_entitlements e on e.plan_id = m.plan_id
        where m.business_id = $1 group by m.id, p.id`, [req.query.businessId])).rows[0];
      const driveOn = (await t.query('select app.drive_on() as on')).rows[0].on as boolean;
      const enforced = !!(await t.query('select tiers_enforced from membership_settings where association_id = app.cur_assoc()')).rows[0]?.tiers_enforced;
      const compOver = !!m?.complimentary && !!m.comp_until && d(m.comp_until)! < await today(t);
      const good = !!m && ['active', 'past_due', 'grace'].includes(m.status) && !compOver;
      const has = new Set<string>(m?.products ?? []);
      const why = (k: string) => !good ? 'membership_not_active' : driveOn ? 'membership_drive' : m.complimentary && m.comp_full_access ? 'complimentary_complete_access' : !enforced ? 'tier_access_not_on' : has.has(k) ? 'membership_type' : 'not_in_type';
      return { status: m?.status ?? null, driveOn, tiersEnforced: enforced, inDrive: !!m?.drive_id, complimentary: m?.complimentary ? { until: d(m.comp_until), access: m.comp_full_access ? 'complete' : 'type' } : null,
        type: m?.plan_id && m.tier_rank ? { id: m.plan_id, name: m.name_en, tierRank: m.tier_rank, priceCents: m.price_cents, interval: m.billing_interval, amountOpen: m.price_cents == null } : null,
        products: PRODUCTS.map(p => { const w = why(p.key); return { key: p.key, label: p.label, allowed: good && w !== 'not_in_type', reason: w }; }) };
    });
  });

  // The owner picks the membership type the business holds. No payment is taken here; payments stay off until approved.
  app.post('/membership/choose-type', { schema: { tags: ['membership'], body: z.object({ businessId: uuid, planId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.body.businessId, ['owner']);
      const p = (await t.query('select id, tier_rank, active from membership_plans where id = $1', [req.body.planId])).rows[0];
      if (!p || !p.active || !p.tier_rank) throw notFound('membership_type');
      const m = (await t.query('select * from memberships where business_id = $1 for update', [req.body.businessId])).rows[0];
      if (!m) throw notFound('membership');
      if (m.stripe_subscription_id) throw conflict('subscription_in_place', 'This membership has a card subscription. The membership office changes types for card subscriptions.');
      if (['suspended', 'canceled', 'expired'].includes(m.status)) throw conflict('membership_not_open');
      await t.query('update memberships set plan_id = $2 where id = $1', [m.id, p.id]);
      await audit(t, { actor: a.userId, action: 'membership.choose_type', targetType: 'membership', targetId: m.id, businessId: req.body.businessId, detail: { planId: p.id, from: m.plan_id } });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- administration
  // RR-104: the member list shows 300 names at a time; q finds any member by business name, so a member past the first 300 can still be
  // let in for free or have drive dues recorded. total says how many members match.
  app.get('/admin/membership', { schema: { tags: ['admin'], querystring: z.object({ q: z.string().trim().max(120).optional() }) } }, async (req) => {
    const q = req.query.q ? `%${req.query.q.replace(/[\\%_]/g, m => '\\' + m)}%` : null;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const now = await today(t);
      const drives = (await t.query('select * from membership_drives order by created_at desc limit 20')).rows;
      const ext = (await t.query(`select x.*, u.display_name as by_name from membership_drive_extensions x join users u on u.id = x.created_by order by x.created_at desc limit 50`)).rows;
      const counts = (await t.query(`select plan_id, count(*)::int as n from memberships where status in ('active','past_due','grace') group by plan_id`)).rows;
      const inDrive = (await t.query(`select drive_id, count(*)::int as n from memberships where drive_id is not null and status in ('active','past_due','grace') group by drive_id`)).rows;
      await endExpiredComplimentary(t); await applyDuesGrace(t);
      const members = (await t.query(`select b.id, b.display_name, m.status, m.plan_id, m.drive_id, m.paid_through, to_char(m.paid_through + 1, 'YYYY-MM-DD') due_since,
        to_char((m.grace_until at time zone (select x.time_zone from associations x where x.id = m.association_id)) - interval '1 day', 'YYYY-MM-DD') last_grace, m.complimentary, m.comp_full_access, m.comp_until, m.comp_reason, m.comp_category, m.comp_granted_at, m.comp_prior_plan_id from memberships m join businesses b on b.id = m.business_id
        where m.status in ('approved_unpaid','active','past_due','grace') and ($1::text is null or b.display_name ilike $1) order by b.display_name limit 300`, [q])).rows;
      const total = (await t.query(`select count(*)::int n from memberships m join businesses b on b.id = m.business_id
        where m.status in ('approved_unpaid','active','past_due','grace') and ($1::text is null or b.display_name ilike $1)`, [q])).rows[0].n as number;
      const st = (await t.query('select * from membership_settings where association_id = app.cur_assoc()')).rows[0];
      const cnt = new Map(counts.map(c => [c.plan_id, c.n])); const dcnt = new Map(inDrive.map(c => [c.drive_id, c.n]));
      return { today: now, tiersEnforced: !!st?.tiers_enforced, graceDays: st?.grace_days ?? 0, search: req.query.q ?? null, membersTotal: total, products: PRODUCTS.map(p => ({ key: p.key, label: p.label })),
        types: (await types(t, false)).map(p => ({ ...typeOut(p), members: cnt.get(p.id) ?? 0 })),
        drives: drives.map(x => ({ ...driveOut(x, now), members: dcnt.get(x.id) ?? 0 })),
        extensions: ext.map(x => ({ id: x.id, driveId: x.drive_id, monthsAdded: x.months_added, oldEndsOn: d(x.old_ends_on), newEndsOn: d(x.new_ends_on), reason: x.reason, by: x.by_name, at: x.created_at })),
        members: members.map(x => ({ businessId: x.id, name: x.display_name, status: x.status, planId: x.plan_id, driveId: x.drive_id, paidThrough: d(x.paid_through),
          duesStatus: x.complimentary ? 'Complimentary' : x.status === 'grace' && x.last_grace ? `Grace period until ${x.last_grace}` : null, renewalReminders: !x.complimentary,
          grace: x.status === 'grace' && x.last_grace ? { pastDueSince: x.due_since, lastDay: x.last_grace } : null,
          complimentary: x.complimentary ? { until: d(x.comp_until), reason: x.comp_reason, category: x.comp_category, grantedAt: x.comp_granted_at, access: x.comp_full_access ? 'complete' : 'type', ownPlanId: x.comp_prior_plan_id } : null })) };
    });
  });

  // RR-126 (S25-0569): the same settings row also holds the dues grace period, 0 to 90 days after the paid-through date.
  app.post('/admin/membership/settings', { schema: { tags: ['admin'], body: z.object({ tiersEnforced: z.boolean().optional(), graceDays: z.number().int().min(0).max(90).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.tiersEnforced === undefined && b.graceDays === undefined) throw bad('nothing_to_change');
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      await t.query(`insert into membership_settings(tiers_enforced, grace_days, updated_by) values (coalesce($1, false), coalesce($2, 0), $3)
        on conflict (association_id) do update set tiers_enforced = coalesce($1, membership_settings.tiers_enforced), grace_days = coalesce($2, membership_settings.grace_days),
        updated_by = excluded.updated_by, updated_at = now()`, [b.tiersEnforced ?? null, b.graceDays ?? null, a.userId]);
      if (b.tiersEnforced !== undefined) await audit(t, { actor: a.userId, action: 'membership.tier_access', detail: { enforced: b.tiersEnforced } });
      if (b.graceDays !== undefined) { await audit(t, { actor: a.userId, action: 'membership.grace_days', detail: { graceDays: b.graceDays } }); await applyDuesGrace(t); }
      return { ok: true };
    });
  });

  // RR-224: up to eight levels, like a chamber's, each with a line saying who it is for (for example a business size).
  const typeBody = z.object({ tierRank: z.number().int().min(1).max(8), whoFor: z.string().trim().max(120).optional(), nameEn: z.string().trim().min(1).max(80), nameEs: z.string().trim().max(80).optional(),
    descriptionEn: z.string().max(2000).optional(), descriptionEs: z.string().max(2000).optional(),
    priceCents: money.optional(), interval: z.enum(['month', 'year']).nullable().optional(), products: z.array(z.enum(PRODUCT_KEYS as [string, ...string[]])).max(40).default([]) });

  app.post('/admin/membership/types', { schema: { tags: ['admin'], body: typeBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    // Steven, 19 December 2026 12:28 UTC: tiers are paid monthly. Monthly is assumed when no interval is chosen.
    if (b.priceCents != null && !b.interval) b.interval = 'month';
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const key = `tier${b.tierRank}_${randomBytes(4).toString('hex')}`;
      const r = await t.query(`insert into membership_plans(key, name_en, name_es, description_en, description_es, price_cents, billing_interval, tier_rank, who_for)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [key, b.nameEn, b.nameEs || b.nameEn, b.descriptionEn ?? null, b.descriptionEs ?? null, b.priceCents ?? null, b.interval ?? null, b.tierRank, b.whoFor || null]);
      await setProducts(t, r.rows[0].id, b.products);
      await audit(t, { actor: a.userId, action: 'membership.type_create', targetType: 'plan', targetId: r.rows[0].id, detail: { tierRank: b.tierRank, priceCents: b.priceCents ?? null, products: b.products } });
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  // Names, descriptions and products can change at any time. An open amount can be set once. A set amount cannot change
  // while the type is offered or held by members; publish a new type instead so members keep the terms they accepted.
  app.post('/admin/membership/types/:id', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: typeBody.partial().omit({ tierRank: true }).extend({ products: z.array(z.enum(PRODUCT_KEYS as [string, ...string[]])).max(40).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const p = (await t.query('select * from membership_plans where id = $1 and tier_rank is not null for update', [req.params.id])).rows[0];
      if (!p) throw notFound('membership_type');
      if (b.priceCents !== undefined || b.interval !== undefined) {
        const nextPrice = b.priceCents !== undefined ? b.priceCents : p.price_cents; let nextInt = b.interval !== undefined ? b.interval : p.billing_interval;
        if (nextPrice != null && !nextInt) nextInt = 'month';
        const changed = nextPrice !== p.price_cents || nextInt !== p.billing_interval;
        if (changed && p.price_cents != null) {
          const subs = (await t.query(`select count(*)::int as n from memberships where plan_id = $1 and status in ('active','past_due','grace')`, [p.id])).rows[0].n;
          if (p.active || subs > 0) throw conflict('price_locked', 'This amount is in use. Create a new membership type with the new amount.');
        }
        await t.query('update membership_plans set price_cents = $2, billing_interval = $3 where id = $1', [p.id, nextPrice, nextInt]);
      }
      await t.query(`update membership_plans set name_en = coalesce($2,name_en), name_es = coalesce($3,name_es), description_en = coalesce($4,description_en), description_es = coalesce($5,description_es),
        who_for = case when $6::text is null then who_for else nullif($6, '') end where id = $1`,
        [p.id, b.nameEn ?? null, b.nameEs || null, b.descriptionEn ?? null, b.descriptionEs ?? null, b.whoFor ?? null]);
      if (b.products) await setProducts(t, p.id, b.products);
      await audit(t, { actor: a.userId, action: 'membership.type_update', targetType: 'plan', targetId: p.id, detail: { fields: Object.keys(b) } });
      return { ok: true };
    });
  });

  app.post('/admin/membership/types/:id/offer', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ active: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const p = (await t.query('select * from membership_plans where id = $1 and tier_rank is not null for update', [req.params.id])).rows[0];
      if (!p) throw notFound('membership_type');
      if (req.body.active) {
        const clash = (await t.query('select id from membership_plans where tier_rank = $1 and active and id <> $2', [p.tier_rank, p.id])).rows[0];
        if (clash) throw conflict('tier_taken', `Membership type ${p.tier_rank} is already offered. Stop offering it first.`);
      }
      await t.query(`update membership_plans set active = $2, approved_by = case when $2 then $3::uuid else approved_by end, approved_at = case when $2 then now() else approved_at end where id = $1`, [p.id, req.body.active, a.userId]);
      await audit(t, { actor: a.userId, action: req.body.active ? 'membership.type_offer' : 'membership.type_withdraw', targetType: 'plan', targetId: p.id });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- membership drive
  const driveBody = z.object({ name: z.string().trim().min(2).max(80), startsOn: isoDate, months: z.number().int().min(1).max(60).default(8),
    priceCents: money.optional(), interval: z.enum(['one_time', 'month', 'year']).nullable().optional() });

  app.post('/admin/membership/drives', { schema: { tags: ['admin'], body: driveBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.priceCents != null && !b.interval) throw bad('interval_required', 'Choose one time, monthly or yearly when an amount is entered.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      if ((await t.query(`select 1 from membership_drives where status in ('draft','active')`)).rowCount) throw conflict('drive_open', 'A membership drive is already set up. Extend or end it first.');
      const ends = addMonthsClamped(b.startsOn, b.months);
      const r = await t.query(`insert into membership_drives(name, starts_on, months, ends_on, price_cents, billing_interval, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [b.name, b.startsOn, b.months, ends, b.priceCents ?? null, b.interval ?? null, a.userId]);
      await audit(t, { actor: a.userId, action: 'membership.drive_create', targetType: 'membership_drive', targetId: r.rows[0].id, detail: { startsOn: b.startsOn, months: b.months, endsOn: ends, priceCents: b.priceCents ?? null } });
      return { id: r.rows[0].id, endsOn: ends };
    });
    return reply.code(201).send(out);
  });

  // Before the drive starts every field can change. Once it runs, only the name and an open amount can be set; the length changes through extensions.
  app.post('/admin/membership/drives/:id', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: driveBody.extend({ months: z.number().int().min(1).max(60) }).partial() } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const x = (await t.query('select * from membership_drives where id = $1 for update', [req.params.id])).rows[0];
      if (!x) throw notFound('membership_drive');
      if (x.status === 'ended') throw conflict('drive_ended');
      const price = b.priceCents !== undefined ? b.priceCents : x.price_cents; const intv = b.interval !== undefined ? b.interval : x.billing_interval;
      if (price != null && !intv) throw bad('interval_required', 'Choose one time, monthly or yearly when an amount is entered.');
      if (x.status === 'active') {
        if (b.startsOn !== undefined || b.months !== undefined) throw conflict('drive_running', 'The drive is running. Use Extend to change its length.');
        if ((price !== x.price_cents || intv !== x.billing_interval) && x.price_cents != null) throw conflict('price_locked', 'The drive amount is set and in use.');
      }
      const starts = b.startsOn ?? d(x.starts_on)!; const months = b.months ?? x.months;
      const ends = x.status === 'draft' ? addMonthsClamped(starts, months) : d(x.ends_on)!;
      await t.query(`update membership_drives set name = $2, starts_on = $3, months = $4, ends_on = $5, price_cents = $6, billing_interval = $7 where id = $1`,
        [x.id, b.name ?? x.name, starts, months, ends, price, intv]);
      await audit(t, { actor: a.userId, action: 'membership.drive_update', targetType: 'membership_drive', targetId: x.id, detail: { fields: Object.keys(b) } });
      return { ok: true, endsOn: ends };
    });
  });

  app.post('/admin/membership/drives/:id/start', { schema: { tags: ['admin'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const r = await t.query(`update membership_drives set status = 'active', started_by = $2, started_at = now() where id = $1 and status = 'draft' returning id`, [req.params.id, a.userId]);
      if (!r.rowCount) throw conflict('not_draft');
      await audit(t, { actor: a.userId, action: 'membership.drive_start', targetType: 'membership_drive', targetId: req.params.id });
      return { ok: true };
    });
  });

  // Extend by a number of months, or to a chosen end date. Either way the record keeps the old and new end dates and the reason.
  app.post('/admin/membership/drives/:id/extend', { schema: { tags: ['admin'], params: z.object({ id: uuid }),
    body: z.object({ months: z.number().int().min(1).max(36).optional(), lastDay: isoDate.optional(), reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if ((b.months == null) === (b.lastDay == null)) throw bad('months_or_date', 'Give a number of months or a new last day, not both.');
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const x = (await t.query('select * from membership_drives where id = $1 for update', [req.params.id])).rows[0];
      if (!x) throw notFound('membership_drive');
      if (x.status === 'ended') throw conflict('drive_ended', 'This drive has ended. Start a new drive instead.');
      const old = d(x.ends_on)!;
      const next = b.months ? addMonthsClamped(old, b.months) : new Date(Date.parse(b.lastDay! + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
      if (next <= old) throw bad('not_later', 'The new last day must be after the current last day.');
      const added = b.months ?? Math.max(1, Math.round((Date.parse(next) - Date.parse(old)) / (30.44 * 864e5)));
      await t.query('update membership_drives set ends_on = $2, months = months + $3 where id = $1', [x.id, next, b.months ?? 0]);
      await t.query(`insert into membership_drive_extensions(drive_id, months_added, old_ends_on, new_ends_on, reason, created_by) values ($1,$2,$3,$4,$5,$6)`,
        [x.id, added, old, next, b.reason, a.userId]);
      await audit(t, { actor: a.userId, action: 'membership.drive_extend', targetType: 'membership_drive', targetId: x.id, detail: { oldEndsOn: old, newEndsOn: next, reason: b.reason } });
      return { ok: true, endsOn: next, lastDay: dayBefore(next) };
    });
  });

  app.post('/admin/membership/drives/:id/end', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const r = await t.query(`update membership_drives set status = 'ended', ended_by = $2, ended_at = now(), ended_reason = $3 where id = $1 and status <> 'ended' returning id`, [req.params.id, a.userId, req.body.reason]);
      if (!r.rowCount) throw conflict('drive_ended');
      await audit(t, { actor: a.userId, action: 'membership.drive_end', targetType: 'membership_drive', targetId: req.params.id, detail: { reason: req.body.reason } });
      return { ok: true };
    });
  });

  // Records drive dues received outside the card processor (check, cash, bank transfer) and activates the membership in the drive.
  app.post('/admin/membership/enroll/:businessId', { schema: { tags: ['admin'], params: z.object({ businessId: uuid }),
    body: z.object({ paidThrough: isoDate, reference: z.string().trim().min(3).max(200), planId: uuid.optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const dr = (await t.query(`select id from membership_drives where status = 'active'`)).rows[0];
      if (!dr || !(await t.query('select app.drive_on() as on')).rows[0].on) throw conflict('no_drive_running', 'No membership drive is running today.');
      if (b.planId && !(await t.query('select 1 from membership_plans where id = $1 and tier_rank is not null', [b.planId])).rowCount) throw notFound('membership_type');
      const m = (await t.query('select * from memberships where business_id = $1 for update', [req.params.businessId])).rows[0];
      if (!m) throw notFound('membership');
      if (m.status === 'suspended') throw conflict('membership_suspended', 'Reactivate the membership first.');
      if (b.paidThrough <= await today(t)) throw bad('paid_through_in_past');
      await t.query(`update memberships set drive_id = $2, plan_id = coalesce($3, plan_id), status = 'active', paid_through = $4, current_period_end = ($4::date + 1)::timestamptz,
        started_at = coalesce(started_at, now()), cancel_at_period_end = false, canceled_at = null, complimentary = false, comp_full_access = false, comp_until = null, comp_prior_plan_id = null, comp_prior_status = null, comp_prior_paid_through = null where id = $1`, [m.id, dr.id, b.planId ?? null, b.paidThrough]);
      await audit(t, { actor: a.userId, action: 'membership.drive_enroll', targetType: 'membership', targetId: m.id, businessId: req.params.businessId, detail: { driveId: dr.id, paidThrough: b.paidThrough, reference: b.reference } });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- complimentary membership (no dues)
  // An administrator lets a member in for free when needed. The reason is required, the last day is optional,
  // and every grant, change and end is kept in membership_comp_history and the audit log. Nothing is charged.
  // access: complete gives every product while free; type gives the products of the chosen membership type.
  // When the free period ends the member goes back to their own type and, if their paid dues still run, their paid standing.
  app.post('/admin/membership/complimentary/:businessId', { schema: { tags: ['admin'], params: z.object({ businessId: uuid }), body: compBody } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      return grantComplimentary(t, a.userId, req.params.businessId, b);
    });
  });

  app.post('/admin/membership/complimentary/:businessId/end', { schema: { tags: ['admin'], params: z.object({ businessId: uuid }), body: z.object({ reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const m = (await t.query('select * from memberships where business_id = $1 for update', [req.params.businessId])).rows[0];
      if (!m?.complimentary) throw notFound('complimentary_membership');
      await endComp(t, m, a.userId, req.body.reason);
      return { ok: true, status: (await t.query('select status from memberships where id = $1', [m.id])).rows[0].status };
    });
  });
  app.get('/admin/membership/complimentary/:businessId/history', { schema: { tags: ['admin'], params: z.object({ businessId: uuid }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const r = await t.query(`select h.*, u.display_name by_name from membership_comp_history h left join users u on u.id = h.by_user where h.business_id = $1 order by h.created_at desc`, [req.params.businessId]);
      return { history: r.rows.map(x => ({ action: x.action, until: d(x.until), reason: x.reason, category: x.category, access: x.full_access == null ? null : x.full_access ? 'complete' : 'type', planId: x.plan_id, by: x.by_name ?? 'Automatic end date', at: x.created_at })) };
    });
  });
};

/** Ends a complimentary membership. The member goes back to their own type. If dues they paid before still run, their paid standing returns; otherwise they pay dues to continue. */
async function endComp(t: Tx, m: any, by: string | null, reason: string) {
  await t.query(`update memberships m set complimentary = false, comp_full_access = false, comp_until = null, plan_id = coalesce(m.comp_prior_plan_id, m.plan_id),
      status = case when m.comp_prior_status in ('active','past_due','grace') and m.comp_prior_paid_through >= (now() at time zone a.time_zone)::date then m.comp_prior_status else 'approved_unpaid' end,
      paid_through = case when m.comp_prior_paid_through >= (now() at time zone a.time_zone)::date then m.comp_prior_paid_through end,
      current_period_end = case when m.comp_prior_paid_through >= (now() at time zone a.time_zone)::date then (m.comp_prior_paid_through + 1)::timestamptz end,
      comp_prior_plan_id = null, comp_prior_status = null, comp_prior_paid_through = null
    from associations a where a.id = m.association_id and m.id = $1`, [m.id]);
  await t.query('insert into membership_comp_history(association_id, membership_id, business_id, action, until, reason, by_user) values ($1,$2,$3,$4,$5,$6,$7)', [m.association_id, m.id, m.business_id, 'ended', m.comp_until, reason, by]);
  await audit(t, { actor: by, kind: by ? 'user' : 'system', action: 'membership.complimentary_ended', targetType: 'membership', targetId: m.id, businessId: m.business_id, associationId: m.association_id, detail: { reason } });
}
/** Ends complimentary memberships whose last day has passed (association time zone). Runs hourly in the worker and before membership reads. */
// RR-126 (S25-0569): moves memberships past their paid-through date into the grace period, and out of it to expired (lapsed).
export async function applyDuesGrace(t: Tx) {
  return (await t.query('select app.apply_dues_grace() n')).rows[0].n as number;
}

export async function endExpiredComplimentary(t: Tx) {
  const due = (await t.query(`select m.* from memberships m join associations a on a.id = m.association_id
    where m.complimentary and m.comp_until is not null and m.comp_until < (now() at time zone a.time_zone)::date for update of m skip locked`)).rows;
  for (const m of due) await endComp(t, m, null, 'The complimentary period reached its last day.');
  return due.length;
}
