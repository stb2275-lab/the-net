import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { bad, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { notifyChange } from '../../lib/realtime.js';
import type { Tx } from '../../db.js';

const uuid = z.string().uuid();

// Steven, 16 December 2026: "we need admin messages inside the CRM unlimited members".
// Administrators who hold members.message send a message to any number of members. There is no recipient limit.
// Delivery is in the app only: the member's Messages page and an in-app notification. Members can reply to the office.
export const AUDIENCE_KINDS = ['all', 'industry', 'chapter', 'type', 'complimentary', 'chosen'] as const;
const audience = z.object({
  kind: z.enum(AUDIENCE_KINDS),
  industryId: z.number().int().optional(),
  chapterId: uuid.optional(),
  planId: uuid.optional(),
  businessIds: z.array(uuid).optional(),
});
type Audience = z.infer<typeof audience>;

// Members in standing: approved, whether or not dues are paid yet. Suspended, canceled and expired memberships are left out.
const IN_STANDING = `m.status in ('active','grace','past_due','approved_unpaid')`;

function audienceSql(a: Audience): { where: string; args: unknown[] } {
  switch (a.kind) {
    case 'all': return { where: 'true', args: [] };
    case 'industry': if (a.industryId == null) throw bad('choose_industry'); return { where: 'b.primary_industry_id = $1', args: [a.industryId] };
    case 'chapter': if (!a.chapterId) throw bad('choose_chapter'); return { where: 'exists (select 1 from chapter_members cm where cm.chapter_id = $1 and cm.business_id = b.id)', args: [a.chapterId] };
    case 'type': if (!a.planId) throw bad('choose_type'); return { where: '(m.plan_id = $1 and not m.complimentary) or (m.complimentary and not m.comp_full_access and m.plan_id = $1)', args: [a.planId] };
    case 'complimentary': return { where: 'm.complimentary', args: [] };
    case 'chosen': if (!a.businessIds?.length) throw bad('choose_members'); return { where: 'b.id = any($1::uuid[])', args: [[...new Set(a.businessIds)]] };
  }
}

async function recipients(t: Tx, a: Audience) {
  const { where, args } = audienceSql(a);
  const r = await t.query(`select distinct on (bm.user_id) bm.user_id, b.id as business_id
    from memberships m join businesses b on b.id = m.business_id join business_members bm on bm.business_id = b.id and bm.status = 'active'
    where ${IN_STANDING} and (${where}) order by bm.user_id, b.display_name`, args);
  return r.rows as { user_id: string; business_id: string }[];
}

function describe(a: Audience) {
  return { kind: a.kind, industryId: a.industryId ?? null, chapterId: a.chapterId ?? null, planId: a.planId ?? null, businessCount: a.businessIds?.length ?? null };
}

async function pingUsers(t: Tx, topic: string, id: string, userIds: string[]) {
  // pg_notify payloads are capped near 8 KB, so live updates go out in groups.
  for (let i = 0; i < userIds.length; i += 100) await notifyChange(t, topic, id, { userIds: userIds.slice(i, i + 100) });
}

export const adminMessageRoutes: FastifyPluginAsyncZod = async (app) => {
  const enc = (id: string, s: string) => app.crypto.encrypt(s, 'amsg:' + id);
  const dec = (id: string, s: string) => { try { return app.crypto.decrypt(s, 'amsg:' + id); } catch { return null; } };

  // ---------------------------------------------------------------- administrators
  app.get('/audience-options', { schema: { tags: ['admin-messages'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'members.message');
    const [ind, ch, plans, all, comp] = await Promise.all([
      t.query(`select distinct i.id, i.name_en from industries i join businesses b on b.primary_industry_id = i.id join memberships m on m.business_id = b.id where ${IN_STANDING} order by i.name_en`),
      t.query(`select id, name from chapters where status <> 'closed' order by name`),
      t.query(`select id, name_en from membership_plans where active order by tier_rank nulls last, name_en`),
      recipients(t, { kind: 'all' }),
      recipients(t, { kind: 'complimentary' }),
    ]);
    return { industries: ind.rows.map(x => ({ id: x.id, name: x.name_en })), chapters: ch.rows, types: plans.rows.map(x => ({ id: x.id, name: x.name_en })),
      allMembers: all.length, complimentaryMembers: comp.length };
  }));

  app.get('/members', { schema: { tags: ['admin-messages'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'members.message');
    const r = await t.query(`select b.id, b.display_name, b.city, m.complimentary from memberships m join businesses b on b.id = m.business_id where ${IN_STANDING} order by b.display_name`);
    return { members: r.rows.map(x => ({ businessId: x.id, name: x.display_name, city: x.city, complimentary: x.complimentary })) };
  }));

  app.post('/preview', { schema: { tags: ['admin-messages'], body: z.object({ audience }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'members.message');
    const r = await recipients(t, req.body.audience);
    return { recipients: r.length, businesses: new Set(r.map(x => x.business_id)).size };
  }));

  app.post('/', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: { tags: ['admin-messages'],
    body: z.object({ subject: z.string().trim().min(1).max(160), body: z.string().trim().min(1).max(10000), audience }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.message');
      const list = await recipients(t, req.body.audience);
      if (!list.length) throw bad('no_recipients', 'No members match that choice.');
      const id = (await t.query('select gen_random_uuid() as id')).rows[0].id as string;
      await t.query(`insert into admin_messages(id, sent_by, subject, body_enc, audience, recipient_count) values ($1,$2,$3,$4,$5,$6)`,
        [id, a.userId, req.body.subject, enc(id, req.body.body), JSON.stringify(describe(req.body.audience)), list.length]);
      await t.query(`insert into admin_message_recipients(message_id, user_id, business_id) select $1, u, b from unnest($2::uuid[], $3::uuid[]) as x(u, b)`,
        [id, list.map(x => x.user_id), list.map(x => x.business_id)]);
      // In-app notification only. The subject is shown; the message text stays inside THE NET.
      await t.query(`select app.notify(user_id, 'admin.message', $2, null, $3, '{}'::jsonb, 'amsg:' || $1::text || ':' || user_id) from admin_message_recipients where message_id = $1::uuid`,
        [id, `Message from THE NET office: ${req.body.subject}`, `/portal/messages?office=${id}`]);
      await pingUsers(t, 'notification', id, list.map(x => x.user_id));
      await audit(t, { actor: a.userId, action: 'admin_message.sent', targetType: 'admin_message', targetId: id, detail: { audience: describe(req.body.audience), recipients: list.length } });
      return { id, recipients: list.length };
    });
    return reply.code(201).send(out);
  });

  app.get('/', { schema: { tags: ['admin-messages'], querystring: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'members.message');
    const r = await t.query(`select m.id, m.subject, m.audience, m.recipient_count, m.created_at, u.display_name as sender,
      (select count(*)::int from admin_message_recipients x where x.message_id = m.id and x.read_at is not null) as read,
      (select count(*)::int from admin_message_replies p where p.message_id = m.id and p.sender_id = p.member_user_id) as replies,
      (select count(*)::int from admin_message_replies p where p.message_id = m.id and p.sender_id = p.member_user_id and p.read_by_admin_at is null) as unread_replies
      from admin_messages m join users u on u.id = m.sent_by order by m.created_at desc limit $1`, [req.query.limit]);
    return { messages: r.rows.map(x => ({ id: x.id, subject: x.subject, audience: x.audience, recipients: x.recipient_count, read: x.read, replies: x.replies, unreadReplies: x.unread_replies, sentBy: x.sender, sentAt: x.created_at })) };
  }));

  app.get('/:id', { schema: { tags: ['admin-messages'], params: z.object({ id: uuid }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'members.message');
    const m = (await t.query(`select m.*, u.display_name as sender from admin_messages m join users u on u.id = m.sent_by where m.id = $1`, [req.params.id])).rows[0];
    if (!m) throw notFound('message');
    const rec = await t.query(`select r.user_id, r.read_at, u.display_name, b.id as business_id, b.display_name as business from admin_message_recipients r join users u on u.id = r.user_id
      left join businesses b on b.id = r.business_id where r.message_id = $1 order by u.display_name`, [m.id]);
    const rep = await t.query(`select p.id, p.member_user_id, p.sender_id, p.body_enc, p.created_at, s.display_name as sender from admin_message_replies p join users s on s.id = p.sender_id
      where p.message_id = $1 order by p.created_at`, [m.id]);
    await t.query(`update admin_message_replies set read_by_admin_at = now() where message_id = $1 and sender_id = member_user_id and read_by_admin_at is null`, [m.id]);
    return { message: { id: m.id, subject: m.subject, body: dec(m.id, m.body_enc), audience: m.audience, recipients: m.recipient_count, sentBy: m.sender, sentAt: m.created_at },
      recipients: rec.rows.map(x => ({ userId: x.user_id, name: x.display_name, businessId: x.business_id, business: x.business, readAt: x.read_at })),
      replies: rep.rows.map(x => ({ id: x.id, memberUserId: x.member_user_id, fromMember: x.sender_id === x.member_user_id, sender: x.sender, body: dec(m.id, x.body_enc), createdAt: x.created_at })) };
  }));

  app.post('/:id/replies', { schema: { tags: ['admin-messages'], params: z.object({ id: uuid }), body: z.object({ memberUserId: uuid, body: z.string().trim().min(1).max(5000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'members.message');
      const ok = (await t.query('select m.subject from admin_message_recipients r join admin_messages m on m.id = r.message_id where r.message_id = $1 and r.user_id = $2', [req.params.id, req.body.memberUserId])).rows[0];
      if (!ok) throw notFound('recipient');
      const r = await t.query(`insert into admin_message_replies(message_id, member_user_id, sender_id, body_enc) values ($1,$2,$3,$4) returning id, created_at`,
        [req.params.id, req.body.memberUserId, a.userId, enc(req.params.id, req.body.body)]);
      await t.query(`update admin_message_recipients set read_at = null, archived_at = null where message_id = $1 and user_id = $2`, [req.params.id, req.body.memberUserId]);
      await t.query(`select app.notify($1, 'admin.message', $2, null, $3, '{}'::jsonb, $4)`,
        [req.body.memberUserId, `Reply from THE NET office: ${ok.subject}`, `/portal/messages?office=${req.params.id}`, `amsgr:${r.rows[0].id}`]);
      await pingUsers(t, 'notification', req.params.id, [req.body.memberUserId]);
      return { id: r.rows[0].id, createdAt: r.rows[0].created_at };
    });
    return reply.code(201).send(out);
  });

  // ---------------------------------------------------------------- members
  app.get('/inbox', { schema: { tags: ['admin-messages'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`select m.id, m.subject, m.created_at, r.read_at,
        (select max(p.created_at) from admin_message_replies p where p.message_id = m.id and p.member_user_id = $1) as last_reply_at
        from admin_message_recipients r join admin_messages m on m.id = r.message_id where r.user_id = $1 and r.archived_at is null
        order by greatest(m.created_at, coalesce((select max(p.created_at) from admin_message_replies p where p.message_id = m.id and p.member_user_id = $1), m.created_at)) desc limit 200`, [a.userId]);
      return { messages: r.rows.map(x => ({ id: x.id, subject: x.subject, sentAt: x.created_at, lastReplyAt: x.last_reply_at, unread: !x.read_at })) };
    });
  });

  app.get('/inbox/:id', { schema: { tags: ['admin-messages'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const m = (await t.query(`select m.id, m.subject, m.body_enc, m.created_at from admin_messages m join admin_message_recipients r on r.message_id = m.id and r.user_id = $2 where m.id = $1`, [req.params.id, a.userId])).rows[0];
      if (!m) throw notFound('message');
      const rep = await t.query(`select p.id, p.sender_id, p.body_enc, p.created_at from admin_message_replies p where p.message_id = $1 and p.member_user_id = $2 order by p.created_at`, [m.id, a.userId]);
      await t.query(`update admin_message_recipients set read_at = now() where message_id = $1 and user_id = $2 and read_at is null`, [m.id, a.userId]);
      return { message: { id: m.id, subject: m.subject, body: dec(m.id, m.body_enc), sentAt: m.created_at },
        replies: rep.rows.map(x => ({ id: x.id, fromMe: x.sender_id === a.userId, body: dec(m.id, x.body_enc), createdAt: x.created_at })) };
    });
  });

  app.post('/inbox/:id/reply', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { tags: ['admin-messages'], params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(5000) }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      const m = (await t.query(`select m.id, m.sent_by, m.subject from admin_messages m join admin_message_recipients r on r.message_id = m.id and r.user_id = $2 where m.id = $1`, [req.params.id, a.userId])).rows[0];
      if (!m) throw notFound('message');
      const r = await t.query(`insert into admin_message_replies(message_id, member_user_id, sender_id, body_enc) values ($1,$2,$2,$3) returning id, created_at`, [m.id, a.userId, enc(m.id, req.body.body)]);
      const name = (await t.query('select display_name from users where id = $1', [a.userId])).rows[0].display_name;
      await t.query(`select app.notify($1, 'admin.message.reply', $2, null, $3, '{}'::jsonb, $4)`, [m.sent_by, `${name} replied: ${m.subject}`, `/portal/crm?tab=office&msg=${m.id}`, `amspr:${r.rows[0].id}`]);
      await pingUsers(t, 'notification', m.id, [m.sent_by]);
      return { id: r.rows[0].id, createdAt: r.rows[0].created_at };
    });
    return reply.code(201).send(out);
  });

  app.post('/inbox/:id/archive', { schema: { tags: ['admin-messages'], params: z.object({ id: uuid }), body: z.object({ archived: z.boolean() }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update admin_message_recipients set archived_at = case when $3 then now() else null end where message_id = $1 and user_id = $2`, [req.params.id, a.userId, req.body.archived]);
      if (!r.rowCount) throw notFound('message');
    });
    return { ok: true };
  });
};
