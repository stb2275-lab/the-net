import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, conflict, forbidden, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { enqueue } from '../../lib/outbox.js';
import { addMonthsClamped } from '../../lib/waiver.js';
import { hashToken, newToken } from '../../security/tokens.js';
import type { Tx } from '../../db.js';

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const FOUNDING_WAIVER_MONTHS = 6;

// Roles an association may hand to its own staff. Platform roles and the owner role are never assignable here.
const STAFF_ROLES = ['membership_admin', 'content_moderator', 'spotlight_editor', 'events_admin', 'sponsor_manager', 'finance_admin',
  'marketing_admin', 'education_admin', 'compliance_admin', 'support_agent', 'communities_admin', 'agents_admin', 'data_export_admin'] as const;

// Duties an owner may lend to an operator. Changing where money is received is never on this list.
const DELEGABLE = ['members.read', 'members.approve', 'members.suspend', 'business.verify', 'content.moderate', 'reports.manage', 'stories.review',
  'products.moderate', 'spotlight.manage', 'spotlight.publish', 'content.preview', 'events.manage', 'events.approve', 'sponsors.manage', 'campaigns.manage',
  'placements.manage', 'finance.read', 'payments.refund', 'data.export', 'communities.manage', 'courses.manage'] as const;

const view = (a: any, full: boolean) => ({
  id: a.id, slug: a.slug, name: a.name, status: a.status, currency: a.currency, timeZone: a.time_zone, founding: a.founding,
  ...(full ? { legalIssuer: a.legal_issuer, billingContactEmail: a.billing_contact_email, ownerUserId: a.owner_user_id, backupAdminUserId: a.backup_admin_user_id,
    pendingOwnerUserId: a.pending_owner_user_id, serviceAgreementVersion: a.service_agreement_version, serviceAgreementAcceptedAt: a.service_agreement_accepted_at,
    activationDate: a.activation_date ? String(a.activation_date) : null, waiverMonths: a.waiver_months, firstBillableDate: a.first_billable_date ? String(a.first_billable_date) : null,
    createdAt: a.created_at } : {}),
});

async function loadAssoc(t: Tx, id: string) {
  const a = (await t.query(`select *, to_char(activation_date,'YYYY-MM-DD') as activation_date, to_char(first_billable_date,'YYYY-MM-DD') as first_billable_date from associations where id = $1`, [id])).rows[0];
  if (!a) throw notFound('association');
  return a;
}

/** Owner actions need the owner's own multifactor session inside the owner's association. */
async function requireOwner(req: import('fastify').FastifyRequest, t: Tx) {
  const u = req.requireUser();
  if (!u.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to use administrative tools.');
  const id = req.association?.id; if (!id) throw bad('association_required');
  const a = await loadAssoc(t, id);
  if (a.owner_user_id !== u.userId) throw forbidden('owner_only', 'Only the association owner can do that.');
  return a;
}

export const associationRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- everyone
  app.get('/current', { schema: { tags: ['associations'] } }, async (req) => {
    if (!req.association) throw notFound('association');
    return app.db.tx(req.ctx(), async t => ({ association: view(await loadAssoc(t, req.association!.id), false) }));
  });

  // The network switcher lists only associations the person actually belongs to.
  app.get('/mine', { schema: { tags: ['associations'] } }, async (req) => {
    req.requireUser();
    const r = await app.db.tx(req.ctx(), t => t.query('select * from app.my_associations()'));
    const by = new Map<string, { id: string; slug: string; name: string; access: string[] }>();
    for (const x of r.rows) { const e = by.get(x.id) ?? { id: x.id, slug: x.slug, name: x.name, access: [] as string[] }; e.access.push(x.via); by.set(x.id, e); }
    const list = [...by.values()];
    return { associations: list, showSwitcher: list.length > 1, current: req.association?.slug ?? null };
  });

  app.post('/invites/accept', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } }, schema: { tags: ['associations'], body: z.object({ token: z.string().min(20).max(100) }) } }, async (req) => {
    const u = req.requireUser();
    // The invite is read in system context because the invitee has no role in the association yet; the email match and
    // single use are enforced here before anything is granted.
    return app.db.system(async t => {
      const inv = (await t.query(`select * from association_invites where token_hash = $1 for update`, [hashToken(req.body.token)])).rows[0];
      if (!inv || inv.used_at || inv.revoked_at || new Date(inv.expires_at) < new Date()) throw bad('invite_invalid', 'This invitation has expired or was already used.');
      const me = (await t.query('select email, email_verified_at from users where id = $1', [u.userId])).rows[0];
      if (!me.email_verified_at) throw forbidden('email_unverified', 'Confirm your email address first.');
      if (String(me.email).toLowerCase() !== String(inv.email).toLowerCase()) throw forbidden('invite_other_email', 'Sign in with the email address the invitation was sent to.');
      await t.query(`update association_invites set used_at = now(), used_by = $2 where id = $1`, [inv.id, u.userId]);
      await t.query(`insert into admin_role_assignments(user_id, role_id, association_id, granted_by) select $1, id, $2, $3 from admin_roles where key = $4`,
        [u.userId, inv.association_id, inv.invited_by, inv.role_key]);
      if (inv.make_owner) {
        const a = (await t.query('select owner_user_id from associations where id = $1 for update', [inv.association_id])).rows[0];
        if (a.owner_user_id && a.owner_user_id !== u.userId) throw conflict('owner_exists', 'This association already has an owner. Ask for an ownership transfer instead.');
        await t.query('update associations set owner_user_id = $2 where id = $1', [inv.association_id, u.userId]);
      }
      await audit(t, { actor: u.userId, associationId: inv.association_id, action: 'association.invite_accepted', targetType: 'association', targetId: inv.association_id, detail: { role: inv.role_key, owner: inv.make_owner } });
      return { ok: true, associationId: inv.association_id, role: inv.role_key };
    });
  });

  // ---------------------------------------------------------------- association staff and owner
  app.get('/staff', { schema: { tags: ['associations'] } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.staff.manage');
      const r = await t.query(`select a.user_id, u.display_name, r.key as role, a.granted_at from admin_role_assignments a join admin_roles r on r.id = a.role_id
        join users u on u.id = a.user_id where a.association_id = $1 and a.revoked_at is null order by a.granted_at`, [req.association!.id]);
      return { staff: r.rows.map(x => ({ userId: x.user_id, name: x.display_name, role: x.role, grantedAt: x.granted_at })) };
    });
  });

  app.post('/staff-invites', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['associations'], body: z.object({ email: z.string().email().max(254), roleKey: z.enum(STAFF_ROLES) }) } }, async (req, reply) => {
    const u = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.staff.manage');
      const a = await loadAssoc(t, req.association!.id);
      const token = newToken();
      const r = await t.query(`insert into association_invites(association_id, email, role_key, token_hash, invited_by, expires_at) values ($1,$2,$3,$4,$5, now() + interval '7 days') returning id`,
        [a.id, req.body.email.toLowerCase(), req.body.roleKey, hashToken(token), u.userId]);
      const inviter = (await t.query('select display_name from users where id = $1', [u.userId])).rows[0]?.display_name ?? 'An administrator';
      await enqueue(t, { userId: null, channel: 'email', to: req.body.email, template: 'association_staff_invite', locale: 'en',
        vars: { association: a.name, inviter, role: req.body.roleKey.replace(/_/g, ' '), link: `${app.cfg.PUBLIC_WEB_URL}/team/accept?token=${token}` }, dedupeKey: `assoc-invite:${r.rows[0].id}` });
      await audit(t, { actor: u.userId, action: 'association.staff_invited', targetType: 'association_invite', targetId: r.rows[0].id, detail: { role: req.body.roleKey } });
      return { inviteId: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.post('/staff/:userId/revoke', { schema: { tags: ['associations'], params: z.object({ userId: uuid }), body: z.object({ roleKey: z.enum(STAFF_ROLES), reason: z.string().min(3).max(500) }) } }, async (req) => {
    const u = req.requireUser();
    await app.db.tx(req.ctx(), t => requirePerm(req, t, 'association.staff.manage'));
    return app.db.system(async t => {
      const r = await t.query(`update admin_role_assignments set revoked_at = now() where user_id = $1 and association_id = $2 and revoked_at is null
        and role_id = (select id from admin_roles where key = $3)`, [req.params.userId, req.association!.id, req.body.roleKey]);
      if (!r.rowCount) throw notFound('staff role');
      await audit(t, { actor: u.userId, action: 'association.staff_revoked', targetType: 'user', targetId: req.params.userId, associationId: req.association!.id, detail: { role: req.body.roleKey, reason: req.body.reason } });
      return { ok: true };
    });
  });

  app.put('/backup-admin', { schema: { tags: ['associations'], body: z.object({ userId: uuid.nullable() }) } }, async (req) => {
    const u = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const a = await requireOwner(req, t);
      if (req.body.userId) {
        if (req.body.userId === u.userId) throw bad('backup_is_owner', 'Choose someone other than yourself.');
        const staff = (await t.query(`select 1 from admin_role_assignments where user_id = $1 and association_id = $2 and revoked_at is null`, [req.body.userId, a.id])).rowCount;
        if (!staff) throw bad('backup_not_staff', 'Invite this person to the team first.');
      }
      await t.query('update associations set backup_admin_user_id = $2 where id = $1', [a.id, req.body.userId]);
      await audit(t, { actor: u.userId, action: 'association.backup_admin_set', targetType: 'association', targetId: a.id, detail: { backup: req.body.userId } });
      return { ok: true };
    });
  });

  // Ownership moves only when the new owner accepts.
  app.post('/transfer', { schema: { tags: ['associations'], body: z.object({ userId: uuid, confirmName: z.string() }) } }, async (req) => {
    const u = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const a = await requireOwner(req, t);
      if (req.body.confirmName.trim() !== a.name) throw bad('confirm_name_mismatch', 'Type the association name exactly to confirm.');
      if (req.body.userId === u.userId) throw bad('transfer_to_self');
      const staff = (await t.query(`select 1 from admin_role_assignments where user_id = $1 and association_id = $2 and revoked_at is null`, [req.body.userId, a.id])).rowCount;
      if (!staff) throw bad('transfer_not_staff', 'The new owner must already be on the team.');
      await t.query('update associations set pending_owner_user_id = $2, pending_owner_requested_at = now() where id = $1', [a.id, req.body.userId]);
      await audit(t, { actor: u.userId, action: 'association.transfer_requested', targetType: 'association', targetId: a.id, detail: { to: req.body.userId } });
      return { ok: true, status: 'awaiting_acceptance' };
    });
  });

  app.post('/transfer/accept', { schema: { tags: ['associations'] } }, async (req) => {
    const u = req.requireUser();
    if (!u.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app first.');
    return app.db.system(async t => {
      const a = (await t.query('select * from associations where id = $1 for update', [req.association!.id])).rows[0];
      if (!a || a.pending_owner_user_id !== u.userId || new Date(a.pending_owner_requested_at) < new Date(Date.now() - 7 * 864e5)) throw bad('no_pending_transfer');
      const ownerRole = (await t.query(`select id from admin_roles where key = 'association_owner'`)).rows[0].id;
      await t.query(`update admin_role_assignments set revoked_at = now() where user_id = $1 and association_id = $2 and role_id = $3 and revoked_at is null`, [a.owner_user_id, a.id, ownerRole]);
      await t.query(`insert into admin_role_assignments(user_id, role_id, association_id, granted_by) values ($1,$2,$3,$4)`, [u.userId, ownerRole, a.id, a.owner_user_id]);
      await t.query(`update associations set owner_user_id = $2, pending_owner_user_id = null, pending_owner_requested_at = null,
        backup_admin_user_id = case when backup_admin_user_id = $2 then null else backup_admin_user_id end where id = $1`, [a.id, u.userId]);
      await audit(t, { actor: u.userId, associationId: a.id, action: 'association.ownership_transferred', targetType: 'association', targetId: a.id, detail: { from: a.owner_user_id, to: u.userId } });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- delegated operations
  app.get('/delegations', { schema: { tags: ['associations'] } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.delegate');
      const r = await t.query(`select d.*, u.display_name from association_delegations d join users u on u.id = d.operator_user_id where d.association_id = $1 order by d.created_at desc`, [req.association!.id]);
      return { delegations: r.rows.map(d => ({ id: d.id, operatorUserId: d.operator_user_id, operatorName: d.display_name, scopes: d.scopes, reason: d.reason,
        startsAt: d.starts_at, endsAt: d.ends_at, revokedAt: d.revoked_at, active: !d.revoked_at && new Date(d.ends_at) > new Date() && new Date(d.starts_at) <= new Date() })) };
    });
  });

  app.post('/delegations', { schema: { tags: ['associations'], body: z.object({ operatorUserId: uuid, scopes: z.array(z.enum(DELEGABLE)).min(1).max(21),
    reason: z.string().min(5).max(1000), endsAt: z.string().datetime(), startsAt: z.string().datetime().optional() }) } }, async (req, reply) => {
    const u = req.requireUser(); const b = req.body;
    if (b.operatorUserId === u.userId) throw bad('delegate_to_self');
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.delegate');
      const r = await t.query(`insert into association_delegations(association_id, operator_user_id, scopes, reason, starts_at, ends_at, granted_by) values ($1,$2,$3,$4,coalesce($5::timestamptz, now()),$6,$7) returning id`,
        [req.association!.id, b.operatorUserId, [...new Set(b.scopes)], b.reason, b.startsAt ?? null, b.endsAt, u.userId]);
      await audit(t, { actor: u.userId, action: 'association.delegation_granted', targetType: 'association_delegation', targetId: r.rows[0].id, detail: { operator: b.operatorUserId, scopes: b.scopes, endsAt: b.endsAt, reason: b.reason } });
      return { id: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.post('/delegations/:id/revoke', { schema: { tags: ['associations'], params: z.object({ id: uuid }) } }, async (req) => {
    const u = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.delegate');
      const r = await t.query(`update association_delegations set revoked_at = now(), revoked_by = $2 where id = $1 and revoked_at is null returning id`, [req.params.id, u.userId]);
      if (!r.rowCount) throw notFound('active delegation');
      await audit(t, { actor: u.userId, action: 'association.delegation_revoked', targetType: 'association_delegation', targetId: req.params.id });
      return { ok: true };
    });
  });

  // Association staff can read their fee terms but not change them.
  app.get('/fee-terms', { schema: { tags: ['associations'] } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'finance.read');
      const a = await loadAssoc(t, req.association!.id);
      const h = await t.query('select created_at, reason, previous, next from association_fee_term_changes where association_id = $1 order by id', [a.id]);
      return { activationDate: a.activation_date, waiverMonths: a.waiver_months, firstBillableDate: a.first_billable_date, timeZone: a.time_zone, history: h.rows };
    });
  });
};

// ---------------------------------------------------------------- platform back office
export const platformRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/associations', { schema: { tags: ['platform'] } }, async (req) => {
    return app.db.tx({ ...req.ctx(), associationId: null }, async t => {
      await requirePerm(req, t, 'platform.associations.manage');
      const r = await t.query(`select *, to_char(activation_date,'YYYY-MM-DD') as activation_date, to_char(first_billable_date,'YYYY-MM-DD') as first_billable_date from associations order by created_at`);
      return { associations: r.rows.map(a => view(a, true)) };
    });
  });

  app.post('/associations', { schema: { tags: ['platform'], body: z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).min(2).max(60), name: z.string().trim().min(2).max(160),
    currency: z.string().regex(/^[a-z]{3}$/).default('usd'), timeZone: z.string().max(60).default('America/Chicago'), billingContactEmail: z.string().email().optional(),
    legalIssuer: z.string().max(200).optional() }) } }, async (req, reply) => {
    const u = req.requireUser(); const b = req.body;
    try { new Intl.DateTimeFormat('en-US', { timeZone: b.timeZone }); } catch { throw bad('time_zone_invalid'); }
    const out = await app.db.tx({ ...req.ctx(), associationId: null }, async t => {
      await requirePerm(req, t, 'platform.associations.manage');
      // A new association is never the founding network; that row is created once by the bootstrap script.
      const r = await t.query(`insert into associations(slug, name, currency, time_zone, billing_contact_email, legal_issuer, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [b.slug, b.name, b.currency, b.timeZone, b.billingContactEmail ?? null, b.legalIssuer ?? null, u.userId]);
      await audit(t, { actor: u.userId, action: 'platform.association_created', targetType: 'association', targetId: r.rows[0].id, detail: { slug: b.slug } });
      return { id: r.rows[0].id };
    });
    app.clearAssociationCache();
    return reply.code(201).send(out);
  });

  app.post('/associations/:id/admin-invite', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['platform'], params: z.object({ id: uuid }), body: z.object({ email: z.string().email().max(254) }) } }, async (req, reply) => {
    const u = req.requireUser();
    const out = await app.db.tx({ ...req.ctx(), associationId: null }, async t => {
      await requirePerm(req, t, 'platform.associations.manage');
      const a = await loadAssoc(t, req.params.id);
      if (a.owner_user_id) throw conflict('owner_exists', 'This association already has an owner.');
      await t.query(`update association_invites set revoked_at = now() where association_id = $1 and make_owner and used_at is null and revoked_at is null`, [a.id]);
      const token = newToken();
      const r = await t.query(`insert into association_invites(association_id, email, role_key, make_owner, token_hash, invited_by, expires_at) values ($1,$2,'association_owner',true,$3,$4, now() + interval '7 days') returning id`,
        [a.id, req.body.email.toLowerCase(), hashToken(token), u.userId]);
      await enqueue(t, { userId: null, channel: 'email', to: req.body.email, template: 'association_admin_invite', locale: 'en',
        vars: { association: a.name, link: `${app.cfg.PUBLIC_WEB_URL}/team/accept?token=${token}&network=${a.slug}` }, dedupeKey: `assoc-admin-invite:${r.rows[0].id}` });
      await audit(t, { actor: u.userId, action: 'platform.association_admin_invited', targetType: 'association', targetId: a.id });
      return { inviteId: r.rows[0].id };
    });
    return reply.code(201).send(out);
  });

  app.post('/associations/:id/status', { schema: { tags: ['platform'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['active', 'suspended', 'terminated']), reason: z.string().min(5).max(1000) }) } }, async (req) => {
    const u = req.requireUser();
    const out = await app.db.tx({ ...req.ctx(), associationId: null }, async t => {
      await requirePerm(req, t, 'platform.associations.manage');
      const a = await loadAssoc(t, req.params.id);
      if (req.body.status === 'active' && !a.service_agreement_accepted_at && !a.founding) throw bad('service_agreement_required', 'The association must accept the service agreement before activation.');
      await t.query('update associations set status = $2 where id = $1', [a.id, req.body.status]);
      await audit(t, { actor: u.userId, action: 'platform.association_status', targetType: 'association', targetId: a.id, detail: { from: a.status, to: req.body.status, reason: req.body.reason } });
      return { ok: true };
    });
    app.clearAssociationCache();
    return out;
  });

  // Fee terms and the maintenance waiver. The founding network's six months are bound to its verified row (founding = true),
  // never to its name or signup order, and can be extended but never shortened. Every other association needs an explicit
  // choice: no waiver (0 months), a number of months, or a specific first billable date.
  app.post('/associations/:id/fee-terms', { schema: { tags: ['platform'], params: z.object({ id: uuid }), body: z.object({
    activationDate: isoDate.optional(), waiverMonths: z.number().int().min(0).max(120).optional(), firstBillableDate: isoDate.optional(),
    reason: z.string().min(5).max(1000) }).refine(b => !(b.waiverMonths != null && b.firstBillableDate), { message: 'Give months or a first billable date, not both.' }) } }, async (req) => {
    const u = req.requireUser(); const b = req.body;
    return app.db.tx({ ...req.ctx(), associationId: null }, async t => {
      await requirePerm(req, t, 'platform.billing.manage');
      const a = (await t.query(`select *, to_char(activation_date,'YYYY-MM-DD') as activation_date, to_char(first_billable_date,'YYYY-MM-DD') as first_billable_date from associations where id = $1 for update`, [req.params.id])).rows[0];
      if (!a) throw notFound('association');
      if (a.activation_date && b.activationDate && b.activationDate !== a.activation_date) throw bad('activation_locked', 'The activation date is already set. Ownership changes, rebranding and reactivation never reset it.');
      const activation = a.activation_date ?? b.activationDate ?? null;
      let months: number | null = a.waiver_months;
      let first: string | null = a.first_billable_date;
      if (a.founding && months == null && b.waiverMonths == null && !b.firstBillableDate) months = FOUNDING_WAIVER_MONTHS;
      if (b.waiverMonths != null) months = b.waiverMonths;
      if (b.firstBillableDate) { months = null; first = b.firstBillableDate; }
      if (months != null && activation) first = addMonthsClamped(activation, months);
      if (a.founding) {
        const floor = activation ? addMonthsClamped(activation, FOUNDING_WAIVER_MONTHS) : null;
        if ((months != null && months < FOUNDING_WAIVER_MONTHS) || (floor && first && first < floor)) throw bad('founding_waiver_protected', 'The founding network keeps at least six waived months.');
      }
      if (a.first_billable_date && first && first < a.first_billable_date) throw bad('waiver_cannot_shorten', 'A waiver can be extended, not shortened.');
      if (activation && first && first < activation) throw bad('first_billable_before_activation');
      const previous = { activationDate: a.activation_date, waiverMonths: a.waiver_months, firstBillableDate: a.first_billable_date };
      const next = { activationDate: activation, waiverMonths: months, firstBillableDate: first };
      await t.query('update associations set activation_date = $2, waiver_months = $3, first_billable_date = $4, waiver_set_at = now() where id = $1', [a.id, activation, months, first]);
      await t.query('insert into association_fee_term_changes(association_id, changed_by, reason, previous, next) values ($1,$2,$3,$4,$5)', [a.id, u.userId, b.reason, JSON.stringify(previous), JSON.stringify(next)]);
      await audit(t, { actor: u.userId, action: 'platform.fee_terms_changed', targetType: 'association', targetId: a.id, detail: { previous, next, reason: b.reason } });
      if (a.billing_contact_email) await enqueue(t, { userId: null, channel: 'email', to: a.billing_contact_email, template: 'association_fee_terms_changed', locale: 'en',
        vars: { association: a.name, first_billable: first ?? 'not set', reason: b.reason }, dedupeKey: `fee-terms:${a.id}:${Date.now()}` });
      return next;
    });
  });
};
