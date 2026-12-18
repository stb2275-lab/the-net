import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { requireActiveMember, requireBizRole } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import type { Tx } from '../../db.js';
import { award } from './classroom.js';

// Member network modules: one-to-ones, quote requests, jobs, discussions, the resource library, Business Wanted and bartering.
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const https = z.string().regex(/^https:\/\//).max(500);
const ANY_ROLE = ['owner', 'manager', 'sales_rep', 'assistant'];

async function leadsOf(t: Tx, b: string) { return (await t.query('select * from app.biz_leads($1) as u', [b])).rows.map(r => r.u as string); }
async function bizName(t: Tx, b: string) { return (await t.query('select display_name, slug from businesses where id = $1', [b])).rows[0] ?? { display_name: null, slug: null }; }

export const networkRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- one-to-ones
  const o2o = (r: any, viewer: 'requester' | 'partner') => ({ id: r.id, viewer, status: r.status, proposedTimes: r.proposed_times, scheduledAt: r.scheduled_at, location: r.location,
    agenda: r.agenda, myNotes: viewer === 'requester' ? r.requester_notes : r.partner_notes, createdAt: r.created_at,
    requester: { businessId: r.business_id, name: r.req_name, slug: r.req_slug }, partner: { businessId: r.partner_business_id, name: r.par_name, slug: r.par_slug } });
  const O2O = `select o.*, rb.display_name req_name, rb.slug req_slug, pb.display_name par_name, pb.slug par_slug from one_to_ones o
    join businesses rb on rb.id = o.business_id join businesses pb on pb.id = o.partner_business_id`;

  app.post('/one-to-ones', { schema: { tags: ['network'], body: z.object({ businessId: uuid, partnerBusinessId: uuid, proposedTimes: z.array(z.string().datetime({ offset: true })).min(1).max(3),
    location: z.string().max(300).optional(), agenda: z.string().max(1000).optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.businessId === b.partnerBusinessId) throw bad('same_business');
    if (b.proposedTimes.some(x => new Date(x).getTime() < Date.now())) throw bad('time_in_past', 'Proposed times must be in the future.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      const r = (await t.query(`insert into one_to_ones(business_id, requester_user_id, partner_business_id, proposed_times, location, agenda) values ($1,$2,$3,$4,$5,$6) returning id`,
        [b.businessId, a.userId, b.partnerBusinessId, b.proposedTimes, b.location ?? null, b.agenda ?? null])).rows[0];
      const me = await bizName(t, b.businessId);
      for (const u of await leadsOf(t, b.partnerBusinessId)) await notify(t, { userId: u, event: 'one_to_one.request', title: `${me.display_name} asked for a one-to-one`, link: '/portal/network?tab=meetings', dedupeKey: 'o2o:' + r.id + ':' + u });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });
  app.get('/one-to-ones', { schema: { tags: ['network'], querystring: z.object({ businessId: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, req.query.businessId, ANY_ROLE);
      const rows = (await t.query(`${O2O} where o.business_id = $1 or o.partner_business_id = $1 order by coalesce(o.scheduled_at, o.created_at) desc limit 200`, [req.query.businessId])).rows;
      return { oneToOnes: rows.map(r => o2o(r, r.business_id === req.query.businessId ? 'requester' : 'partner')) };
    });
  });
  app.post('/one-to-ones/:id', { schema: { tags: ['network'], params: z.object({ id: uuid }), body: z.object({ action: z.enum(['accept', 'decline', 'complete', 'cancel', 'notes']),
    scheduledAt: z.string().datetime({ offset: true }).optional(), notes: z.string().max(4000).optional() }) } }, async (req) => {
    req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const o = (await t.query('select * from one_to_ones where id = $1 for update', [req.params.id])).rows[0];
      if (!o) throw notFound('one-to-one');
      const isReq = (await t.query('select app.in_biz($1) as x', [o.business_id])).rows[0].x, isPar = (await t.query('select app.in_biz($1) as x', [o.partner_business_id])).rows[0].x;
      if (b.action === 'notes') {
        await t.query(`update one_to_ones set ${isReq ? 'requester_notes' : 'partner_notes'} = $2 where id = $1`, [o.id, b.notes ?? null]);
        return { ok: true };
      }
      if (b.action === 'accept' || b.action === 'decline') {
        if (!isPar) throw forbidden('partner_only', 'The member who was asked accepts or declines.');
        if (o.status !== 'requested') throw bad('not_pending');
        if (b.action === 'accept') {
          const at = b.scheduledAt ?? null;
          if (!at || !(o.proposed_times as Date[]).some(x => new Date(x).getTime() === new Date(at).getTime())) throw bad('choose_proposed_time', 'Choose one of the proposed times.');
          await t.query(`update one_to_ones set status = 'accepted', scheduled_at = $2 where id = $1`, [o.id, at]);
        } else await t.query(`update one_to_ones set status = 'declined' where id = $1`, [o.id]);
      } else if (b.action === 'complete') {
        if (o.status !== 'accepted') throw bad('not_scheduled');
        if (new Date(o.scheduled_at).getTime() > Date.now()) throw bad('not_yet', 'A one-to-one can be marked complete after its time.');
        await t.query(`update one_to_ones set status = 'completed' where id = $1`, [o.id]);
        await award(t, o.requester_user_id, 'one_to_one_completed', o.id);
      } else {
        if (!['requested', 'accepted'].includes(o.status)) throw bad('not_open');
        await t.query(`update one_to_ones set status = 'canceled' where id = $1`, [o.id]);
      }
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- quote requests
  app.post('/quotes', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['network'], body: z.object({ businessId: uuid, providerBusinessId: uuid.optional(),
    industryId: z.number().int().optional(), title: z.string().trim().min(3).max(160), details: z.string().trim().min(5).max(4000), budgetCents: z.number().int().min(0).optional(), neededBy: date.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.providerBusinessId === b.businessId) throw bad('same_business');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      if (b.providerBusinessId && !(await t.query('select app.biz_listed($1) x', [b.providerBusinessId])).rows[0].x) throw notFound('member business');
      const r = (await t.query(`insert into quote_requests(business_id, requester_user_id, provider_business_id, industry_id, title, details, budget_cents, needed_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [b.businessId, a.userId, b.providerBusinessId ?? null, b.industryId ?? null, b.title, b.details, b.budgetCents ?? null, b.neededBy ?? null])).rows[0];
      if (b.providerBusinessId) for (const u of await leadsOf(t, b.providerBusinessId))
        await notify(t, { userId: u, event: 'quote.received', title: 'A member asked you for a quote', body: b.title, link: '/portal/network?tab=quotes', dedupeKey: 'qr:' + r.id + ':' + u });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });
  app.get('/quotes', { schema: { tags: ['network'], querystring: z.object({ businessId: uuid, box: z.enum(['mine', 'incoming']).default('mine') }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requireBizRole(t, q.businessId, ANY_ROLE);
      const ind = (await t.query('select primary_industry_id from businesses where id = $1', [q.businessId])).rows[0]?.primary_industry_id ?? null;
      const mine = q.box === 'mine';
      const w = mine ? 'r.business_id = $1' : `r.business_id <> $1 and r.status = 'open' and (r.provider_business_id = $1 or (r.provider_business_id is null and (r.industry_id is null or r.industry_id = $2)))`;
      const rows = (await t.query(`select r.*, b.display_name, b.slug, (select count(*)::int from quote_responses s where s.request_id = r.id) responses,
        exists (select 1 from quote_responses s where s.request_id = r.id and s.business_id = $1) answered
        from quote_requests r join businesses b on b.id = r.business_id where ${w} order by r.created_at desc limit 200`, mine ? [q.businessId] : [q.businessId, ind])).rows;
      return { quotes: rows.map(r => ({ id: r.id, title: r.title, details: r.details, budgetCents: r.budget_cents == null ? null : Number(r.budget_cents),
        neededBy: r.needed_by, status: r.status, direct: !!r.provider_business_id, responses: r.responses, answered: r.answered, from: { businessId: r.business_id, name: r.display_name, slug: r.slug }, createdAt: r.created_at })) };
    });
  });
  app.get('/quotes/:id', { schema: { tags: ['network'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select r.*, b.display_name, b.slug from quote_requests r join businesses b on b.id = r.business_id where r.id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('quote request');
      const s = (await t.query(`select s.*, b.display_name, b.slug from quote_responses s join businesses b on b.id = s.business_id where s.request_id = $1 order by s.amount_cents`, [r.id])).rows;
      const owner = (await t.query('select app.in_biz($1) x', [r.business_id])).rows[0].x;
      return { quote: { id: r.id, title: r.title, details: r.details, budgetCents: r.budget_cents == null ? null : Number(r.budget_cents), neededBy: r.needed_by, status: r.status, owner,
        from: { businessId: r.business_id, name: r.display_name, slug: r.slug }, createdAt: r.created_at },
        responses: s.map(x => ({ id: x.id, amountCents: Number(x.amount_cents), details: x.details, validUntil: x.valid_until, status: x.status, from: { businessId: x.business_id, name: x.display_name, slug: x.slug }, createdAt: x.created_at })) };
    });
  });
  app.post('/quotes/:id/responses', { schema: { tags: ['network'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid, amountCents: z.number().int().min(0),
    details: z.string().trim().min(5).max(4000), validUntil: date.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      const r = (await t.query('select * from quote_requests where id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('quote request');
      if (r.status !== 'open') throw bad('quote_closed');
      if (r.business_id === b.businessId) throw bad('own_request');
      if (r.provider_business_id && r.provider_business_id !== b.businessId) throw forbidden();
      if ((await t.query('select 1 from quote_responses where request_id = $1 and business_id = $2', [r.id, b.businessId])).rowCount) throw bad('already_quoted');
      const s = (await t.query(`insert into quote_responses(request_id, business_id, user_id, amount_cents, details, valid_until) values ($1,$2,$3,$4,$5,$6) returning id`,
        [r.id, b.businessId, a.userId, b.amountCents, b.details, b.validUntil ?? null])).rows[0];
      for (const u of await leadsOf(t, r.business_id)) await notify(t, { userId: u, event: 'quote.received', title: 'You received a quote', body: r.title, link: '/portal/network?tab=quotes', dedupeKey: 'qs:' + s.id + ':' + u });
      return { id: s.id };
    });
    return reply.code(201).send(out);
  });
  app.post('/quotes/:id/award', { schema: { tags: ['network'], params: z.object({ id: uuid }), body: z.object({ responseId: uuid.optional(), close: z.boolean().default(false) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select * from quote_requests where id = $1 for update', [req.params.id])).rows[0];
      if (!r) throw notFound('quote request');
      await requireBizRole(t, r.business_id, ['owner', 'manager']);
      if (r.status !== 'open') throw bad('quote_closed');
      if (req.body.responseId) {
        const s = (await t.query(`update quote_responses set status = 'accepted' where id = $1 and request_id = $2 returning business_id`, [req.body.responseId, r.id])).rows[0];
        if (!s) throw notFound('quote');
        await t.query(`update quote_responses set status = 'declined' where request_id = $1 and id <> $2 and status = 'submitted'`, [r.id, req.body.responseId]);
        await t.query(`update quote_requests set status = 'awarded' where id = $1`, [r.id]);
        for (const u of await leadsOf(t, s.business_id)) await notify(t, { userId: u, event: 'quote.received', title: 'Your quote was accepted', body: r.title, link: '/portal/network?tab=quotes', dedupeKey: 'qa:' + r.id + ':' + u });
      } else if (req.body.close) await t.query(`update quote_requests set status = 'closed' where id = $1`, [r.id]);
      else throw bad('choose_quote');
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- jobs
  const jobView = (j: any) => ({ id: j.id, title: j.title, kind: j.kind, location: j.location, payText: j.pay_text, description: j.description, applyUrl: j.apply_url, applyEmail: j.apply_email,
    status: j.status, business: { id: j.business_id, name: j.display_name, slug: j.slug }, createdAt: j.created_at });
  app.get('/jobs', { schema: { tags: ['network'], querystring: z.object({ q: z.string().max(120).optional(), businessId: uuid.optional(), open: z.coerce.boolean().default(true) }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      const v: unknown[] = []; const w: string[] = [];
      if (q.open) w.push(`j.status = 'open'`);
      if (q.businessId) { v.push(q.businessId); w.push(`j.business_id = $${v.length}`); }
      if (q.q) { v.push('%' + q.q.replace(/[%_]/g, '') + '%'); w.push(`(j.title ilike $${v.length} or j.description ilike $${v.length} or b.display_name ilike $${v.length})`); }
      const rows = (await t.query(`select j.*, b.display_name, b.slug from jobs j join businesses b on b.id = j.business_id ${w.length ? 'where ' + w.join(' and ') : ''} order by j.created_at desc limit 200`, v)).rows;
      return { jobs: rows.map(jobView) };
    });
  });
  app.post('/jobs', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['network'], body: z.object({ businessId: uuid, title: z.string().trim().min(3).max(160),
    kind: z.enum(['full_time', 'part_time', 'contract', 'internship', 'apprenticeship']), location: z.string().max(160).optional(), payText: z.string().max(120).optional(),
    description: z.string().trim().min(20).max(8000), applyUrl: https.optional(), applyEmail: z.string().email().optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (!b.applyUrl && !b.applyEmail) throw bad('apply_method_required', 'Give an application link or email.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ['owner', 'manager']);
      return (await t.query(`insert into jobs(business_id, user_id, title, kind, location, pay_text, description, apply_url, apply_email) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [b.businessId, a.userId, b.title, b.kind, b.location ?? null, b.payText ?? null, b.description, b.applyUrl ?? null, b.applyEmail ?? null])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.post('/jobs/:id/status', { schema: { tags: ['network'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['open', 'filled', 'closed']) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('update jobs set status = $2 where id = $1 and app.biz_manage(business_id) returning id', [req.params.id, req.body.status]);
      if (!r.rowCount) throw notFound('job');
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- discussions
  const CATS = ['general', 'referrals', 'marketing', 'finance', 'operations', 'hiring', 'technology', 'legal', 'events', 'wins'] as const;
  app.get('/discussions', { schema: { tags: ['network'], querystring: z.object({ category: z.enum(CATS).optional(), q: z.string().max(120).optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      // RR-98: community forum topics stay in their community; removed topics are not listed.
      const v: unknown[] = []; const w: string[] = ['d.community_id is null', 'd.removed_at is null'];
      if (q.category) { v.push(q.category); w.push(`d.category = $${v.length}`); }
      if (q.q) { v.push('%' + q.q.replace(/[%_]/g, '') + '%'); w.push(`(d.title ilike $${v.length} or d.body ilike $${v.length})`); }
      const rows = (await t.query(`select d.*, p.display_name author, (select count(*)::int from discussion_replies r where r.discussion_id = d.id) replies
        from discussions d join public_people p on p.id = d.author_user_id where ${w.join(' and ')} order by coalesce(d.last_reply_at, d.created_at) desc limit 200`, v)).rows;
      return { discussions: rows.map(d => ({ id: d.id, category: d.category, title: d.title, body: d.body, author: d.author, replies: d.replies, locked: d.locked, lastReplyAt: d.last_reply_at, createdAt: d.created_at })) };
    });
  });
  app.post('/discussions', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['network'], body: z.object({ category: z.enum(CATS), title: z.string().trim().min(3).max(160),
    body: z.string().trim().min(5).max(8000), businessId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (b.businessId) await requireBizRole(t, b.businessId, ANY_ROLE);
      return (await t.query(`insert into discussions(category, title, body, author_user_id, business_id) values ($1,$2,$3,$4,$5) returning id`, [b.category, b.title, b.body, a.userId, b.businessId ?? null])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/discussions/:id', { schema: { tags: ['network'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const d = (await t.query(`select d.*, p.display_name author, c.slug community_slug from discussions d join public_people p on p.id = d.author_user_id
        left join industry_communities c on c.id = d.community_id where d.id = $1 and d.removed_at is null and (d.community_id is null or app.community_visible(d.community_id))`, [req.params.id])).rows[0];
      if (!d) throw notFound('discussion');
      const r = (await t.query('select r.*, p.display_name author from discussion_replies r join public_people p on p.id = r.author_user_id where r.discussion_id = $1 and r.removed_at is null order by r.created_at', [d.id])).rows;
      return { discussion: { id: d.id, category: d.category, title: d.title, body: d.body, author: d.author, locked: d.locked, createdAt: d.created_at, community: d.community_slug ?? null },
        replies: r.map(x => ({ id: x.id, body: x.body, author: x.author, createdAt: x.created_at })) };
    });
  });
  app.post('/discussions/:id/replies', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } }, schema: { tags: ['network'], params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(4000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const d = (await t.query('select * from discussions where id = $1 and removed_at is null', [req.params.id])).rows[0];
      if (!d) throw notFound('discussion');
      if (d.locked) throw bad('discussion_locked');
      if (d.community_id && !(await t.query('select app.community_member($1) ok', [d.community_id])).rows[0].ok) throw forbidden('community_members_only', 'Join the community to reply.');
      const r = (await t.query('insert into discussion_replies(discussion_id, author_user_id, body) values ($1,$2,$3) returning id', [d.id, a.userId, req.body.body])).rows[0];
      await t.query('update discussions set last_reply_at = now() where id = $1', [d.id]);
      if (d.author_user_id !== a.userId) await award(t, a.userId, 'discussion_reply', r.id);
      if (d.author_user_id !== a.userId) await notify(t, { userId: d.author_user_id, event: 'discussion.reply', title: 'New reply to your discussion', body: d.title, link: d.community_id ? `/portal/communities/${d.community_id}?topic=${d.id}` : '/portal/network?tab=discussions', dedupeKey: 'dr:' + r.id });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });

  // ---------------------------------------------------------------- resource library
  // Each resource carries its source, owner, usage rights, version and the date it is due for review (MBP 23).
  const RIGHTS = ['member_use', 'internal_only', 'public_domain', 'licensed', 'permission_on_file'] as const;
  const resView = (r: any, uid: string) => ({ id: r.id, title: r.title, kind: r.kind, category: r.category, url: r.url, description: r.description, addedBy: r.added_by,
    source: r.source_name, owner: { id: r.owner_user_id, name: r.owner_name }, usageRights: r.usage_rights, version: r.version,
    reviewOn: r.review_on ? (r.review_on instanceof Date ? r.review_on.toISOString().slice(0, 10) : String(r.review_on)) : null,
    reviewDue: !!r.review_due, mine: r.user_id === uid || r.owner_user_id === uid, createdAt: r.created_at, updatedAt: r.updated_at });
  app.get('/resources', { schema: { tags: ['network'], querystring: z.object({ category: z.string().max(60).optional(), reviewDue: z.coerce.boolean().optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const rows = (await t.query(`select r.*, p.display_name added_by, o.display_name owner_name, (r.review_on is not null and r.review_on <= (now() at time zone 'America/Chicago')::date) review_due
        from resources r join public_people p on p.id = r.user_id left join public_people o on o.id = r.owner_user_id
        where r.community_id is null and ($1::text is null or r.category = $1) and (not coalesce($2, false) or (r.review_on is not null and r.review_on <= (now() at time zone 'America/Chicago')::date))
        order by r.category, r.title limit 500`, [req.query.category ?? null, req.query.reviewDue ?? null])).rows;
      return { resources: rows.map(r => resView(r, a.userId)) };
    });
  });
  const resBody = z.object({ title: z.string().trim().min(3).max(160), kind: z.enum(['guide', 'template', 'checklist', 'video', 'tool', 'article', 'official_source']),
    category: z.string().trim().min(2).max(60), url: https, description: z.string().max(2000).optional(), source: z.string().trim().min(2).max(200),
    usageRights: z.enum(RIGHTS), version: z.string().trim().min(1).max(40).optional(), reviewOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
  app.post('/resources', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, schema: { tags: ['network'], body: resBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      return (await t.query(`insert into resources(user_id, owner_user_id, title, kind, category, url, description, source_name, usage_rights, version, review_on)
        values ($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`, [a.userId, b.title, b.kind, b.category, b.url, b.description ?? null, b.source, b.usageRights, b.version ?? null, b.reviewOn])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.patch('/resources/:id', { schema: { tags: ['network'], params: z.object({ id: uuid }), body: resBody.partial() } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update resources set title = coalesce($2, title), kind = coalesce($3, kind), category = coalesce($4, category), url = coalesce($5, url),
        description = coalesce($6, description), source_name = coalesce($7, source_name), usage_rights = coalesce($8, usage_rights), version = coalesce($9, version),
        review_on = coalesce($10::date, review_on), updated_at = now() where id = $1 returning id`,
        [req.params.id, b.title ?? null, b.kind ?? null, b.category ?? null, b.url ?? null, b.description ?? null, b.source ?? null, b.usageRights ?? null, b.version ?? null, b.reviewOn ?? null]);
      if (!r.rowCount) throw notFound('resource');
      await audit(t, { actor: a.userId, action: 'resource.update', targetType: 'resource', targetId: req.params.id, detail: b });
      return { ok: true };
    });
  });
  app.delete('/resources/:id', { schema: { tags: ['network'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('delete from resources where id = $1', [req.params.id])).rowCount) throw notFound('resource');
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- Business Wanted and bartering
  const exView = (p: any) => ({ id: p.id, kind: p.kind, title: p.title, details: p.details, offering: p.offering, seeking: p.seeking,
    estimatedValueCents: p.estimated_value_cents == null ? null : Number(p.estimated_value_cents), status: p.status, responses: p.responses ?? 0,
    business: { id: p.business_id, name: p.display_name, slug: p.slug }, createdAt: p.created_at });
  app.get('/exchange', { schema: { tags: ['network'], querystring: z.object({ kind: z.enum(['wanted', 'barter']).optional(), businessId: uuid.optional() }) } }, async (req) => {
    req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      const rows = (await t.query(`select p.*, b.display_name, b.slug, (select count(*)::int from exchange_responses r where r.post_id = p.id) responses from exchange_posts p join businesses b on b.id = p.business_id
        where ($1::text is null or p.kind = $1) and ($2::uuid is null or p.business_id = $2) and (p.status = 'open' or $2::uuid is not null) order by p.created_at desc limit 300`, [q.kind ?? null, q.businessId ?? null])).rows;
      return { posts: rows.map(exView) };
    });
  });
  app.post('/exchange', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, schema: { tags: ['network'], body: z.object({ businessId: uuid, kind: z.enum(['wanted', 'barter']),
    title: z.string().trim().min(3).max(160), details: z.string().trim().min(5).max(4000), offering: z.string().max(1000).optional(), seeking: z.string().max(1000).optional(),
    estimatedValueCents: z.number().int().min(0).optional(), industryId: z.number().int().optional() }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.kind === 'barter' && (!b.offering || !b.seeking)) throw bad('barter_terms', 'Say what you offer and what you want in return.');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ['owner', 'manager']);
      return (await t.query(`insert into exchange_posts(business_id, user_id, kind, title, details, offering, seeking, estimated_value_cents, industry_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [b.businessId, a.userId, b.kind, b.title, b.details, b.offering ?? null, b.seeking ?? null, b.estimatedValueCents ?? null, b.industryId ?? null])).rows[0];
    });
    return reply.code(201).send(out);
  });
  app.get('/exchange/:id', { schema: { tags: ['network'], params: z.object({ id: uuid }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query('select p.*, b.display_name, b.slug from exchange_posts p join businesses b on b.id = p.business_id where p.id = $1', [req.params.id])).rows[0];
      if (!p) throw notFound('post');
      const owner = (await t.query('select app.in_biz($1) x', [p.business_id])).rows[0].x;
      const r = (await t.query('select r.*, b.display_name, b.slug from exchange_responses r join businesses b on b.id = r.business_id where r.post_id = $1 order by r.created_at', [p.id])).rows;
      return { post: { ...exView(p), owner }, responses: r.map(x => ({ id: x.id, message: x.message, status: x.status, business: { id: x.business_id, name: x.display_name, slug: x.slug }, createdAt: x.created_at })) };
    });
  });
  app.post('/exchange/:id/responses', { schema: { tags: ['network'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid, message: z.string().trim().min(5).max(2000) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t); await requireBizRole(t, b.businessId, ANY_ROLE);
      const p = (await t.query('select * from exchange_posts where id = $1', [req.params.id])).rows[0];
      if (!p) throw notFound('post');
      if (p.status !== 'open') throw bad('post_closed');
      if (p.business_id === b.businessId) throw bad('own_post');
      if ((await t.query('select 1 from exchange_responses where post_id = $1 and business_id = $2', [p.id, b.businessId])).rowCount) throw bad('already_responded');
      const r = (await t.query('insert into exchange_responses(post_id, business_id, user_id, message) values ($1,$2,$3,$4) returning id', [p.id, b.businessId, a.userId, b.message])).rows[0];
      for (const u of await leadsOf(t, p.business_id)) await notify(t, { userId: u, event: 'exchange.response', title: `A member answered your ${p.kind === 'barter' ? 'barter offer' : 'wanted post'}`, body: p.title, link: `/portal/network?tab=${p.kind === 'barter' ? 'barter' : 'wanted'}`, dedupeKey: 'exr:' + r.id + ':' + u });
      return { id: r.id };
    });
    return reply.code(201).send(out);
  });
  app.post('/exchange/:id/responses/:rid', { schema: { tags: ['network'], params: z.object({ id: uuid, rid: uuid }), body: z.object({ decision: z.enum(['accepted', 'declined']) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query('select * from exchange_posts where id = $1 for update', [req.params.id])).rows[0];
      if (!p) throw notFound('post');
      await requireBizRole(t, p.business_id, ['owner', 'manager']);
      const r = (await t.query(`update exchange_responses set status = $3 where id = $1 and post_id = $2 and status = 'sent' returning business_id`, [req.params.rid, p.id, req.body.decision])).rows[0];
      if (!r) throw notFound('response');
      if (req.body.decision === 'accepted') await t.query(`update exchange_posts set status = 'matched' where id = $1`, [p.id]);
      for (const u of await leadsOf(t, r.business_id)) await notify(t, { userId: u, event: 'exchange.response', title: `Your response was ${req.body.decision}`, body: p.title, link: `/portal/network?tab=${p.kind === 'barter' ? 'barter' : 'wanted'}`, dedupeKey: `exd:${req.params.rid}:${u}` });
      return { ok: true };
    });
  });
  app.post('/exchange/:id/status', { schema: { tags: ['network'], params: z.object({ id: uuid }), body: z.object({ status: z.enum(['open', 'matched', 'closed']) }) } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query('update exchange_posts set status = $2 where id = $1 and app.biz_manage(business_id) returning id', [req.params.id, req.body.status]);
      if (!r.rowCount) throw notFound('post');
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- message a member business
  // Starts (or reopens) a direct conversation with the business owner without exposing the owner's account id.
  app.post('/message-business', { schema: { tags: ['network'], body: z.object({ businessId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const listed = (await t.query('select app.biz_listed($1) x', [req.body.businessId])).rows[0].x;
      const lead = listed ? (await leadsOf(t, req.body.businessId))[0] : undefined;
      if (!lead) throw notFound('member business');
      const owner = { user_id: lead };
      if (owner.user_id === a.userId) throw bad('own_business');
      if ((await t.query('select app.blocked_between($1,$2) as b', [a.userId, owner.user_id])).rows[0].b) throw forbidden('blocked', 'You cannot message this member.');
      const key = [a.userId, owner.user_id].sort().join(':');
      const ex = (await t.query('select id from conversations where direct_key = $1', [key])).rows[0];
      if (ex) { await t.query('update conversation_members set left_at = null where conversation_id = $1 and user_id = $2', [ex.id, a.userId]); return { id: ex.id }; }
      const c = (await t.query(`insert into conversations(kind, direct_key, created_by) values ('direct',$1,$2) returning id`, [key, a.userId])).rows[0];
      await t.query(`insert into conversation_members(conversation_id, user_id, role) values ($1,$2,'owner'),($1,$3,'member')`, [c.id, a.userId, owner.user_id]);
      return { id: c.id };
    });
  });
};
