import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import QRCode from 'qrcode';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { requireBizRole, requirePerm } from '../../lib/guard.js';
import { audit } from '../../lib/audit.js';

// RR-117 (C21-0134, C21-0139; matching member app R-122). Each member's invitation link and QR code with the number of applications that
// came in through it and how many were approved; the eight-step getting started checklist worked out from the member's own records; and the
// office's onboarding view of active members, which shows only the five steps anyone on THE NET can already see.
const uuid = z.string().uuid();
const ANY = ['owner', 'manager', 'sales_rep', 'assistant', 'finance'];
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

// RR-129 (S25-0393; matching member app R-129): standard wording of the Bring Three invitation messages. Placeholders: {business} {person}
// {network} {link}. The office can replace any of them; every message must keep {link}.
export const STANDARD_INVITES = {
  emailSubject: '{person} invites you to apply to {network}',
  emailBody: 'Hi,\n\nI am a member of {network}, the Dallas–Fort Worth business network ecosystem where member businesses place each other on their platforms and in front of each other\'s audiences. I think your business would be a good fit, and I would like to invite you to apply.\n\nYou can apply through my invitation link here: {link}\n\n{person}\n{business}',
  text: 'Hi, it is {person} from {business}. I would like to invite you to apply to {network}, a Dallas–Fort Worth business network ecosystem. Apply here: {link}',
  social: '{business} is a member of {network}, where Dallas–Fort Worth businesses put each other in front of their audiences. Business owners can apply through my invitation link here: {link}',
};
const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(business|person|network|link)\}/g, (_, k: string) => v[k] ?? '');
// RR-140 (verifier note on RR-129): the text message must stay within 320 characters after the names and link are filled in. When it runs
// over, the wording before the link is shortened (ending in an ellipsis) so the link itself stays whole.
export function capText(s: string, link: string, max = 320) {
  if (s.length <= max) return s;
  const i = s.indexOf(link);
  if (i < 0) return s.slice(0, max);
  const after = s.slice(i + link.length); const room = max - link.length - after.length - 2;
  if (room < 1) return s.slice(0, max);
  return `${s.slice(0, i).slice(0, room).trimEnd()}… ${link}${after}`;
}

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
  const templates = async (t: any) => {
    const r = (await t.query('select email_subject, email_body, text_body, social_body from invitation_templates where association_id = app.cur_assoc()')).rows[0] ?? {};
    return { emailSubject: r.email_subject ?? null, emailBody: r.email_body ?? null, text: r.text_body ?? null, social: r.social_body ?? null } as Record<keyof typeof STANDARD_INVITES, string | null>;
  };

  // RR-129: the member's invitation messages, filled in with their business, their name, the network name and their own invitation link.
  app.get('/invite-messages', { schema: { tags: ['onboarding'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY);
      const b = (await t.query('select slug, display_name from businesses where id = $1', [req.query.businessId])).rows[0];
      if (!b) throw notFound('business');
      const person = (await t.query('select display_name from users where id = $1', [a.userId])).rows[0]?.display_name ?? '';
      const network = (await t.query('select name from associations where id = app.cur_assoc()')).rows[0]?.name ?? 'THE NET';
      const v = { business: b.display_name, person, network, link: linkFor(b.slug) };
      const tp = await templates(t);
      const pick = (k: keyof typeof STANDARD_INVITES) => fill(tp[k] ?? STANDARD_INVITES[k], v);
      return { link: v.link, email: { subject: pick('emailSubject'), body: pick('emailBody') }, text: capText(pick('text'), v.link), social: pick('social'), textLimit: 320,
        note: 'These open in your own email or messages app, or copy to paste in a post. THE NET sends nothing.' };
    });
  });

  // RR-129: the office's wording. A blank field goes back to the standard wording.
  app.get('/invite-templates', { schema: { tags: ['onboarding'] } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.manage');
      return { templates: await templates(t), standard: STANDARD_INVITES, placeholders: ['{business}', '{person}', '{network}', '{link}'] };
    });
  });
  const opt = (min: number, max: number) => z.string().max(max).nullable().optional().transform(x => (x == null || !x.trim() ? null : x.trim())).refine(x => x == null || x.length >= min, { message: `At least ${min} characters` });
  app.put('/invite-templates', { schema: { tags: ['onboarding'], body: z.object({ emailSubject: opt(3, 150), emailBody: opt(10, 4000), text: opt(10, 320), social: opt(10, 1000) }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    for (const k of ['emailBody', 'text', 'social'] as const) if (b[k] && !b[k]!.includes('{link}')) throw bad('link_placeholder_required', 'Each message must include {link}.');
    for (const k of ['emailSubject', 'emailBody', 'text', 'social'] as const) { const x = b[k]; if (x && /\{(?!business\}|person\}|network\}|link\})[^}]*\}/.test(x)) throw bad('unknown_placeholder', 'Use only {business}, {person}, {network} and {link}.'); }
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'association.manage');
      await t.query(`insert into invitation_templates(email_subject, email_body, text_body, social_body, updated_by) values ($1,$2,$3,$4,$5)
        on conflict (association_id) do update set email_subject = excluded.email_subject, email_body = excluded.email_body, text_body = excluded.text_body,
        social_body = excluded.social_body, updated_by = excluded.updated_by, updated_at = now()`, [b.emailSubject ?? null, b.emailBody ?? null, b.text ?? null, b.social ?? null, a.userId]);
      await audit(t, { actor: a.userId, action: 'onboarding.invite_templates', detail: { custom: Object.entries(b).filter(([, x]) => x).map(([k]) => k) } });
      return { ok: true };
    });
  });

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
