import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { ApiError } from '../../lib/errors.js';
import { bad, forbidden, notFound } from '../../lib/errors.js';
import { requirePerm } from '../../lib/guard.js';
import { notifyChange } from '../../lib/realtime.js';
import type { Tx } from '../../db.js';

// Leadership portal (Steven, 16 December 2026: "make the CRM has leadership portal login and only them with messaging inside and emails to send to each other").
// Leaders are board seat holders, association administrators and anyone the office adds. Only leaders read the leader list and leadership mail.
// Mail stays inside THE NET. The email buttons on the website are mailto links to the leaders' account emails; nothing is sent from the server.
const uuid = z.string().uuid();

async function requireLeader(req: any, t: Tx) {
  const a = req.requireUser();
  const ok = (await t.query('select app.is_leader($1) ok', [a.userId])).rows[0]?.ok;
  if (!ok) throw forbidden('leaders_only', 'The leadership portal is for board members, administrators and leaders the office has added.');
  return a;
}

export const leadershipRoutes: FastifyPluginAsyncZod = async (app) => {
  const enc = (id: string, s: string) => app.crypto.encrypt(s, 'lmail:' + id);
  const dec = (id: string, s: string) => { try { return app.crypto.decrypt(s, 'lmail:' + id); } catch { return null; } };

  app.get('/me', { schema: { tags: ['leadership'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    const a = req.requireUser();
    const ok = (await t.query('select app.is_leader($1) ok', [a.userId])).rows[0]?.ok as boolean;
    const canManage = a.mfa ? (await t.query("select app.has_perm('leadership.manage') ok")).rows[0]?.ok as boolean : false;
    const unread = ok ? (await t.query(`select count(distinct r.thread_id)::int n from leader_mail_recipients r
      where r.user_id = $1 and r.read_at is null and not exists (select 1 from leader_mail_archive x where x.thread_id = r.thread_id and x.user_id = $1)`, [a.userId])).rows[0].n : 0;
    return { leader: ok, canManage, unread };
  }));

  app.get('/leaders', { schema: { tags: ['leadership'] } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requireLeader(req, t);
    const r = await t.query('select * from app.leader_directory()');
    const added = new Set((await t.query('select user_id from leadership_members where removed_at is null')).rows.map(x => x.user_id));
    return { leaders: r.rows.map(x => ({ userId: x.user_id, name: x.display_name, email: x.email, roles: x.roles, added: added.has(x.user_id) })) };
  }));

  // The office adds anyone with a THE NET account as a leader, by the email on their account.
  app.post('/leaders', { schema: { tags: ['leadership'], body: z.object({ email: z.string().email().max(254), title: z.string().trim().min(2).max(80) }) } }, async (req, reply) => {
    const out = await app.db.tx(req.ctx(), async t => {
      await requirePerm(req, t, 'leadership.manage');
      const a = req.requireUser();
      const u = (await t.query('select id, display_name from users where email = $1::citext and status = $2', [req.body.email, 'active'])).rows[0];
      if (!u) throw new ApiError(404, 'user_not_found', 'No active THE NET account uses that email. The person signs up first, then you add them.');
      await t.query(`insert into leadership_members(user_id, title, added_by) values ($1,$2,$3)
        on conflict (association_id, user_id) do update set title = excluded.title, added_by = excluded.added_by, added_at = now(), removed_at = null, removed_by = null`, [u.id, req.body.title, a.userId]);
      await audit(t, { actor: a.userId, action: 'leadership.add', targetType: 'user', targetId: u.id, detail: { title: req.body.title } });
      await t.query(`select app.notify($1, 'leader.mail', $2, null, '/portal/leadership', '{}'::jsonb, $3)`, [u.id, 'You were added to the leadership portal', `ladd:${u.id}:${Date.now()}`]);
      return { userId: u.id, name: u.display_name, title: req.body.title };
    });
    return reply.code(201).send(out);
  });

  app.delete('/leaders/:userId', { schema: { tags: ['leadership'], params: z.object({ userId: uuid }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    await requirePerm(req, t, 'leadership.manage');
    const a = req.requireUser();
    const r = await t.query('update leadership_members set removed_at = now(), removed_by = $2 where user_id = $1 and removed_at is null', [req.params.userId, a.userId]);
    if (!r.rowCount) throw new ApiError(404, 'not_added_leader', 'Only leaders the office added can be removed here. Board seats change in Governance and administrator roles in the Admin Console.');
    await audit(t, { actor: a.userId, action: 'leadership.remove', targetType: 'user', targetId: req.params.userId });
    return { ok: true };
  }));

  // ---------------------------------------------------------------- leadership mail
  app.get('/mail', { schema: { tags: ['leadership'], querystring: z.object({ box: z.enum(['inbox', 'sent', 'archived']).default('inbox') }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const a = await requireLeader(req, t);
    // Archived until a newer message arrives in the thread.
    const arch = `exists (select 1 from leader_mail_archive x where x.thread_id = th.id and x.user_id = $1 and x.archived_at >= th.last_message_at)`;
    const filter = req.query.box === 'archived' ? arch
      : req.query.box === 'sent' ? `not ${arch} and exists (select 1 from leader_mail_messages m where m.thread_id = th.id and m.sender_id = $1)`
      : `not ${arch} and exists (select 1 from leader_mail_recipients r where r.thread_id = th.id and r.user_id = $1)`;
    const r = await t.query(`select th.id, th.subject, th.last_message_at,
        (select count(*)::int from leader_mail_messages m where m.thread_id = th.id) messages,
        (select count(*)::int from leader_mail_recipients r where r.thread_id = th.id and r.user_id = $1 and r.read_at is null) unread,
        (select m.sender_id from leader_mail_messages m where m.thread_id = th.id order by m.created_at desc limit 1) last_sender
      from leader_mail_threads th where ${filter} order by th.last_message_at desc limit 200`, [a.userId]);
    const names = await nameMap(t);
    return { threads: r.rows.map(x => ({ id: x.id, subject: x.subject, lastMessageAt: x.last_message_at, messages: x.messages, unread: x.unread, lastFrom: names.get(x.last_sender) ?? null })) };
  }));

  async function nameMap(t: Tx) {
    const r = await t.query('select user_id, display_name, email from app.leader_directory()');
    return new Map<string, string>(r.rows.map(x => [x.user_id, x.display_name]));
  }

  app.get('/mail/threads/:id', { schema: { tags: ['leadership'], params: z.object({ id: uuid }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const a = await requireLeader(req, t);
    const th = (await t.query('select * from leader_mail_threads where id = $1', [req.params.id])).rows[0];
    if (!th) throw notFound('thread');
    const msgs = (await t.query('select * from leader_mail_messages where thread_id = $1 order by created_at', [th.id])).rows;
    const rec = (await t.query('select message_id, user_id, kind from leader_mail_recipients where thread_id = $1', [th.id])).rows;
    const names = await nameMap(t);
    // Names of people who stopped being leaders still show on old mail.
    const ids = [...new Set([...msgs.map(m => m.sender_id), ...rec.map(r => r.user_id)])].filter(id => !names.has(id));
    if (ids.length) for (const x of (await t.query('select id, display_name from app.leader_names($1)', [ids])).rows) names.set(x.id, x.display_name);
    await t.query('update leader_mail_recipients set read_at = now() where thread_id = $1 and user_id = $2 and read_at is null', [th.id, a.userId]);
    const archived = (await t.query('select 1 from leader_mail_archive where thread_id = $1 and user_id = $2 and archived_at >= $3', [th.id, a.userId, th.last_message_at])).rowCount! > 0;
    return { thread: { id: th.id, subject: th.subject, archived }, messages: msgs.map(m => ({ id: m.id, from: { userId: m.sender_id, name: names.get(m.sender_id) ?? 'Former leader' },
      to: rec.filter(r => r.message_id === m.id && r.kind === 'to').map(r => ({ userId: r.user_id, name: names.get(r.user_id) ?? 'Former leader' })),
      cc: rec.filter(r => r.message_id === m.id && r.kind === 'cc').map(r => ({ userId: r.user_id, name: names.get(r.user_id) ?? 'Former leader' })),
      body: dec(th.id, m.body_enc), at: m.created_at })) };
  }));

  async function deliver(t: Tx, threadId: string, subject: string, senderId: string, body: string, to: string[], cc: string[]) {
    const toSet = [...new Set(to)].filter(x => x !== senderId); const ccSet = [...new Set(cc)].filter(x => x !== senderId && !toSet.includes(x));
    if (!toSet.length) throw bad('choose_recipient', 'Choose at least one leader in To.');
    const leaders = new Set((await t.query('select user_id from app.leader_directory()')).rows.map(x => x.user_id));
    const notLeader = [...toSet, ...ccSet].filter(x => !leaders.has(x));
    if (notLeader.length) throw bad('not_leaders', 'Leadership mail goes only to current leaders.');
    const m = (await t.query('insert into leader_mail_messages(thread_id, sender_id, body_enc) values ($1,$2,$3) returning id, created_at', [threadId, senderId, enc(threadId, body)])).rows[0];
    for (const u of toSet) await t.query("insert into leader_mail_recipients(message_id, thread_id, user_id, kind) values ($1,$2,$3,'to')", [m.id, threadId, u]);
    for (const u of ccSet) await t.query("insert into leader_mail_recipients(message_id, thread_id, user_id, kind) values ($1,$2,$3,'cc')", [m.id, threadId, u]);
    await t.query('update leader_mail_threads set last_message_at = $2 where id = $1', [threadId, m.created_at]);
    const sender = (await t.query('select display_name from app.leader_directory() where user_id = $1', [senderId])).rows[0]?.display_name ?? 'A leader';
    for (const u of [...toSet, ...ccSet]) await t.query(`select app.notify($1, 'leader.mail', $2, null, $3, '{}'::jsonb, $4)`, [u, `${sender}: ${subject}`, `/portal/leadership?thread=${threadId}`, `lmail:${m.id}:${u}`]);
    await notifyChange(t, 'leader_mail', threadId, { userIds: [...toSet, ...ccSet, senderId] });
    return m.id as string;
  }

  const body = z.string().trim().min(1).max(20000);
  app.post('/mail', { schema: { tags: ['leadership'], body: z.object({ subject: z.string().trim().min(1).max(160), to: z.array(uuid).min(1).max(200), cc: z.array(uuid).max(200).default([]), body }) } }, async (req, reply) => {
    const out = await app.db.tx(req.ctx(), async t => {
      const a = await requireLeader(req, t);
      const th = (await t.query('insert into leader_mail_threads(subject, created_by) values ($1,$2) returning id', [req.body.subject, a.userId])).rows[0];
      const mid = await deliver(t, th.id, req.body.subject, a.userId, req.body.body, req.body.to, req.body.cc);
      await audit(t, { actor: a.userId, action: 'leadership.mail_send', targetType: 'leader_mail_thread', targetId: th.id, detail: { to: req.body.to.length, cc: req.body.cc.length } });
      return { threadId: th.id, messageId: mid };
    });
    return reply.code(201).send(out);
  });

  // Reply goes to the person who wrote the last message; reply all adds everyone on it. To and CC can be changed by sending them.
  app.post('/mail/threads/:id/reply', { schema: { tags: ['leadership'], params: z.object({ id: uuid }), body: z.object({ body, replyAll: z.boolean().default(true),
    to: z.array(uuid).max(200).optional(), cc: z.array(uuid).max(200).optional() }) } }, async (req, reply) => {
    const out = await app.db.tx(req.ctx(), async t => {
      const a = await requireLeader(req, t);
      const th = (await t.query('select * from leader_mail_threads where id = $1', [req.params.id])).rows[0];
      if (!th) throw notFound('thread');
      let to = req.body.to, cc = req.body.cc;
      if (!to) {
        const last = (await t.query('select id, sender_id from leader_mail_messages where thread_id = $1 order by created_at desc limit 1', [th.id])).rows[0];
        const rec = (await t.query('select user_id, kind from leader_mail_recipients where message_id = $1', [last.id])).rows;
        to = last.sender_id === a.userId ? rec.filter(r => r.kind === 'to').map(r => r.user_id) : [last.sender_id, ...(req.body.replyAll ? rec.filter(r => r.kind === 'to').map(r => r.user_id) : [])];
        cc = req.body.replyAll ? rec.filter(r => r.kind === 'cc').map(r => r.user_id) : [];
      }
      const mid = await deliver(t, th.id, th.subject, a.userId, req.body.body, to, cc ?? []);
      await audit(t, { actor: a.userId, action: 'leadership.mail_reply', targetType: 'leader_mail_thread', targetId: th.id });
      return { threadId: th.id, messageId: mid };
    });
    return reply.code(201).send(out);
  });

  app.post('/mail/threads/:id/archive', { schema: { tags: ['leadership'], params: z.object({ id: uuid }), body: z.object({ archived: z.boolean() }) } }, async (req) => app.db.tx(req.ctx(), async t => {
    const a = await requireLeader(req, t);
    if (!(await t.query('select 1 from leader_mail_threads where id = $1', [req.params.id])).rowCount) throw notFound('thread');
    if (req.body.archived) await t.query('insert into leader_mail_archive(thread_id, user_id) values ($1,$2) on conflict (thread_id, user_id) do update set archived_at = now()', [req.params.id, a.userId]);
    else await t.query('delete from leader_mail_archive where thread_id = $1 and user_id = $2', [req.params.id, a.userId]);
    return { ok: true };
  }));
};
