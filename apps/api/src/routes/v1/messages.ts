import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { requireActiveMember } from '../../lib/guard.js';
import { notify } from '../../lib/notify.js';
import { notifyChange } from '../../lib/realtime.js';

const uuid = z.string().uuid();

export const messageRoutes: FastifyPluginAsyncZod = async (app) => {
  const enc = (conv: string, body: string) => app.crypto.encrypt(body, 'msg:' + conv);
  const dec = (conv: string, blob: string) => { try { return app.crypto.decrypt(blob, 'msg:' + conv); } catch { return null; } };

  app.post('/conversations', { schema: { tags: ['messages'], body: z.object({ memberIds: z.array(uuid).min(1).max(50), title: z.string().max(120).optional() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const others = [...new Set(req.body.memberIds.filter(x => x !== a.userId))];
    if (!others.length) throw bad('choose_someone');
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      for (const o of others) {
        const ok = (await t.query('select 1 from public_people where id = $1', [o])).rowCount;
        if (!ok) throw notFound('member');
        if ((await t.query('select app.blocked_between($1,$2) as b', [a.userId, o])).rows[0].b) throw forbidden('blocked', 'You cannot message this member.');
      }
      if (others.length === 1) {
        const key = [a.userId, others[0]].sort().join(':');
        const ex = (await t.query('select id from conversations where direct_key = $1', [key])).rows[0];
        if (ex) {
          await t.query('update conversation_members set left_at = null where conversation_id = $1 and user_id = $2', [ex.id, a.userId]);
          return { id: ex.id, existing: true };
        }
        const c = await t.query(`insert into conversations(kind, direct_key, created_by) values ('direct',$1,$2) returning id`, [key, a.userId]);
        await t.query(`insert into conversation_members(conversation_id, user_id, role) values ($1,$2,'owner'),($1,$3,'member')`, [c.rows[0].id, a.userId, others[0]]);
        return { id: c.rows[0].id, existing: false };
      }
      const c = await t.query(`insert into conversations(kind, title, created_by) values ('group',$1,$2) returning id`, [req.body.title ?? null, a.userId]);
      await t.query(`insert into conversation_members(conversation_id, user_id, role) values ($1,$2,'owner')`, [c.rows[0].id, a.userId]);
      for (const o of others) await t.query(`insert into conversation_members(conversation_id, user_id) values ($1,$2)`, [c.rows[0].id, o]);
      return { id: c.rows[0].id, existing: false };
    });
    return reply.code(201).send(out);
  });

  app.get('/conversations', { schema: { tags: ['messages'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`select c.id, c.kind, c.title, c.last_message_at, cm.last_read_at,
        (select json_agg(json_build_object('id', p.id, 'name', p.display_name, 'avatarAssetId', p.avatar_asset_id)) from conversation_members m join public_people p on p.id = m.user_id where m.conversation_id = c.id and m.user_id <> $1 and m.left_at is null) as members,
        (select count(*)::int from messages x where x.conversation_id = c.id and x.created_at > coalesce(cm.last_read_at, 'epoch') and x.sender_id <> $1 and x.deleted_at is null) as unread
        from conversations c join conversation_members cm on cm.conversation_id = c.id and cm.user_id = $1 and cm.left_at is null order by c.last_message_at desc nulls last limit 200`, [a.userId]);
      return { conversations: r.rows.map(c => ({ id: c.id, kind: c.kind, title: c.title, lastMessageAt: c.last_message_at, unread: c.unread, members: c.members ?? [] })) };
    });
  });

  app.get('/conversations/:id/messages', { schema: { tags: ['messages'], params: z.object({ id: uuid }), querystring: z.object({ before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      if (!(await t.query('select app.in_conversation($1) as i', [req.params.id])).rows[0].i) throw notFound('conversation');
      const r = await t.query(`select id, sender_id, body_enc, attachment_asset_id, created_at, edited_at, deleted_at from messages where conversation_id = $1 and ($2::timestamptz is null or created_at < $2) order by created_at desc limit $3`,
        [req.params.id, req.query.before ?? null, req.query.limit]);
      await t.query('update conversation_members set last_read_at = now() where conversation_id = $1 and user_id = $2', [req.params.id, a.userId]);
      return { messages: r.rows.reverse().map(m => ({ id: m.id, senderId: m.sender_id, body: m.deleted_at ? null : dec(req.params.id, m.body_enc), attachmentAssetId: m.deleted_at ? null : m.attachment_asset_id,
        createdAt: m.created_at, editedAt: m.edited_at, deleted: !!m.deleted_at })) };
    });
  });

  app.post('/conversations/:id/messages', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { tags: ['messages'], params: z.object({ id: uuid }), body: z.object({ body: z.string().trim().min(1).max(5000), attachmentAssetId: uuid.optional() }) } }, async (req, reply) => {
    const a = req.requireUser();
    const out = await app.db.tx(req.ctx(), async t => {
      await requireActiveMember(t);
      if (!(await t.query('select app.in_conversation($1) as i', [req.params.id])).rows[0].i) throw notFound('conversation');
      const members = (await t.query('select user_id from conversation_members where conversation_id = $1 and left_at is null and user_id <> $2', [req.params.id, a.userId])).rows.map(r => r.user_id as string);
      const conv = (await t.query('select kind from conversations where id = $1', [req.params.id])).rows[0];
      if (conv.kind === 'direct' && members[0] && (await t.query('select app.blocked_between($1,$2) as b', [a.userId, members[0]])).rows[0].b) throw forbidden('blocked');
      const r = await t.query('insert into messages(conversation_id, sender_id, body_enc, attachment_asset_id) values ($1,$2,$3,$4) returning id, created_at', [req.params.id, a.userId, enc(req.params.id, req.body.body), req.body.attachmentAssetId ?? null]);
      await t.query('update conversations set last_message_at = now() where id = $1', [req.params.id]);
      await t.query('update conversation_members set last_read_at = now(), left_at = null where conversation_id = $1 and user_id = $2', [req.params.id, a.userId]);
      const name = (await t.query('select display_name from users where id = $1', [a.userId])).rows[0].display_name;
      // The notification names the sender but never carries the message text into email or push.
      for (const u of members) await notify(t, { userId: u, event: 'message.new', title: `New message from ${name}`, link: `/portal/messages?id=${req.params.id}`, dedupeKey: `msg:${r.rows[0].id}:${u}` });
      await notifyChange(t, 'message', req.params.id, { userIds: [a.userId, ...members] });
      return { id: r.rows[0].id, createdAt: r.rows[0].created_at };
    });
    return reply.code(201).send(out);
  });

  app.delete('/messages/:id', { schema: { tags: ['messages'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), async t => {
      const r = await t.query('update messages set deleted_at = now() where id = $1 and sender_id = $2 and deleted_at is null returning conversation_id', [req.params.id, a.userId]);
      if (!r.rowCount) throw notFound('message');
      await notifyChange(t, 'message', r.rows[0].conversation_id, {});
    });
    return { ok: true };
  });

  app.post('/conversations/:id/leave', { schema: { tags: ['messages'], params: z.object({ id: uuid }) } }, async (req) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), t => t.query('update conversation_members set left_at = now() where conversation_id = $1 and user_id = $2', [req.params.id, a.userId]));
    return { ok: true };
  });
};
