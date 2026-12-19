import { integrationInventory } from './system-health.js';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { enqueue } from '../../lib/outbox.js';
import { bad, notFound, conflict } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { creditReferral } from './referral-leaders.js';
import { approvalStep, clearApprovals } from '../../lib/approvals.js';
import { COMP_CATEGORIES, grantComplimentary } from './membership-program.js';
import { notify } from '../../lib/notify.js';
import { subscriptionClient } from './payments.js';

const uuid = z.string().uuid();

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  // Membership applications
  app.get('/applications', { schema: { tags: ['admin'], querystring: z.object({ status: z.enum(['submitted', 'under_review', 'approved', 'rejected', 'withdrawn']).default('submitted') }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.approve');
      // RR-117: the member business whose invitation link, Bring Three invitation or name brought this applicant.
      const r = await t.query(`select a.*, b.display_name, b.legal_name, b.slug, b.city, b.region, b.website, b.services_text, u.display_name as applicant, u.email,
          coalesce(rb.display_name, (select sb.display_name from bring_three_invites i join businesses sb on sb.id = i.sponsor_business_id where i.id = a.bring_three_invite_id)) as invited_by
        from membership_applications a join businesses b on b.id = a.business_id join users u on u.id = a.applicant_user_id left join businesses rb on rb.id = a.referred_by_business_id
        where a.status = $1 order by a.submitted_at`, [req.query.status]);
      // RR-90 (S25-0400): other member businesses that look like the same business or the same people, for the reviewer to check.
      const dups = new Map<string, any[]>();
      for (const x of r.rows) dups.set(x.id, (await t.query('select * from app.possible_duplicates($1)', [x.business_id])).rows.map(d => ({ businessId: d.business_id, name: d.name, status: d.status, reasons: d.reasons })));
      const votes = (await t.query(`select v.target_id, coalesce(p.display_name, 'Administrator') name from approval_votes v left join public_people p on p.id = v.approver_user_id
        where v.kind = 'membership_application' and v.target_id = any($1::uuid[]) order by v.created_at`, [r.rows.map(x => x.id)])).rows;
      const need = (await t.query(`select coalesce((select approvals_required from approval_policies where association_id = app.cur_assoc() and kind = 'membership_application'), 1) n`)).rows[0].n;
      const pays = new Map((await t.query(`select * from app.application_payments($1::uuid[])`, [r.rows.map(x => x.id)])).rows.map(p => [p.application_id, p]));
      return { approvalsRequired: need, applications: r.rows.map(x => ({ id: x.id, status: x.status, submittedAt: x.submitted_at, answers: x.answers, possibleDuplicates: dups.get(x.id) ?? [],
        payment: pays.has(x.id) ? { paid: true, status: pays.get(x.id).status, amountCents: pays.get(x.id).amount_cents, description: pays.get(x.id).description, paidAt: pays.get(x.id).paid_at } : { paid: false, payOutside: x.pay_outside_note ?? null },
        approvedBy: votes.filter(v => v.target_id === x.id).map(v => v.name),
        invitedBy: x.invited_by ? { name: x.invited_by, source: x.referral_source ?? (x.bring_three_invite_id ? 'bring_three' : null) } : null,
        business: { id: x.business_id, name: x.display_name, legalName: x.legal_name, slug: x.slug, city: x.city, region: x.region, website: x.website, services: x.services_text },
        applicant: { id: x.applicant_user_id, name: x.applicant, email: x.email } })) };
    });
  });

  app.post('/applications/:id/decision', { schema: { tags: ['admin'], params: z.object({ id: uuid }),
    // Steven, 19 December 2026: no one joins without paying. An application is approved with its card payment, as a free membership
    // granted for a reason, or with a note that the member pays the office outside the online checkout (the existing manual dues record).
    body: z.object({ decision: z.enum(['approve', 'reject', 'under_review']), note: z.string().max(1000).optional(),
      freeCategory: z.enum(COMP_CATEGORIES).optional(), freeReason: z.string().trim().min(5).max(500).optional(), freeUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      payOutside: z.string().trim().min(5).max(500).optional() }) } }, async (req) => {
    const a = req.requireUser();
    if (!!req.body.freeCategory !== !!req.body.freeReason) throw bad('free_needs_reason', 'A free membership needs both the reason it is free and a written note.');
    const comp = req.body.freeCategory && req.body.freeReason ? { category: req.body.freeCategory, reason: req.body.freeReason, until: req.body.freeUntil, access: 'complete' as const } : null;
    let stopSub: string | null = null;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.approve');
      const x = (await t.query(`select * from membership_applications where id = $1 for update`, [req.params.id])).rows[0];
      if (!x) throw notFound('application');
      if (!['submitted', 'under_review'].includes(x.status)) throw conflict('already_decided');
      if (req.body.decision === 'approve' && comp && req.body.payOutside) throw bad('one_way_to_join', 'Choose either a free membership or payment outside the checkout, not both.');
      if (req.body.decision === 'approve' && !x.paid_payment_id && !comp && !req.body.payOutside)
        throw conflict('application_not_paid', 'This applicant has not paid the first dues. Approve it as a free membership with a reason, or note that the member pays the office outside the online checkout.');
      if (req.body.decision === 'approve' && comp) await requirePerm(req, t, 'subscriptions.manage');
      // RR-119: when the office requires two approvals, the first administrator's approval is recorded and the application waits for a second.
      if (req.body.decision === 'approve') {
        const step = await approvalStep(t, 'membership_application', x.id, a.userId);
        if (!step.done) {
          await audit(t, { actor: a.userId, action: 'membership.application_first_approval', targetType: 'application', targetId: x.id, businessId: x.business_id, detail: { note: req.body.note ?? null, approvals: step.have, needed: step.need } });
          return { ok: true, status: 'awaiting_second_approval', approvals: step.have, needed: step.need };
        }
      } else await clearApprovals(t, 'membership_application', x.id);
      const status = req.body.decision === 'approve' ? 'approved' : req.body.decision === 'reject' ? 'rejected' : 'under_review';
      await t.query(`update membership_applications set status = $2, reviewed_by = $3, reviewed_at = now(), decision_note = $4 where id = $1`, [x.id, status, a.userId, req.body.note ?? null]);
      if (status === 'approved') {
        await t.query(`insert into memberships(business_id, status) values ($1,'approved_unpaid') on conflict (business_id) do update set status = 'approved_unpaid', canceled_at = null, cancel_at_period_end = false
          where memberships.status in ('canceled','expired')`, [x.business_id]);
        await creditReferral(t, x);
        if (x.paid_payment_id) await t.query('select app.activate_paid_application($1)', [x.id]);
        else if (comp) await grantComplimentary(t, a.userId, x.business_id, comp);
        else if (req.body.payOutside) await t.query('update membership_applications set pay_outside_note = $2 where id = $1', [x.id, req.body.payOutside]);
      }
      let refund: string | null = null;
      if (status === 'rejected' && x.paid_payment_id) {
        refund = (await t.query('select app.application_refund_due($1, $2) id', [x.id, 'Application not approved'])).rows[0].id;
        // RR-224: the first dues opened a monthly subscription; it is stopped in Stripe so the card is not charged again.
        stopSub = refund;
        if (refund) await notify(t, { userId: x.applicant_user_id, event: 'payment.refund_due', title: 'Your membership payment will be refunded',
          body: 'Your application was not approved. The membership office refunds your card payment to the same card. Stripe test mode: no real money moved.', link: '/join/pay', dedupeKey: `refund:${refund}` });
      }
      if (status !== 'under_review') {
        const u = (await t.query('select email, display_name, locale from users where id = $1', [x.applicant_user_id])).rows[0];
        const b = (await t.query('select display_name from businesses where id = $1', [x.business_id])).rows[0];
        await enqueue(t, { userId: x.applicant_user_id, channel: 'email', to: u.email, template: status === 'approved' ? 'application_approved' : 'application_rejected',
          locale: u.locale, vars: { name: u.display_name, business: b.display_name, note: req.body.note ?? '', link: `${app.cfg.PUBLIC_WEB_URL}/portal` }, dedupeKey: `app-decision:${x.id}` });
      }
      const dup = (await t.query('select business_id, reasons from app.possible_duplicates($1)', [x.business_id])).rows.map(d => ({ businessId: d.business_id, reasons: d.reasons }));
      await audit(t, { actor: a.userId, action: 'membership.application_' + status, targetType: 'application', targetId: x.id, businessId: x.business_id,
        detail: { note: req.body.note ?? null, possibleDuplicates: dup, paid: !!x.paid_payment_id, complimentary: status === 'approved' && !x.paid_payment_id && comp ? comp.category ?? 'other' : null,
          payOutside: status === 'approved' && !x.paid_payment_id && !comp ? req.body.payOutside ?? null : null, refundDue: refund } });
      return { ok: true, status, ...(refund ? { refundDue: refund } : {}) };
    });
    if (stopSub) stopSub = (await app.db.system(t => t.query('select stripe_subscription_id s from payments where id = $1', [stopSub]))).rows[0]?.s ?? null;
    if (stopSub) {
      const subs = subscriptionClient(app);
      try { if (subs) await subs.cancel(stopSub, {}, { idempotencyKey: 'thenet-sub-stop-' + stopSub }); }
      catch (e) { req.log?.warn({ err: (e as Error).message }, 'stripe subscription cancel failed'); return { ...out, subscription: 'cancel_in_stripe' }; }
    }
    return out;
  });

  app.post('/businesses/:id/verification', { schema: { tags: ['admin'], params: z.object({ id: uuid }),
    body: z.object({ status: z.enum(['pending', 'verified', 'rejected']), evidence: z.string().min(10).max(2000) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'business.verify');
      if ((await t.query("select 1 from business_verification_requests where business_id = $1 and status = 'submitted'", [req.params.id])).rowCount) throw conflict('verification_pending', 'Use the waiting verification request and credential review.');
      const r = await t.query(`update businesses set verification_basis_request_id = null, verification_expires_on = case when $2 = 'verified' then app.verification_day(association_id) + 365 else null end, verification_status = $2, verified_at = case when $2 = 'verified' then now() else null end, verified_by = case when $2 = 'verified' then $3::uuid else null end where id = $1`,
        [req.params.id, req.body.status, a.userId]);
      if (!r.rowCount) throw notFound('business');
      await audit(t, { actor: a.userId, action: 'business.verification_' + req.body.status, targetType: 'business', targetId: req.params.id, businessId: req.params.id, detail: { evidence: req.body.evidence } });
      return { ok: true };
    });
  });

  // Card payments THE NET owes back, such as the first dues of an application that was not approved. The office refunds them in Stripe
  // (test mode) and records the refund here.
  app.get('/refunds', { schema: { tags: ['admin'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const r = (await t.query('select * from app.refunds_due()')).rows;
      return { refunds: r.map(x => ({ paymentId: x.payment_id, amountCents: x.amount_cents, description: x.description, reason: x.refund_reason, payer: x.payer, payerEmail: x.payer_email, business: x.business, paidAt: x.paid_at, stripePaymentIntent: x.stripe_payment_intent })) };
    });
  });
  app.post('/refunds/:paymentId/done', { schema: { tags: ['admin'], params: z.object({ paymentId: uuid }), body: z.object({ reference: z.string().trim().min(3).max(200) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      if (!(await t.query('select app.record_refund($1, $2) ok', [req.params.paymentId, req.body.reference])).rows[0].ok) throw notFound('refund');
      await audit(t, { actor: a.userId, action: 'payment.refund_recorded', targetType: 'payment', targetId: req.params.paymentId, detail: { reference: req.body.reference, testMode: true } });
      return { ok: true };
    });
  });

  // Manual dues: preserves the existing THE NET paid-through tracking for members who pay outside the online checkout.
  app.post('/memberships/:businessId/manual-payment', { schema: { tags: ['admin'], params: z.object({ businessId: uuid }),
    body: z.object({ planId: uuid, paidThrough: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reference: z.string().min(3).max(200) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const m = (await t.query('select * from memberships where business_id = $1 for update', [req.params.businessId])).rows[0];
      if (!m) throw notFound('membership');
      if (['suspended'].includes(m.status)) throw conflict('membership_suspended', 'Reactivate the membership first.');
      if (new Date(req.body.paidThrough) <= new Date()) throw bad('paid_through_in_past');
      await t.query(`update memberships set plan_id = $2, status = 'active', paid_through = $3, current_period_end = ($3::date + 1)::timestamptz, started_at = coalesce(started_at, now()),
        cancel_at_period_end = false, canceled_at = null, complimentary = false, comp_full_access = false, comp_until = null, comp_prior_plan_id = null, comp_prior_status = null, comp_prior_paid_through = null where id = $1`, [m.id, req.body.planId, req.body.paidThrough]);
      await audit(t, { actor: a.userId, action: 'membership.manual_payment', targetType: 'membership', targetId: m.id, businessId: req.params.businessId, detail: { paidThrough: req.body.paidThrough, reference: req.body.reference } });
      return { ok: true };
    });
  });

  app.post('/memberships/:businessId/suspend', { schema: { tags: ['admin'], params: z.object({ businessId: uuid }), body: z.object({ reason: z.string().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.suspend');
      const m = (await t.query(`update memberships set status = 'suspended', suspended_reason = $2 where business_id = $1 returning id`, [req.params.businessId, req.body.reason])).rows[0];
      if (!m) throw notFound('membership');
      const owners = (await t.query(`select u.id, u.email, u.display_name, u.locale, b.display_name as biz from business_members bm join users u on u.id = bm.user_id join businesses b on b.id = bm.business_id where bm.business_id = $1 and bm.role = 'owner' and bm.status = 'active'`, [req.params.businessId])).rows;
      for (const o of owners) await enqueue(t, { userId: o.id, channel: 'email', to: o.email, template: 'membership_suspended', locale: o.locale, vars: { name: o.display_name, business: o.biz }, dedupeKey: `suspend:${m.id}:${Date.now()}` });
      await audit(t, { actor: a.userId, action: 'membership.suspend', targetType: 'membership', targetId: m.id, businessId: req.params.businessId, detail: { reason: req.body.reason } });
      return { ok: true };
    });
  });

  app.post('/memberships/:businessId/reactivate', { schema: { tags: ['admin'], params: z.object({ businessId: uuid }), body: z.object({ reason: z.string().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.suspend');
      const m = (await t.query(`select * from memberships where business_id = $1 for update`, [req.params.businessId])).rows[0];
      if (!m || m.status !== 'suspended') throw bad('not_suspended');
      const next = m.current_period_end && new Date(m.current_period_end) > new Date() ? 'active' : 'approved_unpaid';
      await t.query(`update memberships set status = $2, suspended_reason = null where id = $1`, [m.id, next]);
      await audit(t, { actor: a.userId, action: 'membership.reactivate', targetType: 'membership', targetId: m.id, businessId: req.params.businessId, detail: { reason: req.body.reason, status: next } });
      return { ok: true, status: next };
    });
  });

  // Membership plans. Prices are set here by an administrator. An active plan's price cannot be edited; publish a new plan instead,
  // so existing subscribers keep the terms they accepted.
  const planBody = z.object({ key: z.string().regex(/^[a-z0-9_]{2,40}$/), nameEn: z.string().min(1).max(80), nameEs: z.string().min(1).max(80),
    descriptionEn: z.string().max(2000).optional(), descriptionEs: z.string().max(2000).optional(), priceCents: z.number().int().min(0).max(10_000_000),
    interval: z.enum(['month', 'year']), graceDays: z.number().int().min(0).max(60).default(7),
    entitlements: z.array(z.object({ feature: z.string().regex(/^[a-z0-9_.]{2,60}$/), limit: z.number().int().nullable() })).default([]) });
  app.post('/plans', { schema: { tags: ['admin'], body: planBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const r = await t.query(`insert into membership_plans(key, name_en, name_es, description_en, description_es, price_cents, billing_interval, grace_days) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [b.key, b.nameEn, b.nameEs, b.descriptionEn ?? null, b.descriptionEs ?? null, b.priceCents, b.interval, b.graceDays]);
      for (const e of b.entitlements) await t.query('insert into plan_entitlements(plan_id, feature_key, limit_value) values ($1,$2,$3)', [r.rows[0].id, e.feature, e.limit]);
      await audit(t, { actor: a.userId, action: 'plan.create', targetType: 'plan', targetId: r.rows[0].id, detail: { priceCents: b.priceCents, interval: b.interval } });
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.post('/plans/:id/activate', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: z.object({ active: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const r = await t.query(`update membership_plans set active = $2, approved_by = case when $2 then $3::uuid else approved_by end, approved_at = case when $2 then now() else approved_at end where id = $1`, [req.params.id, req.body.active, a.userId]);
      if (!r.rowCount) throw notFound('plan');
      await audit(t, { actor: a.userId, action: req.body.active ? 'plan.activate' : 'plan.deactivate', targetType: 'plan', targetId: req.params.id });
      return { ok: true };
    });
  });

  app.patch('/plans/:id', { schema: { tags: ['admin'], params: z.object({ id: uuid }), body: planBody.partial().omit({ key: true }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'subscriptions.manage');
      const p = (await t.query('select * from membership_plans where id = $1 for update', [req.params.id])).rows[0];
      if (!p) throw notFound('plan');
      const subs = (await t.query(`select count(*)::int as n from memberships where plan_id = $1 and status in ('active','past_due','grace')`, [p.id])).rows[0].n;
      if ((b.priceCents !== undefined && b.priceCents !== p.price_cents) || (b.interval && b.interval !== p.billing_interval)) {
        if (p.active || subs > 0) throw conflict('price_locked', 'This plan is in use. Create a new plan with the new price, then move members with their consent.');
      }
      await t.query(`update membership_plans set name_en = coalesce($2,name_en), name_es = coalesce($3,name_es), description_en = coalesce($4,description_en), description_es = coalesce($5,description_es),
        price_cents = coalesce($6,price_cents), billing_interval = coalesce($7,billing_interval), grace_days = coalesce($8,grace_days) where id = $1`,
        [p.id, b.nameEn ?? null, b.nameEs ?? null, b.descriptionEn ?? null, b.descriptionEs ?? null, b.priceCents ?? null, b.interval ?? null, b.graceDays ?? null]);
      await audit(t, { actor: a.userId, action: 'plan.update', targetType: 'plan', targetId: p.id, detail: { fields: Object.keys(b) } });
      return { ok: true };
    });
  });

  // Administrative roles
  app.post('/roles/assign', { schema: { tags: ['admin'], body: z.object({ userId: uuid, role: z.string(), grant: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, '*');
      const role = (await t.query('select id from admin_roles where key = $1', [req.body.role])).rows[0];
      if (!role) throw notFound('role');
      if (req.body.grant) {
        const mfa = (await app.db.system(s => s.query('select enabled_at from user_mfa where user_id = $1', [req.body.userId]))).rows[0]?.enabled_at;
        if (!mfa) throw bad('mfa_required_for_admin', 'That person must turn on multifactor authentication before receiving an administrative role.');
        await t.query('insert into admin_role_assignments(user_id, role_id, granted_by) values ($1,$2,$3)', [req.body.userId, role.id, a.userId]);
      } else {
        if (req.body.userId === a.userId && req.body.role === 'super_admin') throw bad('cannot_revoke_own_super_admin');
        await t.query('update admin_role_assignments set revoked_at = now() where user_id = $1 and role_id = $2 and revoked_at is null', [req.body.userId, role.id]);
      }
      await audit(t, { actor: a.userId, action: req.body.grant ? 'admin.role_grant' : 'admin.role_revoke', targetType: 'user', targetId: req.body.userId, detail: { role: req.body.role } });
      return { ok: true };
    });
  });

  // Break-glass access to one member's private workspace, limited to 24 hours with a written reason.
  app.post('/access-grants', { schema: { tags: ['admin'], body: z.object({ businessId: uuid, reason: z.string().min(20).max(1000), hours: z.number().int().min(1).max(24).default(2) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'support.manage');
      const r = await t.query(`insert into admin_access_grants(admin_user_id, business_id, reason, expires_at) values ($1,$2,$3, now() + make_interval(hours => $4)) returning id, expires_at`,
        [a.userId, req.body.businessId, req.body.reason, req.body.hours]);
      await audit(t, { actor: a.userId, action: 'admin.private_access_granted', targetType: 'business', targetId: req.body.businessId, businessId: req.body.businessId, detail: { reason: req.body.reason, hours: req.body.hours } });
      return { id: r.rows[0].id, expiresAt: r.rows[0].expires_at };
    });
    return reply.code(201).send(out);
  });

  app.get('/audit', { schema: { tags: ['admin'], querystring: z.object({ targetType: z.string().optional(), targetId: z.string().optional(), actor: uuid.optional(),
    before: z.coerce.number().int().optional(), limit: z.coerce.number().int().min(1).max(200).default(100) }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'audit.read');
      const q = req.query; const w: string[] = ['true']; const v: unknown[] = [];
      if (q.targetType) { v.push(q.targetType); w.push(`target_type = $${v.length}`); }
      if (q.targetId) { v.push(q.targetId); w.push(`target_id = $${v.length}`); }
      if (q.actor) { v.push(q.actor); w.push(`actor_user_id = $${v.length}`); }
      if (q.before) { v.push(q.before); w.push(`id < $${v.length}`); }
      v.push(q.limit);
      const r = await t.query(`select id, at, actor_user_id, actor_kind, action, target_type, target_id, business_id, detail, hash from audit_log where ${w.join(' and ')} order by id desc limit $${v.length}`, v);
      return { entries: r.rows };
    });
  });

  app.get('/audit/verify', { schema: { tags: ['admin'] } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'audit.read');
      const r = await app.db.system(s => s.query('select * from app.audit_verify()'));
      return { intact: r.rows[0].ok, firstBadId: r.rows[0].first_bad_id === null ? null : Number(r.rows[0].first_bad_id) };
    });
  });

  // RR-230 (V30I-0679): redacted outside service inventory, as in V30. Reads settings only; never probes, sends or purchases.
  app.get('/integrations', { schema: { tags: ['admin'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      return { integrations: await integrationInventory(app, t), externalDeliveryEnabled: false };
    });
  });

  // RR-231 (C21-0362, V30I-0728, EIE-0606): data retention by category, with a dry-run plan before anything is removed.
  const CATS = ['read_notifications', 'finished_messages', 'page_visits', 'ad_counts'] as const;
  const plan = async (t: any, proposed: Record<string, number> = {}) => (await t.query('select app.retention_plan($1::jsonb) p', [JSON.stringify(proposed)])).rows[0].p;
  app.get('/retention', { schema: { tags: ['admin'], querystring: z.object(Object.fromEntries(CATS.map(c => [c, z.coerce.number().int().min(1).max(3650).optional()]))) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const proposed = Object.fromEntries(Object.entries(req.query).filter(([, v]) => v != null)) as Record<string, number>;
      return { categories: await plan(t, proposed), proposed, alwaysKept: ['Payments, dues and refunds', 'CRM deals, revenue and referral records', 'Agreements and signed documents', 'Consent records', 'The audit log', 'Automation messages (the per-contact message limit counts them)'] };
    });
  });
  app.put('/retention/:category', { schema: { tags: ['admin'], params: z.object({ category: z.enum(CATS) }), body: z.object({ keepDays: z.number().int().max(3650).nullable().optional(), reason: z.string().trim().min(10).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const min = (await t.query('select min_days from retention_policies where category = $1', [req.params.category])).rows[0].min_days as number;
      if (req.body.keepDays != null && req.body.keepDays < min) throw bad('keep_days_too_short', `Keep these records at least ${min} days.`);
      // A blank period (left out or null) keeps the records forever.
      await t.query('select app.retention_set($1, $2, $3)', [req.params.category, req.body.keepDays ?? null, req.body.reason]);
      await audit(t, { actor: a.userId, action: 'retention.set', targetType: 'retention', targetId: req.params.category, detail: { keepDays: req.body.keepDays ?? null, reason: req.body.reason } });
      return { categories: await plan(t) };
    });
  });
  app.post('/retention/:category/apply', { schema: { tags: ['admin'], params: z.object({ category: z.enum(CATS) }), body: z.object({ reason: z.string().trim().min(10).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      const keep = (await t.query('select keep_days from retention_policies where category = $1', [req.params.category])).rows[0].keep_days;
      if (keep == null) throw conflict('no_retention_setting', 'Set how long to keep these records first. Blank keeps them forever.');
      const removed = Number((await t.query('select app.retention_apply($1) n', [req.params.category])).rows[0].n);
      await audit(t, { actor: a.userId, action: 'retention.apply', targetType: 'retention', targetId: req.params.category, detail: { removed, keepDays: keep, reason: req.body.reason } });
      return { removed, categories: await plan(t) };
    });
  });

  // Emergency controls
  app.get('/controls', { schema: { tags: ['admin'] } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'security.manage');
      return { controls: (await t.query('select key, enabled, description, changed_by, changed_at, reason from platform_controls order by key')).rows };
    });
  });

  app.post('/controls/:key', { schema: { tags: ['admin'], params: z.object({ key: z.string().max(80) }), body: z.object({ enabled: z.boolean(), reason: z.string().min(5).max(500) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, req.params.key === 'payments.paused' ? 'payments.pause' : 'security.manage');
      const r = await t.query('update platform_controls set enabled = $2, reason = $3, changed_by = $4, changed_at = now() where key = $1', [req.params.key, req.body.enabled, req.body.reason, a.userId]);
      if (!r.rowCount) throw notFound('control');
      await audit(t, { actor: a.userId, action: 'control.' + (req.body.enabled ? 'on' : 'off'), targetType: 'control', targetId: req.params.key, detail: { reason: req.body.reason } });
      return { ok: true };
    });
  });
};
