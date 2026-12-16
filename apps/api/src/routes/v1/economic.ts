import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember, requireBizRole, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';

// Economic Impact Engine. Every figure is computed here from stored records; nothing is estimated into revenue.
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const SOURCES = ['referral', 'exchange', 'barter', 'event', 'o2o', 'match', 'directory', 'feed', 'community', 'room', 'sponsor', 'campaign', 'opps', 'gbuy', 'chapter', 'none'] as const;
export const CLASSES = ['services', 'goods', 'subcontract', 'jv', 'govk', 'sponsor', 'reffee', 'other', 'barter', 'grant', 'loan', 'invest', 'donation'] as const;
export const COMMERCIAL = ['services', 'goods', 'subcontract', 'jv', 'govk', 'sponsor', 'reffee', 'other'];
const LIFE = ['estimate', 'proposal', 'contract', 'invoiced', 'partial', 'collected', 'completed', 'cancelled', 'refunded'] as const;
const PRE_REVENUE = ['estimate', 'proposal', 'contract', 'invoiced'];
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant', 'finance'];
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** Stable JSON: sorted keys, undefined dropped, so a hash computed at write time matches one computed from the stored jsonb. */
const canon = (v: unknown): string => v === null || typeof v !== 'object' ? JSON.stringify(v ?? null)
  : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : '{' + Object.keys(v as object).filter(k => (v as any)[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon((v as any)[k])).join(',') + '}';

async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }

/** Appends a tamper-evident event: each hash covers the previous hash and this event. */
async function logEvent(t: Tx, txId: string, actor: string | null, what: string, reason: string | null, detail: Record<string, unknown> = {}) {
  const prev = (await t.query('select hash from econ_events where tx_id = $1 order by id desc limit 1', [txId])).rows[0]?.hash ?? null;
  const at = new Date().toISOString();
  const hash = sha([prev ?? '', txId, what, reason ?? '', canon(detail), at].join('|'));
  await t.query('insert into econ_events(tx_id, actor_user_id, what, reason, detail, prev_hash, hash, at) values ($1,$2,$3,$4,$5,$6,$7,$8)', [txId, actor, what, reason, canon(detail), prev, hash, at]);
}

/** Collected revenue: payments less refunds, never below zero. */
const NET_SQL = `greatest(0, coalesce((select sum(case when p.kind = 'payment' then p.amount_cents else -p.amount_cents end) from econ_payments p where p.tx_id = t.id), 0))`;
// A record counts when it is not disputed or declined and not cancelled. It is confirmed when both businesses agree or a payment was verified.
const COUNTS = `t.verification not in ('disputed','declined') and t.lifecycle <> 'cancelled'`;
const CONFIRMED = `coalesce(t.verification in ('mutual','corrected') or t.admin_status = 'payver', false)`;
// For a corrected confirmation the lower of the two amounts is used, unless the payment itself was verified.
const CONF_AMT = `case when not ${CONFIRMED} then 0 when t.verification = 'corrected' and t.counterparty_amount_cents is not null and t.admin_status is distinct from 'payver'
  then least(${NET_SQL}, t.counterparty_amount_cents) else ${NET_SQL} end`;

// Business-to-business revenue between member businesses: both sides are members, the deal reached a signed contract or later,
// it is commercial, and it is not cancelled, refunded, disputed or declined. The value counts whether or not it has been paid.
const B2B = `t.counterparty_business_id is not null and t.lifecycle in ('contract','invoiced','partial','collected','completed') and ${COUNTS} and t.class = any($4)`;
const B2B_VAL = `greatest(t.contract_cents, t.invoiced_cents, ${NET_SQL})`;
const B2B_CONF = `case when not ${CONFIRMED} then 0 when t.verification = 'corrected' and t.counterparty_amount_cents is not null and t.admin_status is distinct from 'payver'
  then least(${B2B_VAL}, t.counterparty_amount_cents) else ${B2B_VAL} end`;

export const economicRoutes: FastifyPluginAsyncZod = async (app) => {
  const txView = (r: any) => ({ id: r.id, number: r.tx_no, businessId: r.business_id, counterparty: r.counterparty_business_id ? { businessId: r.counterparty_business_id, name: r.cp_name } : { name: r.counterparty_name },
    referringBusinessId: r.referring_business_id, referralId: r.referral_id, source: r.source, class: r.class, commercial: COMMERCIAL.includes(r.class), lifecycle: r.lifecycle,
    description: r.description, occurredOn: r.occurred_on, currency: r.currency, contractCents: Number(r.contract_cents), invoicedCents: Number(r.invoiced_cents),
    collectedCents: r.net == null ? null : Number(r.net), verification: r.verification, counterpartyAmountCents: r.counterparty_amount_cents == null ? null : Number(r.counterparty_amount_cents),
    adminStatus: r.admin_status, disclosure: r.disclosure, createdAt: r.created_at });
  const SEL = `select t.*, cb.display_name cp_name, ${NET_SQL} net from econ_transactions t left join businesses cb on cb.id = t.counterparty_business_id`;

  app.post('/transactions', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } }, schema: { tags: ['economic'], body: z.object({
    businessId: uuid, counterpartyBusinessId: uuid.optional(), counterpartyName: z.string().trim().max(200).optional(), referringBusinessId: uuid.optional(), referralId: uuid.optional(),
    crmOpportunityId: uuid.optional(), source: z.enum(SOURCES), class: z.enum(CLASSES), lifecycle: z.enum(LIFE).default('estimate'), description: z.string().trim().min(5).max(2000),
    industryId: z.number().int().optional(), occurredOn: day, currency: z.enum(['USD', 'CAD', 'MXN', 'EUR', 'GBP']).default('USD'),
    contractCents: z.number().int().min(0).default(0), invoicedCents: z.number().int().min(0).default(0), disclosure: z.enum(['agg', 'recog', 'excl']).default('agg') }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.counterpartyBusinessId && !b.counterpartyName) throw bad('counterparty_required', 'Name the business on the other side.');
    if (b.counterpartyBusinessId === b.businessId) throw bad('same_business');
    if (new Date(b.occurredOn).getTime() > Date.now() + 864e5) throw bad('future_date', 'The date cannot be in the future.');
    if (['partial', 'collected', 'completed', 'refunded'].includes(b.lifecycle)) throw bad('record_payment', 'Start the report at its current paperwork stage and record payments separately.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ['owner', 'manager', 'finance', 'sales_rep']);
      const parties = [b.businessId, b.counterpartyBusinessId ?? (b.counterpartyName ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')].sort();
      const fp = sha([...parties, b.occurredOn, b.contractCents, b.class].join('|'));
      const clash = (await t.query('select app.econ_fingerprint_taken($1) as tx_no', [fp])).rows[0];
      if (clash?.tx_no) throw bad('duplicate_transaction', `This matches ${clash.tx_no}. Ask the other business to confirm that record instead of reporting it again.`);
      const r = (await t.query(`insert into econ_transactions(business_id, user_id, counterparty_business_id, counterparty_name, referring_business_id, referral_id, crm_opportunity_id, source, class, lifecycle,
        description, industry_id, occurred_on, currency, contract_cents, invoiced_cents, disclosure, fingerprint) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning id, tx_no`,
        [b.businessId, a.userId, b.counterpartyBusinessId ?? null, b.counterpartyName ?? null, b.referringBusinessId ?? null, b.referralId ?? null, b.crmOpportunityId ?? null, b.source, b.class, b.lifecycle,
          b.description, b.industryId ?? null, b.occurredOn, b.currency, b.contractCents, b.invoicedCents, b.disclosure, fp])).rows[0];
      await logEvent(t, r.id, a.userId, 'reported', null, { lifecycle: b.lifecycle, contractCents: b.contractCents, source: b.source, class: b.class });
      return { id: r.id, number: r.tx_no, verification: 'self' };
    });
    return reply.code(201).send(out);
  });

  app.get('/transactions', { schema: { tags: ['economic'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const rows = (await t.query(`${SEL} where t.business_id = $1 order by t.occurred_on desc, t.created_at desc limit 500`, [req.query.businessId])).rows;
      return { transactions: rows.map(txView) };
    });
  });
  app.get('/transactions/:id', { schema: { tags: ['economic'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`${SEL} where t.id = $1`, [req.params.id])).rows[0];
      if (!r) throw notFound('transaction');
      const party = (await t.query('select app.econ_party($1) p', [r.id])).rows[0].p;
      if (party !== 'reporter' && !(await t.query(`select app.has_perm('finance.read') x`)).rows[0].x) throw forbidden();
      const pay = (await t.query('select * from econ_payments where tx_id = $1 order by paid_on, created_at', [r.id])).rows;
      const ev = (await t.query('select e.*, p.display_name from econ_events e left join public_people p on p.id = e.actor_user_id where tx_id = $1 order by id', [r.id])).rows;
      const cf = (await t.query('select c.*, b.display_name from econ_confirmations c join businesses b on b.id = c.counterparty_business_id where tx_id = $1 order by created_at', [r.id])).rows;
      return { transaction: txView(r), payments: pay.map(p => ({ id: p.id, kind: p.kind, amountCents: Number(p.amount_cents), paidOn: p.paid_on, reference: p.reference })),
        history: ev.map(e => ({ what: e.what, reason: e.reason, detail: e.detail, by: e.display_name, at: e.at, hash: e.hash })),
        confirmations: cf.map(c => ({ id: c.id, business: c.display_name, status: c.status, amountCents: c.amount_cents == null ? null : Number(c.amount_cents), note: c.note, respondedAt: c.responded_at })) };
    });
  });
  app.get('/transactions/:id/verify', { schema: { tags: ['economic'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const ev = (await t.query('select * from econ_events where tx_id = $1 order by id', [req.params.id])).rows;
      if (!ev.length) throw notFound('transaction');
      let prev: string | null = null;
      for (const e of ev) {
        const h = sha([prev ?? '', e.tx_id, e.what, e.reason ?? '', canon(e.detail), new Date(e.at).toISOString()].join('|'));
        if (e.prev_hash !== prev || e.hash !== h) return { intact: false, brokenAt: e.id };
        prev = e.hash;
      }
      return { intact: true, events: ev.length };
    });
  });

  app.post('/transactions/:id/payments', { schema: { tags: ['economic'], params: z.object({ id: uuid }), body: z.object({ kind: z.enum(['payment', 'refund']), amountCents: z.number().int().min(1),
    paidOn: day, reference: z.string().max(120).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`${SEL} where t.id = $1`, [req.params.id])).rows[0];
      if (!r) throw notFound('transaction');
      if ((await t.query('select app.econ_party($1) p', [r.id])).rows[0].p !== 'reporter') throw forbidden();
      if (r.lifecycle === 'cancelled') throw bad('cancelled');
      if (b.kind === 'refund' && b.amountCents > Number(r.net)) throw bad('refund_exceeds', 'A refund cannot be larger than what was collected.');
      if (new Date(b.paidOn).getTime() > Date.now() + 864e5) throw bad('future_date');
      await t.query('insert into econ_payments(tx_id, kind, amount_cents, paid_on, reference, recorded_by) values ($1,$2,$3,$4,$5,$6)', [r.id, b.kind, b.amountCents, b.paidOn, b.reference ?? null, a.userId]);
      const net = Number(r.net) + (b.kind === 'payment' ? b.amountCents : -b.amountCents);
      const target = Number(r.contract_cents) || Number(r.invoiced_cents);
      const life = net === 0 ? (b.kind === 'refund' ? 'refunded' : r.lifecycle) : r.lifecycle === 'completed' ? 'completed' : target && net >= target ? 'collected' : 'partial';
      if (life !== r.lifecycle) await t.query('update econ_transactions set lifecycle = $2 where id = $1', [r.id, life]);
      await logEvent(t, r.id, a.userId, b.kind === 'payment' ? 'payment_recorded' : 'refund_recorded', null, { amountCents: b.amountCents, paidOn: b.paidOn, lifecycle: life });
      return { collectedCents: net, lifecycle: life };
    });
    return reply.code(201).send(out);
  });

  // Paperwork stages move forward; going back, cancelling or changing an amount needs a reason and is kept in the history.
  app.post('/transactions/:id/update', { schema: { tags: ['economic'], params: z.object({ id: uuid }), body: z.object({ lifecycle: z.enum(['estimate', 'proposal', 'contract', 'invoiced', 'completed', 'cancelled']).optional(),
    contractCents: z.number().int().min(0).optional(), invoicedCents: z.number().int().min(0).optional(), disclosure: z.enum(['agg', 'recog', 'excl']).optional(), reason: z.string().trim().max(500).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`${SEL} where t.id = $1 for update of t`, [req.params.id])).rows[0];
      if (!r) throw notFound('transaction');
      if ((await t.query('select app.econ_party($1) p', [r.id])).rows[0].p !== 'reporter') throw forbidden();
      const back = b.lifecycle && LIFE.indexOf(b.lifecycle) < LIFE.indexOf(r.lifecycle) && b.lifecycle !== 'cancelled';
      const correction = back || b.lifecycle === 'cancelled' || b.contractCents != null || b.invoicedCents != null;
      if (correction && !b.reason) throw bad('reason_required', 'Give a reason for this correction.');
      if (b.lifecycle === 'completed' && Number(r.net) === 0 && COMMERCIAL.includes(r.class)) throw bad('no_payment', 'Record the payment before marking the work completed.');
      if (b.lifecycle && PRE_REVENUE.includes(b.lifecycle) && Number(r.net) > 0) throw bad('has_payments', 'Payments are recorded on this report, so it cannot go back to a paperwork stage.');
      // A changed amount after the other business confirmed sends the record back for confirmation.
      const reconfirm = (b.contractCents != null || b.invoicedCents != null) && ['mutual', 'corrected'].includes(r.verification);
      await t.query(`update econ_transactions set lifecycle = coalesce($2, lifecycle), contract_cents = coalesce($3, contract_cents), invoiced_cents = coalesce($4, invoiced_cents),
        disclosure = coalesce($5, disclosure), verification = case when $6 then 'self' else verification end where id = $1`,
        [r.id, b.lifecycle ?? null, b.contractCents ?? null, b.invoicedCents ?? null, b.disclosure ?? null, reconfirm]);
      await logEvent(t, r.id, a.userId, correction ? 'corrected' : 'updated', b.reason ?? null, { lifecycle: b.lifecycle, contractCents: b.contractCents, invoicedCents: b.invoicedCents, disclosure: b.disclosure, reconfirm });
      return { ok: true, reconfirmationNeeded: reconfirm };
    });
  });

  // ---------------------------------------------------------------- two-party confirmation
  app.post('/transactions/:id/request-confirmation', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, schema: { tags: ['economic'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from econ_transactions where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('transaction');
      if ((await t.query('select app.econ_party($1) p', [r.id])).rows[0].p !== 'reporter') throw forbidden();
      if (!r.counterparty_business_id) throw bad('outside_business', 'Only a member business can confirm inside THE NET.');
      if (['mutual', 'corrected'].includes(r.verification)) throw bad('already_confirmed', 'The other business already confirmed this report.');
      const open = (await t.query(`select id, reminders, last_reminded_at from econ_confirmations where tx_id = $1 and status in ('pending','info')`, [r.id])).rows[0];
      if (open) {
        // Reminders are limited to one a week and three in all.
        if (open.reminders >= 3) throw bad('reminder_limit', 'Three reminders were already sent.');
        if (open.last_reminded_at && Date.now() - new Date(open.last_reminded_at).getTime() < 7 * 864e5) throw bad('reminder_too_soon', 'One reminder a week.');
        await t.query('update econ_confirmations set reminders = reminders + 1, last_reminded_at = now() where id = $1', [open.id]);
      } else {
        await t.query('insert into econ_confirmations(tx_id, requested_by, counterparty_business_id) values ($1,$2,$3)', [r.id, a.userId, r.counterparty_business_id]);
        await t.query(`update econ_transactions set verification = 'pending' where id = $1`, [r.id]);
        await logEvent(t, r.id, a.userId, 'confirmation_requested', null, {});
      }
      const me = (await t.query('select display_name from businesses where id = $1', [r.business_id])).rows[0];
      for (const u of await leadsOf(t, r.counterparty_business_id)) await notify(t, { userId: u, event: 'econ.confirmation', title: `${me.display_name} asked you to confirm business you did together`, link: '/portal/impact?tab=confirm', dedupeKey: `ecf:${r.id}:${open?.reminders ?? 0}:${u}` });
      return { ok: true, reminder: !!open };
    });
  });
  // Minimal disclosure: the counterparty sees who reported, the date, the description, the class and the amounts, nothing else.
  app.get('/confirmations', { schema: { tags: ['economic'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ['owner', 'manager', 'finance']);
      const rows = (await t.query(`select c.id, c.status, c.created_at, t.tx_no, t.description, t.class, t.occurred_on, t.currency, t.contract_cents, ${NET_SQL} net, b.display_name reporter
        from econ_confirmations c join econ_transactions t on t.id = c.tx_id join businesses b on b.id = t.business_id where c.counterparty_business_id = $1 order by c.created_at desc limit 200`, [req.query.businessId])).rows;
      return { requests: rows.map(r => ({ id: r.id, status: r.status, number: r.tx_no, reporter: r.reporter, description: r.description, class: r.class, occurredOn: r.occurred_on, currency: r.currency,
        contractCents: Number(r.contract_cents), collectedCents: Number(r.net), createdAt: r.created_at })) };
    });
  });
  app.post('/confirmations/:id/respond', { schema: { tags: ['economic'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['confirm', 'correct', 'dispute', 'decline', 'info']),
    amountCents: z.number().int().min(0).optional(), note: z.string().max(1000).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.action === 'correct' && b.amountCents == null) throw bad('amount_required', 'Enter the amount you agree with.');
    if (['dispute', 'decline', 'info'].includes(b.action) && !b.note) throw bad('note_required', 'Add a short note for the other business.');
    return app.db.tx(req.ctx(), async t => {
      const c = (await t.query('select * from econ_confirmations where id = $1 for update', [req.params.id])).rows[0];
      if (!c) throw notFound('confirmation');
      await requireBizRole(t, c.counterparty_business_id, ['owner', 'manager', 'finance']);
      const tx = (await t.query('select * from econ_transactions where id = $1', [c.tx_id])).rows[0];
      // No one confirms their own report, even through a second business they belong to.
      if ((await t.query('select app.in_biz($1) x', [tx.business_id])).rows[0].x || tx.user_id === a.userId) throw forbidden('self_confirmation', 'A report cannot be confirmed by the business that made it.');
      if (!['pending', 'info'].includes(c.status)) throw bad('already_answered');
      await t.query('update econ_confirmations set status = $2, amount_cents = $3, note = $4, responded_by = $5, responded_at = now() where id = $1', [c.id, b.action, b.amountCents ?? null, b.note ?? null, a.userId]);
      const ver = { confirm: 'mutual', correct: 'corrected', dispute: 'disputed', decline: 'declined', info: 'info' }[b.action];
      await t.query('update econ_transactions set verification = $2, counterparty_amount_cents = $3 where id = $1', [tx.id, ver, b.action === 'correct' ? b.amountCents : null]);
      await logEvent(t, tx.id, a.userId, 'counterparty_' + b.action, b.note ?? null, { amountCents: b.amountCents ?? null });
      for (const u of await leadsOf(t, tx.business_id)) await notify(t, { userId: u, event: 'econ.confirmation', title: `${tx.tx_no}: the other business answered ${b.action === 'confirm' ? 'confirmed' : b.action}`, body: b.note, link: `/portal/impact/${tx.id}`, dedupeKey: `ecr:${c.id}:${b.action}:${u}` });
      return { ok: true, verification: ver };
    });
  });

  // ---------------------------------------------------------------- My Numbers
  app.post('/visibility-log', { schema: { tags: ['economic'], body: z.object({ businessId: uuid, kind: z.enum(['inquiry', 'customer']), who: z.string().trim().min(2).max(160), source: z.string().trim().min(2).max(120) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, b.businessId, ANY_ROLE);
      return (await t.query('insert into visibility_log(business_id, user_id, kind, who, source) values ($1,$2,$3,$4,$5) returning id', [b.businessId, a.userId, b.kind, b.who, b.source])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/visibility-log', { schema: { tags: ['economic'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const r = (await t.query('select id, kind, who, source, logged_on from visibility_log where business_id = $1 order by logged_on desc, created_at desc limit 100', [req.query.businessId])).rows;
      return { entries: r.map(x => ({ id: x.id, kind: x.kind, who: x.who, source: x.source, loggedOn: x.logged_on instanceof Date ? x.logged_on.toISOString().slice(0, 10) : String(x.logged_on) })) };
    });
  });
  app.get('/my-numbers', { schema: { tags: ['economic'], querystring: z.object({ businessId: uuid, from: day.optional(), to: day.optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, q.businessId, ANY_ROLE);
      const v = [q.businessId, q.from ?? '1900-01-01', q.to ?? '2999-12-31'];
      const base = `from econ_transactions t where t.business_id = $1 and t.occurred_on between $2 and $3`;
      const tot = (await t.query(`select t.currency,
          coalesce(sum(t.contract_cents) filter (where t.lifecycle in ('estimate','proposal') and ${COUNTS}), 0)::text pipeline,
          coalesce(sum(t.contract_cents) filter (where t.lifecycle in ('contract','invoiced','partial','collected','completed') and ${COUNTS}), 0)::text contracted,
          coalesce(sum(${NET_SQL}) filter (where ${COUNTS} and t.class = any($4)), 0)::text collected,
          coalesce(sum(${CONF_AMT}) filter (where ${COUNTS} and t.class = any($4)), 0)::text confirmed,
          coalesce(sum(${NET_SQL}) filter (where ${COUNTS} and t.class = any($4) and t.source <> 'none'), 0)::text network_collected,
          coalesce(sum(${NET_SQL}) filter (where ${COUNTS} and not (t.class = any($4))), 0)::text non_commercial,
          count(*) filter (where ${COUNTS})::int reports, count(*) filter (where ${CONFIRMED} and ${COUNTS})::int confirmed_reports,
          count(*) filter (where t.verification = 'disputed')::int disputed
        ${base} group by t.currency`, [...v, COMMERCIAL])).rows;
      const b2bSql = (side: string) => `select t.currency, coalesce(sum(${B2B_VAL}),0)::text val, coalesce(sum(${B2B_CONF}),0)::text conf, count(*)::int deals,
          count(distinct ${side === 'in' ? 't.counterparty_business_id' : 't.business_id'})::int members
        from econ_transactions t where ${side === 'in' ? 't.business_id' : 't.counterparty_business_id'} = $1 and t.occurred_on between $2 and $3 and ${B2B} group by t.currency`;
      const b2bView = (rows: any[]) => rows.map(x => ({ currency: x.currency, revenueCents: Number(x.val), confirmedCents: Number(x.conf), deals: x.deals, memberBusinesses: x.members }));
      const b2bIn = (await t.query(b2bSql('in'), [...v, COMMERCIAL])).rows;
      const b2bOut = (await t.query('select currency, revenue_cents val, confirmed_cents conf, deals, member_businesses members from app.b2b_given($1, $2, $3, $4)', [...v, COMMERCIAL])).rows;
      const bySource = (await t.query(`select t.source, t.currency, coalesce(sum(${NET_SQL}),0)::text collected, count(*)::int n ${base} and ${COUNTS} and t.class = any($4) group by 1,2 order by 3 desc`, [...v, COMMERCIAL])).rows;
      const byClass = (await t.query(`select t.class, t.currency, coalesce(sum(${NET_SQL}),0)::text collected, count(*)::int n ${base} and ${COUNTS} group by 1,2 order by 3 desc`, v)).rows;
      const refs = (await t.query(`select count(*) filter (where referring_business_id = $1)::int given, count(*) filter (where receiving_business_id = $1)::int received,
        count(*) filter (where referring_business_id = $1 and stage in ('contract_executed','payment_received','completed'))::int given_closed from referrals where (referring_business_id = $1 or receiving_business_id = $1) and created_at::date between $2 and $3`, v)).rows[0];
      const credit = (await t.query(`select t.currency, coalesce(sum(${CONF_AMT}),0)::text amt, count(*)::int n from econ_transactions t where t.referring_business_id = $1 and t.occurred_on between $2 and $3 and ${COUNTS} group by t.currency`, v)).rows;
      // F-10 visibility tiles, from shares, feed posts, follows and the member's own log. Reach is what members entered from the platforms.
      const vis = (await t.query(`select
          (select count(*) from shares s where s.featured_business_id = $1 and s.created_at::date between $2 and $3)
          + (select count(distinct p.id) from posts p where p.status = 'published' and p.published_at::date between $2 and $3 and coalesce(p.business_id, '00000000-0000-0000-0000-000000000000') <> $1
               and (exists (select 1 from post_mentions m where m.post_id = p.id and m.business_id = $1)
                    or exists (select 1 from posts o where o.id = coalesce(p.repost_of, p.quote_of) and o.business_id = $1)))::int posts_featuring,
          (select coalesce(sum(reach), 0) from shares s where s.featured_business_id = $1 and s.created_at::date between $2 and $3)::bigint reached,
          (select count(*) from shares s where s.featured_business_id = $1 and s.reach is not null and s.created_at::date between $2 and $3)::int reach_entries,
          (select count(*) from follows f where f.target_type = 'business' and f.target_id = $1 and f.created_at::date between $2 and $3)::int new_followers,
          (select count(*) from visibility_log l where l.business_id = $1 and l.kind = 'inquiry' and l.logged_on between $2 and $3)
          + (select count(*) from listing_inquiries i where i.business_id = $1 and i.created_at::date between $2 and $3)::int inquiries,
          (select count(*) from visibility_log l where l.business_id = $1 and l.kind = 'customer' and l.logged_on between $2 and $3)::int customers`, v)).rows[0];
      const weeks = (await t.query(`select to_char(date_trunc('week', s.created_at at time zone 'America/Chicago'), 'YYYY-MM-DD') wk, coalesce(sum(s.reach), 0)::bigint reach, count(*)::int shares
        from shares s where s.featured_business_id = $1 and s.created_at::date between $2 and $3 and s.created_at > now() - interval '12 weeks' group by 1 order by 1`, v)).rows;
      return {
        period: { from: q.from ?? null, to: q.to ?? null },
        businessToBusiness: { generated: b2bView(b2bIn), given: b2bView(b2bOut),
          rule: 'Counts a deal only when both businesses are THE NET members, it is commercial, it reached a signed contract or later, and it is not cancelled, refunded, disputed or declined. The value is the largest of the contract value, the invoiced amount and the amount collected, so it counts whether or not it has been paid. Business you generated is what you reported selling to other members; business you gave is what other members reported selling to you.' },
        visibility: { postsFeaturingYou: Number(vis.posts_featuring), peopleReached: Number(vis.reached), reachEntries: vis.reach_entries, newFollowers: vis.new_followers,
          inquiriesLogged: Number(vis.inquiries), customersLogged: vis.customers, reachByWeek: weeks.map(w => ({ weekOf: w.wk, reach: Number(w.reach), shares: w.shares })) },
        totals: tot.map(x => ({ currency: x.currency, pipelineEstimateCents: Number(x.pipeline), contractedCents: Number(x.contracted), collectedCents: Number(x.collected), confirmedCollectedCents: Number(x.confirmed),
          networkCollectedCents: Number(x.network_collected), nonCommercialCents: Number(x.non_commercial), reports: x.reports, confirmedReports: x.confirmed_reports, disputed: x.disputed })),
        bySource: bySource.map(x => ({ source: x.source, currency: x.currency, collectedCents: Number(x.collected), reports: x.n })),
        byClass: byClass.map(x => ({ class: x.class, commercial: COMMERCIAL.includes(x.class), currency: x.currency, collectedCents: Number(x.collected), reports: x.n })),
        referrals: refs, referrerCredit: credit.map(x => ({ currency: x.currency, confirmedCents: Number(x.amt), reports: x.n })),
        definitions: {
          businessToBusiness: 'Revenue generated between THE NET member businesses, counted once, by the business that made the sale, paid or not.',
          pipelineEstimateCents: 'Value of reports still at estimate or proposal. An estimate, never revenue.',
          contractedCents: 'Value of signed contracts and later stages. Not revenue until paid.',
          collectedCents: 'Payments less refunds on commercial reports that are not disputed, declined or cancelled. Self-reported unless confirmed.',
          confirmedCollectedCents: 'Collected amounts on reports the other business confirmed, or whose payment was verified. A corrected confirmation counts the lower amount.',
          networkCollectedCents: 'Collected amounts whose source was a THE NET connection.',
          nonCommercialCents: 'Grants, loans, investment, donations and barter, kept apart from commercial revenue.',
        },
      };
    });
  });

  // ---------------------------------------------------------------- Economic Intelligence Center (finance reviewers)
  app.get('/center', { schema: { tags: ['economic'], querystring: z.object({ from: day.optional(), to: day.optional(), industryId: z.coerce.number().int().optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const v: unknown[] = [q.from ?? '1900-01-01', q.to ?? '2999-12-31', COMMERCIAL, q.industryId ?? null];
      const w = `t.occurred_on between $1 and $2 and t.disclosure <> 'excl' and ($4::int is null or t.industry_id = $4 or b.primary_industry_id = $4)`;
      // Each report is one row, so a deal counts once however many members touched it; duplicates are blocked by the fingerprint.
      const tot = (await t.query(`select t.currency, count(*)::int reports, count(distinct t.business_id)::int businesses,
          coalesce(sum(${NET_SQL}) filter (where ${COUNTS} and t.class = any($3)),0)::text collected,
          coalesce(sum(${CONF_AMT}) filter (where ${COUNTS} and t.class = any($3)),0)::text confirmed,
          coalesce(sum(t.contract_cents) filter (where t.lifecycle in ('estimate','proposal') and ${COUNTS}),0)::text pipeline,
          count(*) filter (where t.verification = 'disputed')::int disputed, count(*) filter (where t.counterparty_business_id is not null)::int member_to_member,
          coalesce(sum(${B2B_VAL}) filter (where ${B2B.replace('$4', '$3')}),0)::text b2b, coalesce(sum(${B2B_CONF}) filter (where ${B2B.replace('$4', '$3')}),0)::text b2b_conf,
          count(*) filter (where ${B2B.replace('$4', '$3')})::int b2b_deals
        from econ_transactions t join businesses b on b.id = t.business_id where ${w} group by t.currency`, v)).rows;
      const bySource = (await t.query(`select t.source, coalesce(sum(${CONF_AMT}),0)::text confirmed, count(*)::int n from econ_transactions t join businesses b on b.id = t.business_id where ${w} and ${COUNTS} and t.class = any($3) group by 1 order by 2 desc`, v)).rows;
      const byVer = (await t.query(`select t.verification, count(*)::int n from econ_transactions t join businesses b on b.id = t.business_id where ${w} and $3::text[] is not null group by 1`, v)).rows;
      const review = (await t.query(`select t.id, t.tx_no, t.verification, t.lifecycle, t.created_at, b.display_name from econ_transactions t join businesses b on b.id = t.business_id
        where t.verification in ('disputed','info') or exists (select 1 from econ_cases c where c.tx_id = t.id and c.status = 'open') order by t.created_at desc limit 100`)).rows;
      return { totals: tot.map(x => ({ currency: x.currency, reports: x.reports, businesses: x.businesses, collectedCents: Number(x.collected), confirmedCollectedCents: Number(x.confirmed),
          pipelineEstimateCents: Number(x.pipeline), disputed: x.disputed, memberToMember: x.member_to_member,
          businessToBusinessCents: Number(x.b2b), businessToBusinessConfirmedCents: Number(x.b2b_conf), businessToBusinessDeals: x.b2b_deals })),
        bySource: bySource.map(x => ({ source: x.source, confirmedCollectedCents: Number(x.confirmed), reports: x.n })), byVerification: byVer, review: review.map(x => ({ id: x.id, number: x.tx_no, business: x.display_name, verification: x.verification, lifecycle: x.lifecycle })),
        note: 'Member business activity only. THE NET operating revenue is kept in its own ledger and is never counted here.' };
    });
  });
  app.post('/transactions/:id/review', { schema: { tags: ['economic'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['payver', 'docrev']), reason: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const r = await t.query('update econ_transactions set admin_status = $2 where id = $1 returning id', [req.params.id, req.body.status]);
      if (!r.rowCount) throw notFound('transaction');
      await logEvent(t, req.params.id, a.userId, req.body.status === 'payver' ? 'payment_verified' : 'document_review', req.body.reason, {});
      return { ok: true };
    });
  });
  app.post('/cases', { schema: { tags: ['economic'], body: z.object({ txId: uuid, reason: z.string().trim().min(5).max(2000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const r = (await t.query('insert into econ_cases(tx_id, opened_by, reason) values ($1,$2,$3) returning id', [req.body.txId, a.userId, req.body.reason])).rows[0];
      await logEvent(t, req.body.txId, a.userId, 'case_opened', req.body.reason, {});
      return r;
    });
    return reply.code(201).send(out);
  });
  app.post('/cases/:id/close', { schema: { tags: ['economic'], params: z.object({ id: uuid }), body: z.object({ resolution: z.string().trim().min(5).max(2000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const c = (await t.query(`update econ_cases set status = 'closed', resolution = $2, closed_by = $3, closed_at = now() where id = $1 and status = 'open' returning tx_id`, [req.params.id, req.body.resolution, a.userId])).rows[0];
      if (!c) throw notFound('case');
      await logEvent(t, c.tx_id, a.userId, 'case_closed', req.body.resolution, {});
      return { ok: true };
    });
  });

  // Public statistics: prepared from confirmed activity by industry, with groups under three businesses suppressed, and shown only after approval.
  app.post('/public-stats', { schema: { tags: ['economic'], body: z.object({ from: day, to: day }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const rows = (await t.query(`select coalesce(i.name_en, 'Other') industry, t.currency, count(distinct t.business_id)::int businesses, count(*)::int reports, coalesce(sum(${CONF_AMT}),0)::text confirmed
        from econ_transactions t join businesses b on b.id = t.business_id left join industries i on i.id = coalesce(t.industry_id, b.primary_industry_id)
        where t.occurred_on between $1 and $2 and t.disclosure <> 'excl' and ${COUNTS} and ${CONFIRMED} and t.class = any($3) group by 1,2 order by 1`, [req.body.from, req.body.to, COMMERCIAL])).rows;
      const shown = rows.filter(r => r.businesses >= 3), hidden = rows.length - shown.length;
      const net = (await t.query(`with d as (select t.* from econ_transactions t where t.occurred_on between $1 and $2 and t.disclosure <> 'excl' and ${B2B.replace('$4', '$3')})
        select t.currency, coalesce(sum(${B2B_VAL}),0)::text val, count(*)::int deals,
          (select count(distinct x) from (select business_id x from d where d.currency = t.currency union select counterparty_business_id from d where d.currency = t.currency) u)::int businesses
        from d t group by t.currency`, [req.body.from, req.body.to, COMMERCIAL])).rows;
      const payload = { businessToBusiness: net.filter(n => n.businesses >= 3).map(n => ({ currency: n.currency, revenueCents: Number(n.val), deals: n.deals, businesses: n.businesses })),
        businessToBusinessSuppressed: net.some(n => n.businesses < 3), industries: shown.map(r => ({ industry: r.industry, currency: r.currency, businesses: r.businesses, reports: r.reports, confirmedCollectedCents: Number(r.confirmed) })), suppressedGroups: hidden,
        method: 'Confirmed commercial activity reported by members, counted once per report. Industries with fewer than three businesses are not shown.' };
      return (await t.query('insert into econ_public_stats(period_start, period_end, payload, prepared_by) values ($1,$2,$3,$4) returning id, payload', [req.body.from, req.body.to, JSON.stringify(payload), a.userId])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/public-stats/drafts', { schema: { tags: ['economic'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const r = (await t.query(`select s.id, to_char(s.period_start,'YYYY-MM-DD') f, to_char(s.period_end,'YYYY-MM-DD') e, s.payload, s.prepared_by, s.approved_at, p.display_name preparer from econ_public_stats s
        left join public_people p on p.id = s.prepared_by order by s.created_at desc limit 20`)).rows;
      return { drafts: r.map(x => ({ id: x.id, from: x.f, to: x.e, preparedBy: x.preparer, preparedByMe: x.prepared_by === a.userId, approvedAt: x.approved_at, ...x.payload })) };
    });
  });
  app.post('/public-stats/:id/approve', { schema: { tags: ['economic'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const s = (await t.query('select prepared_by from econ_public_stats where id = $1', [req.params.id])).rows[0];
      if (!s) throw notFound('statistics');
      if (s.prepared_by === a.userId) throw forbidden('second_reviewer', 'A different reviewer approves what you prepared.');
      await t.query('update econ_public_stats set approved_by = $2, approved_at = now() where id = $1', [req.params.id, a.userId]);
      return { ok: true };
    });
  });
  app.get('/public-stats', { schema: { tags: ['economic'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const r = (await t.query('select period_start, period_end, payload, approved_at from econ_public_stats where approved_at is not null order by period_end desc limit 1')).rows[0];
    return { stats: r ? { from: r.period_start, to: r.period_end, approvedAt: r.approved_at, ...r.payload } : null };
  }));
};
