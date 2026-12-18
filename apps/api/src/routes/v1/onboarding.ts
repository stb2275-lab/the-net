import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import QRCode from 'qrcode';
import { forbidden, notFound } from '../../lib/errors.js';
import { requireBizRole } from '../../lib/guard.js';

// RR-117 (C21-0134, C21-0139; matching member app R-122). Each member's invitation link and QR code with the number of applications that
// came in through it and how many were approved; the eight-step getting started checklist worked out from the member's own records; and the
// office's onboarding view of active members, which shows only the five steps anyone on THE NET can already see.
const uuid = z.string().uuid();
const ANY = ['owner', 'manager', 'sales_rep', 'assistant', 'finance'];
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export const onboardingRoutes: FastifyPluginAsyncZod = async (app) => {
  const linkFor = (slug: string) => `${app.cfg.PUBLIC_WEB_URL}/join?ref=${encodeURIComponent(slug)}`;

  app.get('/invite-link', { schema: { tags: ['onboarding'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY);
      const b = (await t.query('select slug from businesses where id = $1', [req.query.businessId])).rows[0];
      if (!b) throw notFound('business');
      const c = (await t.query('select * from app.link_applications($1)', [req.query.businessId])).rows[0] ?? { applications: 0, approved: 0 };
      return { url: linkFor(b.slug), applications: c.applications, approved: c.approved };
    });
  });

  const inviteSlug = (req: any) => app.db.tx(req.ctx(), async t => {
    await requireBizRole(t, req.query.businessId, ANY);
    return (await t.query('select slug from businesses where id = $1', [req.query.businessId])).rows[0] as { slug: string } | undefined;
  });
  app.get('/invite-link.svg', { schema: { tags: ['onboarding'], querystring: z.object({ businessId: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const b = await inviteSlug(req);
    if (!b) throw notFound('business');
    const svg = await QRCode.toString(linkFor(b.slug), { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    return reply.header('content-type', 'image/svg+xml').header('content-disposition', 'attachment; filename="invitation-qr.svg"').header('cache-control', 'private, no-store').send(svg);
  });
  // The same QR code as a PNG, for the phone app, which shows images but cannot draw SVG.
  app.get('/invite-link.png', { schema: { tags: ['onboarding'], querystring: z.object({ businessId: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const b = await inviteSlug(req);
    if (!b) throw notFound('business');
    const png = await QRCode.toBuffer(linkFor(b.slug), { type: 'png', width: 800, margin: 2, errorCorrectionLevel: 'M' });
    return reply.header('content-type', 'image/png').header('content-disposition', 'attachment; filename="invitation-qr.png"').header('cache-control', 'private, no-store').send(png);
  });

  // Eight steps, each read from the member's own records under their own access.
  app.get('/checklist', { schema: { tags: ['onboarding'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY);
      const biz = req.query.businessId; const u = a.userId;
      const r = (await t.query(`select
        (coalesce(trim(b.display_name), '') <> '' and b.primary_industry_id is not null and coalesce(trim(b.services_text), '') <> ''
          and (coalesce(trim(b.city), '') <> '' or coalesce(trim(b.service_area), '') <> '') and coalesce(trim(me.display_name), '') <> '') as profile,
        (b.logo_asset_id is not null or me.avatar_asset_id is not null) as logo,
        cardinality(b.social_links) > 0 as social,
        exists (select 1 from posts p where p.status = 'published' and (p.business_id = b.id or p.author_user_id = $2)) as post,
        exists (select 1 from industry_community_members cm where cm.user_id = $2) as community,
        exists (select 1 from event_registrations er where er.user_id = $2 and er.status in ('confirmed', 'pending_payment', 'waitlisted')) as event,
        exists (select 1 from crm_contacts c where c.business_id = b.id and c.merged_into is null) as contact,
        exists (select 1 from bring_three_invites i where i.sponsor_business_id = b.id) as invite
        from businesses b, users me where b.id = $1 and me.id = $2`, [biz, u])).rows[0];
      if (!r) throw notFound('business');
      const steps = [
        { key: 'profile', label: 'Complete your profile: business, your name, industry, services, and city or area', href: '/portal/profile', done: r.profile },
        { key: 'logo', label: 'Add a logo or photo', href: '/portal/profile', done: r.logo },
        { key: 'social', label: 'Add your social links', href: '/portal/profile', done: r.social },
        { key: 'post', label: 'Publish a post on the feed', href: '/portal/feed', done: r.post },
        { key: 'community', label: 'Join an industry community', href: '/portal/communities', done: r.community },
        { key: 'event', label: 'Sign up for an event', href: '/portal/events', done: r.event },
        { key: 'contact', label: 'Add a contact to your CRM', href: '/portal/crm', done: r.contact },
        { key: 'invite', label: 'Send a Bring Three invitation', href: '/portal/referrals?tab=three', done: r.invite },
      ];
      const done = steps.filter(s => s.done).length;
      return { done, total: steps.length, percent: Math.round((done / steps.length) * 100), steps };
    });
  });

  // The office's onboarding view (managers holding members.read with a verified sign-in). Least complete first.
  app.get('/admin', { schema: { tags: ['onboarding'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!a.mfa) throw forbidden('mfa_required', 'Verify with your authenticator app to use administrative tools.');
      if (!(await t.query(`select app.has_perm('members.read') ok`)).rows[0].ok) throw forbidden();
      const rows = (await t.query('select * from app.onboarding_overview()')).rows.map(r => {
        const steps = { profile: r.profile, logo: r.logo, social: r.social, firstPost: r.first_post, community: r.community };
        return { businessId: r.business_id, name: r.name, slug: r.slug, approvedAt: iso(r.approved_at), steps, stepsDone: Object.values(steps).filter(Boolean).length, invitedBy: r.invited_by ?? null };
      });
      rows.sort((x, y) => x.stepsDone - y.stepsDone || String(x.approvedAt ?? '').localeCompare(String(y.approvedAt ?? '')) || x.name.localeCompare(y.name));
      return { total: 5, members: rows };
    });
  });
};
