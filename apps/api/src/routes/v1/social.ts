import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { fullAccess, VISITOR_PREVIEW } from '../../lib/access.js';
import { requireActiveMember, requirePerm } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { notifyChange } from '../../lib/realtime.js';
import type { Tx } from '../../db.js';
import { award } from './classroom.js';
import { screenText, holdForReview } from '../../lib/prohibited.js';

const uuid = z.string().uuid();
export const POST_KINDS = ['announcement', 'text', 'photo', 'video', 'product_demo', 'success_story', 'promotion', 'education', 'opportunity', 'collaboration',
  'referral_request', 'job', 'community', 'poll', 'event', 'intro_video', 'question'] as const;
const FILTERS = ['all', 'following', 'local', 'industry', 'opportunities', 'events', 'products', 'spotlights', 'stories', 'questions', 'trending', 'newest'] as const;
// RR-142 (C21-0029): a question counts as answered only while its marked answer is a published comment.
// RR-143 (C21-0033): a pin shows until the end of its last day in Central time.
const PIN_LIVE = `p.pinned_at is not null and (p.pin_until is null or p.pin_until >= (now() at time zone 'America/Chicago')::date)`;
const MAX_PINS = 3;
const ANSWERED_SQL = `exists (select 1 from comments ac where ac.id = p.answer_comment_id and ac.status = 'published')`;

export function parseHashtags(body: string) {
  return [...new Set([...body.matchAll(/(?:^|\s)#([\p{L}\p{N}_]{1,60})/gu)].map(m => m[1]!.toLowerCase()))].filter(t => /^[a-z0-9_áéíóúñü]{1,60}$/.test(t)).slice(0, 20);
}
export function parseBusinessMentions(body: string) {
  return [...new Set([...body.matchAll(/(?:^|\s)@([a-z0-9]+(?:-[a-z0-9]+)*)/g)].map(m => m[1]!))].slice(0, 20);
}

/**
 * Transparent feed ranking, documented for members in docs/feed-ranking.md:
 *   score = (1 + ln(1 + reactions + 2*comments + 3*reposts)) * relevance / (hours_since_published + 2)^1.2
 *   relevance = 1.5 if the viewer follows the author or the business, times 1.2 for the viewer's industry, times 1.2 for the viewer's city.
 * Sponsorship never changes the score. Sponsored posts carry their label wherever they appear.
 */
export const RANK_SQL = `((1 + ln(1 + coalesce(ps.reactions,0) + 2*coalesce(ps.comments,0) + 3*coalesce(ps.reposts,0)))
  * (case when f.follower_id is not null then 1.5 else 1 end) * (case when vb.industry_id is not null and p.industry_id = vb.industry_id then 1.2 else 1 end)
  * (case when vb.city is not null and p.city ilike vb.city then 1.2 else 1 end)
  / power(extract(epoch from (now() - p.published_at)) / 3600 + 2, 1.2))`;

async function postView(t: Tx, rows: any[], viewer: string | null) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const media = (await t.query('select post_id, asset_id from post_media where post_id = any($1) order by sort', [ids])).rows;
  const tags = (await t.query('select post_id, tag from post_hashtags where post_id = any($1)', [ids])).rows;
  // RR-62: totals through app.poll_totals, since row security shows a reader only their own ballot.
  const polls = (await t.query(`select o.post_id, o.id, o.label, coalesce(pt.votes, 0) as votes from poll_options o left join app.poll_totals($1) pt on pt.option_id = o.id where o.post_id = any($1) order by o.sort`, [ids])).rows;
  const mine = viewer ? (await t.query('select post_id, kind from reactions where user_id = $1 and post_id = any($2)', [viewer, ids])).rows : [];
  const saved = viewer ? (await t.query('select post_id from saved_posts where user_id = $1 and post_id = any($2)', [viewer, ids])).rows : [];
  const voted = viewer ? (await t.query('select post_id, option_id from poll_votes where user_id = $1 and post_id = any($2)', [viewer, ids])).rows : [];
  const qids = rows.filter(r => r.kind === 'question').map(r => r.id);
  const qa = qids.length ? (await t.query(`select q.id, (select count(*)::int from comments c where c.post_id = q.id and c.parent_id is null and c.status = 'published') answers,
      a.id answer_id, a.author_user_id answer_by, u.display_name answer_by_name, q.answered_at
    from posts q left join comments a on a.id = q.answer_comment_id and a.status = 'published' left join public_people u on u.id = a.author_user_id where q.id = any($1)`, [qids])).rows : [];
  return rows.map(p => ({
    id: p.id, kind: p.kind, body: p.body, locale: p.locale, visibility: p.visibility, status: p.status, publishedAt: p.published_at, editedAt: p.edited_at, scheduledAt: p.scheduled_at,
    author: { id: p.author_user_id, name: p.author_name, headline: p.author_headline, avatarAssetId: p.author_avatar },
    business: p.business_id ? { id: p.business_id, name: p.business_name, slug: p.business_slug } : null,
    category: p.category_id ? { id: p.category_id, key: p.category_key, name: p.category_en, nameEs: p.category_es } : null,
    repostOf: p.repost_of, quoteOf: p.quote_of, eventId: p.event_id, listingId: p.listing_id, linkUrl: p.link_url,
    sponsored: p.sponsor_campaign_id ? { label: p.sponsored_label, campaignId: p.sponsor_campaign_id } : null,
    counts: { reactions: p.reactions ?? 0, comments: p.comments ?? 0, reposts: p.reposts ?? 0 },
    mediaAssetIds: media.filter(m => m.post_id === p.id).map(m => m.asset_id),
    hashtags: tags.filter(x => x.post_id === p.id).map(x => x.tag),
    poll: polls.some(o => o.post_id === p.id) ? { options: polls.filter(o => o.post_id === p.id).map(o => ({ id: o.id, label: o.label, votes: o.votes })), myVote: voted.find(v => v.post_id === p.id)?.option_id ?? null } : null,
    myReaction: mine.find(m => m.post_id === p.id)?.kind ?? null, saved: saved.some(s => s.post_id === p.id),
    permalink: `/social/p/${p.id}`,
    pinned: p.pinned_at && (!p.pin_until || String(p.pin_until_text) >= centralDay()) ? { at: p.pinned_at, until: p.pin_until_text ?? null } : null,
    question: p.kind === 'question' ? (() => { const q = qa.find(x => x.id === p.id);
      return { answered: !!q?.answer_id, statusLabel: q?.answer_id ? 'Answered' : 'Waiting for an answer', answers: q?.answers ?? 0, answerId: q?.answer_id ?? null,
        answerBy: q?.answer_id ? { id: q.answer_by, name: q.answer_by_name } : null, answeredAt: q?.answer_id ? q.answered_at : null }; })() : null,
  }));
}

const centralDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const BASE = `select p.*, to_char(p.pin_until, 'YYYY-MM-DD') as pin_until_text, pcat.key as category_key, pcat.name_en as category_en, pcat.name_es as category_es, u.display_name as author_name, u.headline as author_headline, u.avatar_asset_id as author_avatar, b.display_name as business_name, case when app.biz_listed(b.id) then b.slug end as business_slug,
  ps.reactions, ps.comments, ps.reposts from posts p join public_people u on u.id = p.author_user_id left join businesses b on b.id = p.business_id left join post_stats ps on ps.post_id = p.id
  left join post_categories pcat on pcat.id = p.category_id`;

const HELD = 'Held for review: prohibited terms';
/** Notifies the author that a post or comment is waiting for a moderator. */
async function tellHeld(t: Tx, author: string, kind: 'post' | 'comment', id: string) {
  await notify(t, { userId: author, event: 'moderation.decision', title: `Your ${kind} is waiting for review`, body: 'It contains words a moderator reviews before it appears. You will be told when it is reviewed.', dedupeKey: `held:${kind}:${id}` });
}
export const socialRoutes: FastifyPluginAsyncZod = async (app) => {
  const postBody = z.object({
    kind: z.enum(POST_KINDS), body: z.string().max(5000).default(''), locale: z.enum(['en', 'es']).default('en'), visibility: z.enum(['public', 'members']).default('members'),
    businessId: uuid.nullable().default(null), mediaAssetIds: z.array(uuid).max(10).default([]), pollOptions: z.array(z.string().min(1).max(120)).min(2).max(6).optional(),
    mentionUserIds: z.array(uuid).max(20).default([]), linkUrl: z.string().regex(/^https:\/\//).max(500).optional(), listingId: uuid.optional(), eventId: uuid.optional(),
    quoteOf: uuid.optional(), action: z.enum(['draft', 'publish', 'schedule']).default('publish'), scheduledAt: z.string().datetime().optional(),
    categoryId: uuid.nullable().optional(),
  });

  async function checkCategory(t: Tx, id: string | null | undefined) {
    if (!id) return null;
    const ok = (await t.query('select 1 from post_categories where id = $1 and archived_at is null', [id])).rowCount;
    if (!ok) throw bad('category_not_found', 'Choose one of the community categories.');
    return id;
  }

  async function writeChildren(t: Tx, id: string, b: z.infer<typeof postBody>, author: string, isNew: boolean) {
    await t.query('delete from post_media where post_id = $1', [id]);
    for (const [i, m] of b.mediaAssetIds.entries()) {
      const ok = (await t.query('select 1 from media_assets where id = $1 and (uploaded_by = $2 or (business_id is not null and app.in_biz(business_id)))', [m, author])).rowCount;
      if (!ok) throw bad('media_not_yours');
      await t.query('insert into post_media(post_id, asset_id, sort) values ($1,$2,$3)', [id, m, i]);
    }
    await t.query('delete from post_hashtags where post_id = $1', [id]);
    for (const tag of parseHashtags(b.body)) await t.query('insert into post_hashtags(post_id, tag) values ($1,$2) on conflict do nothing', [id, tag]);
    await t.query('delete from post_mentions where post_id = $1', [id]);
    const slugs = parseBusinessMentions(b.body);
    const bizIds = slugs.length ? (await t.query('select id from businesses where slug = any($1) and app.biz_listed(id)', [slugs])).rows.map(r => r.id) : [];
    for (const bid of bizIds) await t.query('insert into post_mentions(post_id, business_id) values ($1,$2) on conflict do nothing', [id, bid]);
    for (const uid of b.mentionUserIds) await t.query('insert into post_mentions(post_id, user_id) select $1, id from public_people where id = $2 on conflict do nothing', [id, uid]);
    if (isNew && b.kind === 'poll') {
      if (!b.pollOptions) throw bad('poll_needs_options');
      for (const [i, o] of b.pollOptions.entries()) await t.query('insert into poll_options(post_id, label, sort) values ($1,$2,$3)', [id, o, i]);
    }
    return { bizIds };
  }

  async function onPublished(t: Tx, id: string, author: string, b: { body: string; mentionUserIds: string[] }, bizIds: string[]) {
    const authorName = (await t.query('select display_name from users where id = $1', [author])).rows[0]?.display_name ?? 'A member';
    for (const uid of b.mentionUserIds) if (uid !== author) await notify(t, { userId: uid, event: 'post.mention', title: `${authorName} mentioned you in a post`, link: `/social/p/${id}`, dedupeKey: `mention:${id}:${uid}` });
    if (bizIds.length) {
      const owners = (await t.query(`select distinct user_id from business_members where business_id = any($1) and status = 'active' and role in ('owner','manager')`, [bizIds])).rows;
      for (const o of owners) if (o.user_id !== author) await notify(t, { userId: o.user_id, event: 'post.mention', title: `${authorName} mentioned your business`, link: `/social/p/${id}`, dedupeKey: `bizmention:${id}:${o.user_id}` });
    }
    await notifyChange(t, 'post', id, { public: true });
  }

  app.post('/posts', { schema: { tags: ['social'], body: postBody } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    if (b.action === 'schedule' && (!b.scheduledAt || new Date(b.scheduledAt) <= new Date())) throw bad('schedule_in_future', 'Choose a future time to schedule this post.');
    if (b.kind === 'poll' && !b.pollOptions) throw bad('poll_needs_options');
    if (['photo', 'video', 'intro_video', 'product_demo'].includes(b.kind) && !b.mediaAssetIds.length) throw bad('media_required', 'Add a photo or video for this kind of post.');
    if (!b.body.trim() && !b.mediaAssetIds.length && !b.quoteOf) throw bad('empty_post');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (b.visibility === 'public' && b.action === 'publish' && (await t.query(`select app.control('publishing.public_paused') as p`)).rows[0].p) throw bad('public_publishing_paused');
      const biz = b.businessId ? (await t.query('select primary_industry_id, city from businesses where id = $1 and app.in_biz(id)', [b.businessId])).rows[0] : null;
      if (b.businessId && !biz) throw forbidden();
      const status = b.action === 'publish' ? 'published' : b.action === 'schedule' ? 'scheduled' : 'draft';
      const held = await screenText(t, [b.body, ...(b.pollOptions ?? [])].join(' '));
      const categoryId = await checkCategory(t, b.categoryId);
      const r = await t.query(`insert into posts(author_user_id, business_id, kind, body, locale, visibility, status, scheduled_at, published_at, quote_of, event_id, listing_id, link_url, industry_id, city, category_id)
        values ($1,$2,$3,$4,$5,$6,$7,$8, case when $7 = 'published' then now() end, $9,$10,$11,$12,$13,$14,$15) returning id`,
        [a.userId, b.businessId, b.kind, b.body, b.locale, b.visibility, status, b.scheduledAt ?? null, b.quoteOf ?? null, b.eventId ?? null, b.listingId ?? null, b.linkUrl ?? null, biz?.primary_industry_id ?? null, biz?.city ?? null, categoryId]);
      const id = r.rows[0].id as string;
      const { bizIds } = await writeChildren(t, id, b, a.userId, true);
      if (held && status !== 'draft') {
        await t.query(`update posts set status = 'removed', removed_reason = $2, published_at = coalesce(published_at, now()), scheduled_at = null where id = $1`, [id, HELD]);
        await holdForReview(t, a.userId, 'post', id, held); await tellHeld(t, a.userId, 'post', id);
        return { id, status: 'held_for_review' };
      }
      if (status === 'published') await onPublished(t, id, a.userId, b, bizIds);
      return { id, status };
    });
    return reply.code(201).send(out);
  });

  // RR-70: an edit that leaves out media or member mentions keeps the ones the post already has, so an editor that changes only the text loses nothing.
  app.put('/posts/:id', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: postBody.omit({ kind: true, pollOptions: true, quoteOf: true })
    .extend({ mediaAssetIds: z.array(uuid).max(10).optional(), mentionUserIds: z.array(uuid).max(20).optional(),
      linkUrl: z.string().regex(/^https:\/\//).max(500).nullable().optional(), listingId: uuid.nullable().optional(), eventId: uuid.nullable().optional() }) } }, async (req) => {
    const a = req.requireUser(); const raw = req.body;
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query('select * from posts where id = $1 and author_user_id = $2 for update', [req.params.id, a.userId])).rows[0];
      if (!p) throw notFound('post');
      const b = { ...raw,
        mediaAssetIds: raw.mediaAssetIds ?? (await t.query('select asset_id from post_media where post_id = $1 order by sort', [p.id])).rows.map(r => r.asset_id as string),
        mentionUserIds: raw.mentionUserIds ?? (await t.query('select user_id from post_mentions where post_id = $1 and user_id is not null', [p.id])).rows.map(r => r.user_id as string) };
      if (['removed', 'deleted'].includes(p.status)) throw bad('post_not_editable');
      let status = p.status;
      if (p.status !== 'published') status = b.action === 'publish' ? 'published' : b.action === 'schedule' ? 'scheduled' : 'draft';
      if (status === 'scheduled' && (!b.scheduledAt || new Date(b.scheduledAt) <= new Date())) throw bad('schedule_in_future');
      const held = await screenText(t, b.body);
      const categoryId = b.categoryId === undefined ? p.category_id : await checkCategory(t, b.categoryId);
      await t.query(`update posts set body = $2, locale = $3, visibility = $4, link_url = $5, listing_id = $6, event_id = $7, status = $8, scheduled_at = $9,
        published_at = case when $8 = 'published' then coalesce(published_at, now()) else null end, edited_at = case when status = 'published' then now() else edited_at end, category_id = $10 where id = $1`,
        // Fields left out of the edit keep their saved values; send null to clear one.
        [p.id, b.body, b.locale, b.visibility, b.linkUrl === undefined ? p.link_url : b.linkUrl, b.listingId === undefined ? p.listing_id : b.listingId, b.eventId === undefined ? p.event_id : b.eventId, status, status === 'scheduled' ? b.scheduledAt : null, categoryId]);
      const { bizIds } = await writeChildren(t, p.id, { ...b, kind: p.kind, quoteOf: undefined, pollOptions: undefined, linkUrl: b.linkUrl ?? undefined, listingId: b.listingId ?? undefined, eventId: b.eventId ?? undefined }, a.userId, false);
      if (held && status !== 'draft') {
        await t.query(`update posts set status = 'removed', removed_reason = $2, published_at = coalesce(published_at, now()), scheduled_at = null where id = $1`, [p.id, HELD]);
        await holdForReview(t, a.userId, 'post', p.id, held); await tellHeld(t, a.userId, 'post', p.id);
        await notifyChange(t, 'post', p.id, { public: true });
        return { ok: true, status: 'held_for_review' };
      }
      if (status === 'published' && p.status !== 'published') await onPublished(t, p.id, a.userId, b, bizIds);
      else await notifyChange(t, 'post', p.id, { public: true });
      return { ok: true, status };
    });
  });

  app.delete('/posts/:id', { schema: { tags: ['social'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update posts set status = 'deleted', deleted_at = now() where id = $1 and author_user_id = $2 and status <> 'deleted' returning id`, [req.params.id, a.userId]);
      if (!r.rowCount) throw notFound('post');
      await audit(t, { actor: a.userId, action: 'post.delete', targetType: 'post', targetId: req.params.id });
      await notifyChange(t, 'post', req.params.id, { public: true });
      return { ok: true };
    });
  });

  app.post('/posts/:id/repost', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ businessId: uuid.nullable().default(null) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const src = (await t.query(`select id, visibility, author_user_id from posts where id = $1 and status = 'published'`, [req.params.id])).rows[0];
      if (!src) throw notFound('post');
      const dup = (await t.query(`select id from posts where repost_of = $1 and author_user_id = $2 and status = 'published'`, [src.id, a.userId])).rows[0];
      if (dup) return { id: dup.id, status: 'published' };
      const r = await t.query(`insert into posts(author_user_id, business_id, kind, visibility, status, published_at, repost_of) values ($1,$2,'repost',$3,'published',now(),$4) returning id`,
        [a.userId, req.body.businessId, src.visibility, src.id]);
      await notifyChange(t, 'post', r.rows[0].id, { public: true });
      return { id: r.rows[0].id, status: 'published' };
    });
    return reply.code(201).send(out);
  });

  // Feed. order=ranked uses the documented formula above; order=chronological is newest first with no ranking.
  app.get('/feed', { schema: { tags: ['social'], querystring: z.object({ filter: z.enum(FILTERS).default('all'), order: z.enum(['ranked', 'chronological']).default('chronological'),
    hashtag: z.string().max(60).optional(), category: z.string().max(60).optional(), q: z.string().max(120).optional(), businessId: uuid.optional(), authorId: uuid.optional(), industryId: z.coerce.number().int().optional(),
    city: z.string().max(80).optional(), before: z.string().datetime().optional(), answered: z.enum(['all', 'waiting', 'answered']).default('all'), limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).max(1000).default(0) }) } }, async (req) => {
    const q = req.query; const viewer = req.auth?.userId ?? null;
    return app.db.tx(req.ctx(), async t => {
      const vb = viewer ? (await t.query(`select b.primary_industry_id as industry_id, b.city from business_members bm join businesses b on b.id = bm.business_id where bm.user_id = $1 and bm.status = 'active' limit 1`, [viewer])).rows[0] : null;
      const v: unknown[] = [viewer, vb?.industry_id ?? null, vb?.city ?? null];
      const w = [`p.status = 'published'`, `p.kind <> 'repost' or $1::uuid is not null`];
      if (viewer) w.push(`not exists (select 1 from mutes m where m.user_id = $1 and ((m.target_type = 'user' and m.target_key = p.author_user_id::text) or (m.target_type = 'business' and m.target_key = p.business_id::text)
        or (m.target_type = 'hashtag' and exists (select 1 from post_hashtags h where h.post_id = p.id and h.tag = m.target_key))))`);
      const kinds = (k: string[]) => { v.push(k); w.push(`p.kind = any($${v.length})`); };
      switch (q.filter) {
        case 'following': if (!viewer) throw forbidden('sign_in_required'); w.push(`f.follower_id is not null`); break;
        case 'local': { const c = q.city ?? vb?.city; if (!c) throw bad('city_required', 'Add a city to your business profile or choose one to see local posts.'); v.push(c); w.push(`p.city ilike $${v.length}`); break; }
        case 'industry': { const i = q.industryId ?? vb?.industry_id; if (!i) throw bad('industry_required'); v.push(i); w.push(`p.industry_id = $${v.length}`); break; }
        case 'opportunities': kinds(['opportunity', 'collaboration', 'referral_request', 'job']); break;
        case 'events': kinds(['event']); break;
        case 'products': kinds(['product_demo', 'promotion']); break;
        case 'spotlights': kinds(['spotlight']); break;
        case 'stories': kinds(['success_story']); break; // RR-122 (S25-0778): members' success story posts, for the homepage.
        case 'questions': kinds(['question']); if (q.answered !== 'all') w.push(q.answered === 'answered' ? ANSWERED_SQL : `not ${ANSWERED_SQL}`); break;
        case 'trending': w.push(`p.published_at > now() - interval '72 hours'`); break;
      }
      if (q.hashtag) { v.push(q.hashtag.toLowerCase().replace(/^#/, '')); w.push(`exists (select 1 from post_hashtags h where h.post_id = p.id and h.tag = $${v.length})`); }
      if (q.category) { v.push(q.category); w.push(`exists (select 1 from post_categories pc where pc.id = p.category_id and (pc.key = $${v.length} or pc.id::text = $${v.length}))`); }
      if (q.q) { v.push(q.q); w.push(`(p.search @@ websearch_to_tsquery('simple', $${v.length}) or b.display_name ilike '%' || $${v.length} || '%')`); }
      if (q.businessId) { v.push(q.businessId); w.push(`p.business_id = $${v.length}`); }
      if (q.authorId) { v.push(q.authorId); w.push(`p.author_user_id = $${v.length}`); }
      // A visitor (no paid membership, no admin role) sees only the first few posts of the network feed, no later pages and no
      // pinned row. One member's own posts (businessId or authorId) stay open like the member page.
      const full = q.businessId || q.authorId ? true : await fullAccess(t);
      const limit = full ? q.limit : Math.min(q.limit, VISITOR_PREVIEW.posts);
      if (q.before && full) { v.push(q.before); w.push(`p.published_at < $${v.length}`); }
      const ranked = q.order === 'ranked' || q.filter === 'trending';
      const orderBy = q.filter === 'trending' ? `(coalesce(ps.reactions,0) + 2*coalesce(ps.comments,0) + 3*coalesce(ps.reposts,0)) desc, p.published_at desc`
        : ranked ? `${RANK_SQL} desc, p.published_at desc` : `p.published_at desc, p.id desc`;
      v.push(full ? q.limit : limit + 1, full ? q.offset : 0);
      const sql = `${BASE} left join follows f on f.follower_id = $1 and ((f.target_type = 'user' and f.target_id = p.author_user_id) or (f.target_type = 'business' and f.target_id = p.business_id))
        left join (select $2::int as industry_id, $3::text as city) vb on true
        where ${w.map(x => `(${x})`).join(' and ')} order by ${orderBy} limit $${v.length - 1} offset $${v.length}`;
      const r = await t.query(sql, v);
      // A post that matched two follow rows (author and business) is listed once.
      const seen = new Set<string>(); const all = r.rows.filter(x => !seen.has(x.id) && seen.add(x.id));
      const more = !full && all.length > limit; const rows = full ? all : all.slice(0, limit);
      // RR-142: counts for the three question filters (All questions, Waiting for an answer, Answered), live questions the reader can see.
      const questionCounts = q.filter === 'questions' ? (await t.query(`select count(*)::int total, count(*) filter (where ${ANSWERED_SQL})::int answered from posts p
        where p.kind = 'question' and p.status = 'published'`)).rows.map(x => ({ all: x.total, waiting: x.total - x.answered, answered: x.answered }))[0] : undefined;
      // RR-143: live pinned posts lead the All view on its first page; the page lists them once, at the top.
      const first = full && q.filter === 'all' && !q.offset && !q.before && !q.q && !q.hashtag && !q.category && !q.businessId && !q.authorId;
      const pinRows = first ? (await t.query(`${BASE} where p.status = 'published' and ${PIN_LIVE} order by p.pinned_at desc limit ${MAX_PINS}`)).rows : [];
      const canPin = viewer ? !!(await t.query(`select app.has_perm('content.moderate') ok`)).rows[0]?.ok : false;
      return { pinned: await postView(t, pinRows, viewer), posts: await postView(t, rows.filter(x => !pinRows.some(y => y.id === x.id)), viewer), canPin,
        order: ranked ? 'ranked' : 'chronological', ranking: ranked ? 'docs/feed-ranking.md' : null, ...(questionCounts ? { questionCounts } : {}),
        preview: full ? null : { limit, more } };
    });
  });

  // RR-70: the member's own posts, newest first, for My posts (edit, publish, remove).
  app.get('/posts/mine', { schema: { tags: ['social'], querystring: z.object({ status: z.enum(['all', 'draft', 'scheduled', 'published', 'removed']).default('all'),
    limit: z.coerce.number().int().min(1).max(50).default(50), offset: z.coerce.number().int().min(0).max(10000).default(0) }) } }, async (req) => {
    const a = req.requireUser(); const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      const v: unknown[] = [a.userId]; let w = `p.author_user_id = $1 and p.status <> 'deleted' and p.repost_of is null`;
      if (q.status !== 'all') { v.push(q.status); w += ` and p.status = $${v.length}`; }
      v.push(q.limit, q.offset);
      const rows = (await t.query(`${BASE} where ${w} order by coalesce(p.published_at, p.scheduled_at, p.created_at) desc limit $${v.length - 1} offset $${v.length}`, v)).rows;
      return { posts: (await postView(t, rows, a.userId)).map((x, i) => ({ ...x, removedReason: rows[i].status === 'removed' ? rows[i].removed_reason : null, canEdit: !['removed', 'deleted'].includes(rows[i].status) })) };
    });
  });

  app.get('/posts/:id', { schema: { tags: ['social'], params: z.object({ id: uuid }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query(`${BASE} where p.id = $1 and p.status in ('published','draft','scheduled')`, [req.params.id])).rows[0];
      if (!p) throw notFound('post');
      const [view] = await postView(t, [p], req.auth?.userId ?? null);
      const original = p.repost_of || p.quote_of ? (await t.query(`${BASE} where p.id = $1 and p.status = 'published'`, [p.repost_of ?? p.quote_of])).rows : [];
      const desc = (p.body || '').replace(/\s+/g, ' ').slice(0, 200);
      return { post: view, original: (await postView(t, original, req.auth?.userId ?? null))[0] ?? null,
        meta: { title: `${p.business_name ?? p.author_name} on THE NET`, description: desc, indexable: app.cfg.PUBLIC_INDEXING === 'on' && p.visibility === 'public' && p.status === 'published',
          canonical: `${app.cfg.PUBLIC_WEB_URL}/social/p/${p.id}`, imageAssetId: view!.mediaAssetIds[0] ?? null } };
    });
  });

  app.post('/posts/:id/react', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ kind: z.enum(['like', 'celebrate', 'support', 'insightful', 'curious']).nullable() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (req.body.kind === null) await t.query('delete from reactions where post_id = $1 and user_id = $2', [req.params.id, a.userId]);
      else {
        await t.query(`insert into reactions(post_id, user_id, kind) values ($1,$2,$3) on conflict (post_id, user_id) do update set kind = excluded.kind`, [req.params.id, a.userId, req.body.kind]);
        const author = (await t.query('select author_user_id from posts where id = $1', [req.params.id])).rows[0]?.author_user_id;
        if (author && author !== a.userId) await award(t, author, 'like_received', req.params.id + ':' + a.userId);
      }
      await notifyChange(t, 'post', req.params.id, { public: true });
      return { ok: true };
    });
  });

  app.get('/posts/:id/comments', { schema: { tags: ['social'], params: z.object({ id: uuid }) } }, async (req) => {
    const r = await app.db.tx(req.ctx(), t => t.query(`select c.id, c.parent_id, c.body, c.status, c.created_at, c.edited_at, c.author_user_id, u.display_name, u.avatar_asset_id
      from comments c join public_people u on u.id = c.author_user_id where c.post_id = $1 order by c.created_at`, [req.params.id]));
    return { comments: r.rows.map(c => ({ id: c.id, parentId: c.parent_id, body: c.status === 'published' ? c.body : null, status: c.status, createdAt: c.created_at, editedAt: c.edited_at,
      author: { id: c.author_user_id, name: c.display_name, avatarAssetId: c.avatar_asset_id } })) };
  });

  app.post('/posts/:id/comments', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(3000), parentId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const p = (await t.query(`select id, author_user_id, kind from posts where id = $1 and status = 'published'`, [req.params.id])).rows[0];
      if (!p) throw notFound('post');
      let parentAuthor: string | null = null;
      if (req.body.parentId) {
        const par = (await t.query('select author_user_id from comments where id = $1 and post_id = $2', [req.body.parentId, p.id])).rows[0];
        if (!par) throw bad('parent_not_on_post'); parentAuthor = par.author_user_id;
      }
      const held = await screenText(t, req.body.body);
      const r = await t.query('insert into comments(post_id, parent_id, author_user_id, body) values ($1,$2,$3,$4) returning id', [p.id, req.body.parentId ?? null, a.userId, req.body.body]);
      if (held) {
        await t.query(`update comments set status = 'removed' where id = $1`, [r.rows[0].id]);
        await holdForReview(t, a.userId, 'comment', r.rows[0].id, held); await tellHeld(t, a.userId, 'comment', r.rows[0].id);
        return { id: r.rows[0].id, status: 'held_for_review' };
      }
      const name = (await t.query('select display_name from users where id = $1', [a.userId])).rows[0].display_name;
      const targets = new Set([p.author_user_id, parentAuthor].filter((x): x is string => !!x && x !== a.userId));
      for (const u of targets) await notify(t, { userId: u, event: 'post.comment', title: `${name} ${u === parentAuthor ? 'replied to your comment' : p.kind === 'question' ? 'answered your question' : 'commented on your post'}`, body: req.body.body.slice(0, 140), link: `/social/p/${p.id}`, dedupeKey: `comment:${r.rows[0].id}:${u}` });
      await notifyChange(t, 'post', p.id, { public: true });
      return { id: r.rows[0].id, status: 'published' };
    });
    return reply.code(201).send(out);
  });

  // RR-142 (C21-0029): the member who asked marks another member's answer as the answer, moves the mark or takes it off (commentId null).
  app.post('/posts/:id/answer', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ commentId: uuid.nullable().default(null) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const p = (await t.query(`select p.id, p.kind, p.author_user_id, p.answer_comment_id, b.display_name biz, u.display_name who from posts p join public_people u on u.id = p.author_user_id
        left join businesses b on b.id = p.business_id where p.id = $1 and p.status = 'published'`, [req.params.id])).rows[0];
      if (!p) throw notFound('post');
      if (p.kind !== 'question') throw bad('not_a_question', 'Only a question can have an answer marked.');
      if (p.author_user_id !== a.userId) throw forbidden('asker_only', 'Only the member who asked can mark the answer.');
      const id = req.body.commentId;
      if (id) {
        const c = (await t.query(`select id, author_user_id, parent_id, status from comments where id = $1 and post_id = $2`, [id, p.id])).rows[0];
        if (!c || c.status !== 'published' || c.parent_id) throw bad('not_an_answer', 'Choose a published answer to this question.');
        if (c.author_user_id === a.userId) throw bad('own_answer', 'Mark an answer from another member.');
        if (id === p.answer_comment_id) return { ok: true, unchanged: true };
        await t.query('update posts set answer_comment_id = $2, answered_at = now() where id = $1', [p.id, id]);
        await notify(t, { userId: c.author_user_id, event: 'post.answer', title: `${p.biz ?? p.who} marked your answer as the answer to their question`, link: `/social/p/${p.id}`, dedupeKey: `answer:${p.id}:${id}` });
      } else await t.query('update posts set answer_comment_id = null, answered_at = null where id = $1', [p.id]);
      await notifyChange(t, 'post', p.id, { public: true });
      return { ok: true };
    });
  });

  // RR-143 (C21-0033): the office pins a published post to the top of the feed (optional last day, Central) or unpins it; three at most.
  app.post('/posts/:id/pin', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ pinned: z.boolean(), until: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'content.moderate');
      const p = (await t.query(`select p.id, p.status, ${PIN_LIVE} live from posts p where p.id = $1`, [req.params.id])).rows[0];
      if (!p) throw notFound('post');
      const until = req.body.until || null;
      if (req.body.pinned) {
        if (p.status !== 'published') throw bad('not_published', 'Only a published post can be pinned.');
        if (until && until < centralDay()) throw bad('pin_until_past', 'Choose today or a later day.');
        const n = (await t.query(`select count(*)::int n from posts p where p.status = 'published' and ${PIN_LIVE} and p.id <> $1`, [p.id])).rows[0].n;
        if (n >= MAX_PINS) throw bad('pin_limit', `Up to ${MAX_PINS} posts can be pinned at once. Unpin one first.`);
        await t.query('update posts set pinned_at = now(), pinned_by = $2, pin_until = $3 where id = $1', [p.id, a.userId, until]);
      } else await t.query('update posts set pinned_at = null, pinned_by = null, pin_until = null where id = $1', [p.id]);
      await audit(t, { actor: a.userId, action: req.body.pinned ? 'post.pin' : 'post.unpin', targetType: 'post', targetId: p.id, detail: { until } });
      await notifyChange(t, 'post', p.id, { public: true });
      return { ok: true };
    });
  });

  app.patch('/comments/:id', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(3000).optional(), delete: z.boolean().optional() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = req.body.delete
        ? await t.query(`update comments set status = 'deleted' where id = $1 and author_user_id = $2 returning post_id`, [req.params.id, a.userId])
        : await t.query(`update comments set body = $3, edited_at = now() where id = $1 and author_user_id = $2 and status = 'published' returning post_id`, [req.params.id, a.userId, req.body.body]);
      if (!r.rowCount) throw notFound('comment');
      const held = !req.body.delete && req.body.body ? await screenText(t, req.body.body) : null;
      if (held) {
        await t.query(`update comments set status = 'removed' where id = $1`, [req.params.id]);
        await holdForReview(t, a.userId, 'comment', req.params.id, held); await tellHeld(t, a.userId, 'comment', req.params.id);
        await notifyChange(t, 'post', r.rows[0].post_id, { public: true });
        return { ok: true, status: 'held_for_review' };
      }
      await notifyChange(t, 'post', r.rows[0].post_id, { public: true });
      return { ok: true };
    });
  });

  app.post('/posts/:id/save', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ saved: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), t => req.body.saved ? t.query('insert into saved_posts(user_id, post_id) values ($1,$2) on conflict do nothing', [a.userId, req.params.id])
      : t.query('delete from saved_posts where user_id = $1 and post_id = $2', [a.userId, req.params.id]));
    return { ok: true };
  });

  app.get('/saved', { schema: { tags: ['social'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`${BASE} join saved_posts s on s.post_id = p.id and s.user_id = $1 where p.status = 'published' order by s.saved_at desc limit 100`, [a.userId]);
      return { posts: await postView(t, r.rows, a.userId) };
    });
  });

  app.post('/posts/:id/vote', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ optionId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      const ok = (await t.query('select 1 from poll_options where id = $1 and post_id = $2', [req.body.optionId, req.params.id])).rowCount;
      if (!ok) throw bad('option_not_on_poll');
      const r = await t.query('insert into poll_votes(post_id, option_id, user_id) values ($1,$2,$3) on conflict (post_id, user_id) do nothing', [req.params.id, req.body.optionId, a.userId]);
      if (!r.rowCount) throw bad('already_voted');
      await notifyChange(t, 'post', req.params.id, { public: true });
      return { ok: true };
    });
  });

  // Follow state for one target: whether the signed-in member follows it, and how many members do.
  app.get('/following', { schema: { tags: ['social'], querystring: z.object({ targetType: z.enum(['user', 'business']), targetId: uuid }) } }, async (req) => {
    const q = req.query;
    return app.db.tx(req.ctx(), async t => {
      const following = req.auth ? !!(await t.query('select 1 from follows where follower_id = $1 and target_type = $2 and target_id = $3', [req.auth.userId, q.targetType, q.targetId])).rowCount : false;
      const followers = (await t.query('select count(*)::int as n from follows where target_type = $1 and target_id = $2', [q.targetType, q.targetId])).rows[0].n;
      return { targetType: q.targetType, targetId: q.targetId, following, followers };
    });
  });

  app.post('/follow', { schema: { tags: ['social'], body: z.object({ targetType: z.enum(['user', 'business']), targetId: uuid, follow: z.boolean() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      if (!b.follow) { await t.query('delete from follows where follower_id = $1 and target_type = $2 and target_id = $3', [a.userId, b.targetType, b.targetId]); return { ok: true }; }
      await requireActiveMember(t);
      if (b.targetType === 'user' && b.targetId === a.userId) throw bad('cannot_follow_self');
      const exists = b.targetType === 'user' ? (await t.query('select 1 from public_people where id = $1', [b.targetId])).rowCount : (await t.query('select 1 from businesses where id = $1 and app.biz_listed(id)', [b.targetId])).rowCount;
      if (!exists) throw notFound(b.targetType);
      const r = await t.query('insert into follows(follower_id, target_type, target_id) values ($1,$2,$3) on conflict do nothing', [a.userId, b.targetType, b.targetId]);
      if (r.rowCount) {
        const name = (await t.query('select display_name from users where id = $1', [a.userId])).rows[0].display_name;
        // RR-60: row security hides another business's team from the follower, so its owners and managers come through the app.biz_leads definer.
        const recipients = b.targetType === 'user' ? [b.targetId] : (await t.query('select app.biz_leads($1) as user_id', [b.targetId])).rows.map(x => x.user_id);
        // The notice links to the follower's public business page when one is live; a member has no page of their own.
        const page = (await t.query(`select b.slug from business_members m join businesses b on b.id = m.business_id where m.user_id = $1 and m.status = 'active' and app.biz_listed(b.id)
          order by (m.role = 'owner') desc, b.created_at limit 1`, [a.userId])).rows[0];
        const link = page ? `/m/${page.slug}` : '/portal/notifications';
        for (const u of recipients) if (u !== a.userId) await notify(t, { userId: u, event: 'follower.new', title: `${name} started following ${b.targetType === 'user' ? 'you' : 'your business'}`, link, dedupeKey: `follow:${a.userId}:${b.targetType}:${b.targetId}` });
      }
      return { ok: true };
    });
  });

  app.post('/block', { schema: { tags: ['social'], body: z.object({ userId: uuid, block: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    if (req.body.userId === a.userId) throw bad('cannot_block_self');
    await app.db.tx(req.ctx(), async t => {
      if (req.body.block) {
        await t.query('insert into blocks(user_id, blocked_user_id) values ($1,$2) on conflict do nothing', [a.userId, req.body.userId]);
        await t.query(`delete from follows where follower_id = $1 and target_type = 'user' and target_id = $2`, [a.userId, req.body.userId]);
      } else await t.query('delete from blocks where user_id = $1 and blocked_user_id = $2', [a.userId, req.body.userId]);
    });
    return { ok: true };
  });

  // Members the signed-in member has blocked, for Settings to list and unblock (POST /block with block false).
  app.get('/blocks', { schema: { tags: ['social'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => ({ blocks: (await t.query('select user_id, display_name, blocked_at from app.my_blocks()')).rows.map(r => ({ userId: r.user_id, name: r.display_name ?? 'Former member', blockedAt: r.blocked_at })) }));
  });

  // RR-61 (ported from V8 GET /v1/social/preferences, simple form): the member's own follows and mutes with names, so they can be undone. Blocks come from GET /blocks.
  app.get('/preferences', { schema: { tags: ['social'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const follows = (await t.query(`select f.target_type, f.target_id, f.created_at, coalesce(u.display_name, b.display_name, 'Unavailable account') as name,
          case when b.id is not null and app.biz_listed(b.id) then b.slug end as slug
        from follows f left join public_people u on f.target_type = 'user' and u.id = f.target_id left join businesses b on f.target_type = 'business' and b.id = f.target_id
        where f.follower_id = $1 order by name`, [a.userId])).rows;
      const mutes = (await t.query(`select m.target_type, m.target_key, case when m.target_type = 'hashtag' then '#' || m.target_key else coalesce(u.display_name, b.display_name, 'Unavailable account') end as name
        from mutes m left join public_people u on m.target_type = 'user' and u.id::text = m.target_key left join businesses b on m.target_type = 'business' and b.id::text = m.target_key
        where m.user_id = $1 order by name`, [a.userId])).rows;
      return { follows: follows.map(x => ({ targetType: x.target_type, targetId: x.target_id, name: x.name, slug: x.slug, followedAt: x.created_at })),
        mutes: mutes.map(x => ({ targetType: x.target_type, targetKey: x.target_key, name: x.name })) };
    });
  });

  app.post('/mute', { schema: { tags: ['social'], body: z.object({ targetType: z.enum(['user', 'business', 'hashtag']), targetKey: z.string().min(1).max(60), mute: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), t => req.body.mute ? t.query('insert into mutes(user_id, target_type, target_key) values ($1,$2,$3) on conflict do nothing', [a.userId, req.body.targetType, req.body.targetKey.toLowerCase()])
      : t.query('delete from mutes where user_id = $1 and target_type = $2 and target_key = $3', [a.userId, req.body.targetType, req.body.targetKey.toLowerCase()]));
    return { ok: true };
  });

  // ---------------------------------------------------------------- community categories
  // Nine founding categories are seeded for every association; administrators with communities.manage add, rename, reorder and archive their own.
  app.get('/categories', { schema: { tags: ['social'], querystring: z.object({ includeArchived: z.coerce.boolean().default(false) }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query(`select c.*, (select count(*)::int from posts p where p.category_id = c.id and p.status = 'published') as posts from post_categories c
        where ($1 or c.archived_at is null) order by c.sort, c.name_en`, [req.query.includeArchived])).rows;
      return { categories: r.map(c => ({ id: c.id, key: c.key, name: c.name_en, nameEs: c.name_es, sort: c.sort, isDefault: c.is_default, archived: !!c.archived_at, posts: c.posts })) };
    });
  });
  app.post('/categories', { schema: { tags: ['social'], body: z.object({ name: z.string().trim().min(2).max(80), nameEs: z.string().trim().min(2).max(80).optional(), sort: z.number().int().min(0).max(10000).default(500) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const key = b.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
    if (key.length < 2) throw bad('category_name');
    const out = await app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select app.has_perm('communities.manage') ok`)).rows[0].ok) throw forbidden();
      if ((await t.query('select 1 from post_categories where key = $1', [key])).rowCount) throw bad('category_exists', 'A category with that name already exists.');
      const r = await t.query(`insert into post_categories(key, name_en, name_es, sort, created_by) values ($1,$2,$3,$4,$5) returning id`, [key, b.name, b.nameEs ?? null, b.sort, a.userId]);
      await audit(t, { actor: a.userId, action: 'post_category.create', targetType: 'post_category', targetId: r.rows[0].id, detail: { name: b.name } });
      return { id: r.rows[0].id, key };
    });
    return reply.code(201).send(out);
  });
  app.patch('/categories/:id', { schema: { tags: ['social'], params: z.object({ id: uuid }), body: z.object({ name: z.string().trim().min(2).max(80).optional(), nameEs: z.string().trim().min(2).max(80).nullable().optional(),
    sort: z.number().int().min(0).max(10000).optional(), archived: z.boolean().optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query(`select app.has_perm('communities.manage') ok`)).rows[0].ok) throw forbidden();
      const r = await t.query(`update post_categories set name_en = coalesce($2, name_en), name_es = case when $3::boolean then $4 else name_es end, sort = coalesce($5, sort),
        archived_at = case when $6::boolean is null then archived_at when $6 then coalesce(archived_at, now()) else null end where id = $1 returning id`,
        [req.params.id, b.name ?? null, b.nameEs !== undefined, b.nameEs ?? null, b.sort ?? null, b.archived ?? null]);
      if (!r.rowCount) throw notFound('category');
      await audit(t, { actor: a.userId, action: 'post_category.update', targetType: 'post_category', targetId: req.params.id, detail: b });
      return { ok: true };
    });
  });

  app.get('/hashtags/trending', { schema: { tags: ['social'] } }, async (req) => {
    const r = await app.db.tx(req.ctx(), t => t.query(`select h.tag, count(*)::int as posts from post_hashtags h join posts p on p.id = h.post_id where p.status = 'published' and p.published_at > now() - interval '7 days' group by h.tag order by posts desc, h.tag limit 20`));
    return { hashtags: r.rows };
  });
};

/** Publishes scheduled posts whose time has come. Runs every minute from the worker. */
export async function publishDuePosts(db: import('../../db.js').Db) {
  return db.system(async t => {
    const r = await t.query(`update posts set status = 'published', published_at = now() where status = 'scheduled' and scheduled_at <= now()
      and (visibility = 'members' or not app.control('publishing.public_paused')) returning id`);
    for (const row of r.rows) await notifyChange(t, 'post', row.id, { public: true });
    return r.rowCount ?? 0;
  });
}
