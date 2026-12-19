import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { hashPassword, verifyPassword, passwordProblem, dummyHash } from '../../security/password.js';
import { newToken, hashToken } from '../../security/tokens.js';
import { newTotpSecret, verifyTotp, otpauthUri } from '../../security/totp.js';
import { audit } from '../../lib/audit.js';
import { enqueue } from '../../lib/outbox.js';
import { bad, unauthorized, conflict } from '../../lib/errors.js';
import { SESSION_COOKIE, CSRF_COOKIE } from '../../app.js';
import type { Tx } from '../../db.js';

const email = z.string().trim().toLowerCase().email().max(254);
const locale = z.enum(['en', 'es']);

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const cfg = app.cfg;
  const secureCookies = cfg.NODE_ENV === 'production' || cfg.NODE_ENV === 'staging';

  async function startSession(t: Tx, req: FastifyRequest, reply: FastifyReply, userId: string, client: 'web' | 'mobile') {
    const token = newToken();
    await t.query(
      `insert into sessions(user_id, token_hash, client, idle_expires_at, absolute_expires_at, ip, user_agent)
       values ($1,$2,$3, now() + make_interval(mins => $4), now() + make_interval(days => $5), $6, $7)`,
      [userId, hashToken(token), client, cfg.SESSION_IDLE_MINUTES, cfg.SESSION_ABSOLUTE_DAYS, req.ip, String(req.headers['user-agent'] ?? '').slice(0, 300)]);
    if (client === 'web') {
      const csrf = newToken(18);
      reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, secure: secureCookies, sameSite: 'lax', path: '/', maxAge: cfg.SESSION_ABSOLUTE_DAYS * 86400 });
      reply.setCookie(CSRF_COOKIE, csrf, { httpOnly: false, secure: secureCookies, sameSite: 'lax', path: '/', maxAge: cfg.SESSION_ABSOLUTE_DAYS * 86400 });
      return { csrfToken: csrf };
    }
    // Mobile keeps the token in the device keychain or keystore through expo-secure-store.
    return { token };
  }

  app.post('/register', {
    // Ten new accounts per hour from one address by default; a development or test host may raise it with REGISTER_LIMIT_PER_HOUR.
    config: { rateLimit: { max: Number(process.env.REGISTER_LIMIT_PER_HOUR ?? 10), timeWindow: '1 hour' } },
    schema: { tags: ['auth'], body: z.object({ email, password: z.string(), displayName: z.string().trim().min(1).max(120), locale: locale.default('en'),
      timeZone: z.string().max(64).default('America/Chicago'), client: z.enum(['web', 'mobile']).default('web') }) },
  }, async (req, reply) => {
    const b = req.body;
    const prob = passwordProblem(b.password, b.email);
    if (prob) throw bad(prob, 'Choose a password of at least 12 characters that does not contain your email name.');
    try { Intl.DateTimeFormat(undefined, { timeZone: b.timeZone }); } catch { throw bad('bad_time_zone'); }
    const exists = (await app.db.app.query('select app.email_exists($1) as e', [b.email])).rows[0]?.e;
    if (exists) throw conflict('email_taken', 'An account with that email already exists. Sign in or reset your password.');
    const id = randomUUID();
    const hash = await hashPassword(b.password);
    const out = await app.db.tx({ userId: id, mfa: false }, async t => {
      await t.query('insert into users(id, email, password_hash, display_name, locale, time_zone) values ($1,$2,$3,$4,$5,$6)', [id, b.email, hash, b.displayName, b.locale, b.timeZone]);
      const vt = newToken();
      await t.query(`insert into auth_tokens(user_id, purpose, token_hash, expires_at) values ($1,'verify_email',$2, now() + interval '24 hours')`, [id, hashToken(vt)]);
      await enqueue(t, { userId: id, channel: 'email', to: b.email, template: 'verify_email', locale: b.locale,
        vars: { name: b.displayName, link: `${cfg.PUBLIC_WEB_URL}/verify-email?token=${vt}` }, dedupeKey: `verify:${id}:${hashToken(vt).slice(0, 16)}` });
      await audit(t, { actor: id, action: 'user.register', targetType: 'user', targetId: id, ip: req.ip });
      return startSession(t, req, reply, id, b.client);
    });
    return reply.code(201).send({ userId: id, ...out });
  });

  app.post('/login', {
    config: { rateLimit: { max: Number(process.env.LOGIN_LIMIT_PER_15_MIN ?? 20), timeWindow: '15 minutes' } },
    schema: { tags: ['auth'], body: z.object({ email, password: z.string().max(256), client: z.enum(['web', 'mobile']).default('web') }) },
  }, async (req, reply) => {
    const b = req.body;
    const u = (await app.db.app.query('select * from app.login_lookup($1)', [b.email])).rows[0];
    const ok = u?.password_hash ? await verifyPassword(u.password_hash, b.password) : (await verifyPassword(await dummyHash(), b.password), false);
    if (!u) throw unauthorized('invalid_credentials');
    if (u.locked_until && new Date(u.locked_until) > new Date()) throw unauthorized('account_locked');
    await app.db.app.query('select app.record_login($1,$2)', [u.id, ok]);
    if (!ok) throw unauthorized('invalid_credentials');
    if (u.status !== 'active') throw unauthorized('account_' + u.status);
    const out = await app.db.tx({ userId: u.id, mfa: false }, async t => {
      await audit(t, { actor: u.id, action: 'user.login', targetType: 'user', targetId: u.id, ip: req.ip, detail: { client: b.client } });
      return startSession(t, req, reply, u.id, b.client);
    });
    return { userId: u.id, mfaRequired: !!u.mfa_enabled, ...out };
  });

  app.post('/logout', { schema: { tags: ['auth'] } }, async (req, reply) => {
    const a = req.requireUser();
    await app.db.tx(req.ctx(), t => t.query('update sessions set revoked_at = now() where id = $1', [a.sessionId]));
    reply.clearCookie(SESSION_COOKIE, { path: '/' }).clearCookie(CSRF_COOKIE, { path: '/' });
    return { ok: true };
  });

  // RR-196 (click test W-02): which of the named office permissions this session holds, so pages show office controls only to the
  // people who can use them. The server still checks each action; this only decides what is shown.
  app.get('/permissions', { schema: { tags: ['auth'], querystring: z.object({ perms: z.string().regex(/^[a-z_.]+(,[a-z_.]+){0,29}$/) }) } }, async (req) => {
    const a = req.requireUser();
    const list = [...new Set(req.query.perms.split(','))];
    if (!a.mfa) return { mfa: false, perms: Object.fromEntries(list.map(p => [p, false])) };
    return app.db.tx(req.ctx(), async t => {
      const r = (await t.query('select p, app.has_perm(p) ok from unnest($1::text[]) p', [list])).rows;
      return { mfa: true, perms: Object.fromEntries(r.map(x => [x.p, !!x.ok])) };
    });
  });

  app.get('/me', { schema: { tags: ['auth'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const u = (await t.query(`select u.id, u.email, u.display_name, u.headline, u.locale, u.time_zone, u.email_verified_at, (m.enabled_at is not null) as mfa_enabled
        from users u left join user_mfa m on m.user_id = u.id where u.id = $1`, [a.userId])).rows[0];
      const biz = (await t.query(`select b.id, b.slug, b.display_name, app.business_verification_state(b.id) verification_status, bm.role, ms.status as membership_status, ms.plan_id
        from business_members bm join businesses b on b.id = bm.business_id left join memberships ms on ms.business_id = b.id
        where bm.user_id = $1 and bm.status = 'active' order by b.display_name`, [a.userId])).rows;
      const roles = (await t.query(`select r.key, r.permissions from admin_role_assignments a join admin_roles r on r.id = a.role_id where a.user_id = $1 and a.revoked_at is null`, [a.userId])).rows;
      const member = (await t.query('select app.active_member() as m')).rows[0]?.m;
      const audience = roles.length ? 'administrator' : member ? 'active_member'
        : biz.some(x => x.membership_status === 'suspended') ? 'suspended_member' : biz.length ? 'applicant' : 'registered_visitor';
      return { user: { id: u.id, email: u.email, displayName: u.display_name, headline: u.headline, locale: u.locale, timeZone: u.time_zone,
        emailVerified: !!u.email_verified_at, mfaEnabled: u.mfa_enabled }, session: { mfaVerified: a.mfa, client: a.client },
        businesses: biz.map(x => ({ id: x.id, slug: x.slug, name: x.display_name, role: x.role, verification: x.verification_status, membershipStatus: x.membership_status ?? null })),
        adminRoles: roles.map(r => r.key), audience };
    });
  });

  app.patch('/me', { schema: { tags: ['auth'], body: z.object({ displayName: z.string().trim().min(1).max(120).optional(), headline: z.string().max(200).nullable().optional(),
    locale: locale.optional(), timeZone: z.string().max(64).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.timeZone) { try { Intl.DateTimeFormat(undefined, { timeZone: b.timeZone }); } catch { throw bad('bad_time_zone'); } }
    await app.db.tx(req.ctx(), t => t.query(`update users set display_name = coalesce($2, display_name), headline = case when $3::boolean then $4 else headline end,
      locale = coalesce($5, locale), time_zone = coalesce($6, time_zone) where id = $1`, [a.userId, b.displayName ?? null, b.headline !== undefined, b.headline ?? null, b.locale ?? null, b.timeZone ?? null]));
    return { ok: true };
  });

  app.post('/verify-email', { schema: { tags: ['auth'], body: z.object({ token: z.string().min(20).max(100) }) } }, async (req) => {
    const th = hashToken(req.body.token);
    const uid = (await app.db.app.query(`select app.token_lookup($1,'verify_email') as u`, [th])).rows[0]?.u;
    if (!uid) throw bad('token_invalid', 'That link has expired or was already used.');
    await app.db.tx({ userId: uid, mfa: false }, async t => {
      await t.query('update auth_tokens set used_at = now() where token_hash = $1', [th]);
      await t.query('update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [uid]);
      await audit(t, { actor: uid, action: 'user.email_verified', targetType: 'user', targetId: uid });
    });
    return { ok: true };
  });

  app.post('/password/forgot', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['auth'], body: z.object({ email }) } }, async (req) => {
    const u = (await app.db.app.query('select * from app.login_lookup($1)', [req.body.email])).rows[0];
    // The response is identical whether or not the account exists.
    if (u && u.status === 'active') {
      const tok = newToken();
      await app.db.tx({ userId: u.id, mfa: false }, async t => {
        const p = (await t.query('select display_name, locale from users where id = $1', [u.id])).rows[0];
        await t.query(`insert into auth_tokens(user_id, purpose, token_hash, expires_at) values ($1,'reset_password',$2, now() + interval '1 hour')`, [u.id, hashToken(tok)]);
        await enqueue(t, { userId: u.id, channel: 'email', to: req.body.email, template: 'reset_password', locale: p.locale,
          vars: { name: p.display_name, link: `${cfg.PUBLIC_WEB_URL}/reset-password?token=${tok}` }, dedupeKey: `reset:${hashToken(tok).slice(0, 24)}` });
        await audit(t, { actor: u.id, action: 'user.password_reset_requested', targetType: 'user', targetId: u.id, ip: req.ip });
      });
    }
    return { ok: true };
  });

  app.post('/password/reset', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } }, schema: { tags: ['auth'], body: z.object({ token: z.string().min(20).max(100), password: z.string() }) } }, async (req) => {
    const th = hashToken(req.body.token);
    const uid = (await app.db.app.query(`select app.token_lookup($1,'reset_password') as u`, [th])).rows[0]?.u;
    if (!uid) throw bad('token_invalid', 'That link has expired or was already used.');
    await app.db.tx({ userId: uid, mfa: false }, async t => {
      const e = (await t.query('select email from users where id = $1', [uid])).rows[0].email;
      const prob = passwordProblem(req.body.password, e); if (prob) throw bad(prob);
      await t.query('update auth_tokens set used_at = now() where token_hash = $1', [th]);
      await t.query('update users set password_hash = $2, failed_logins = 0, locked_until = null where id = $1', [uid, await hashPassword(req.body.password)]);
      // A password reset signs out every existing session.
      await t.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [uid]);
      await audit(t, { actor: uid, action: 'user.password_reset', targetType: 'user', targetId: uid, ip: req.ip });
    });
    return { ok: true };
  });

  // Multifactor authentication (TOTP authenticator apps)
  app.post('/mfa/setup', { schema: { tags: ['auth'] } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const cur = (await t.query('select enabled_at from user_mfa where user_id = $1', [a.userId])).rows[0];
      if (cur?.enabled_at) throw conflict('mfa_already_enabled');
      const secret = newTotpSecret();
      const e = (await t.query('select email from users where id = $1', [a.userId])).rows[0].email;
      await t.query(`insert into user_mfa(user_id, totp_secret_enc) values ($1,$2) on conflict (user_id) do update set totp_secret_enc = excluded.totp_secret_enc, enabled_at = null`,
        [a.userId, app.crypto.encrypt(secret, 'mfa:' + a.userId)]);
      return { secret, otpauthUri: otpauthUri(secret, e) };
    });
  });

  app.post('/mfa/enable', { schema: { tags: ['auth'], body: z.object({ code: z.string() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select totp_secret_enc, enabled_at from user_mfa where user_id = $1', [a.userId])).rows[0];
      if (!m || m.enabled_at) throw bad('mfa_not_pending');
      if (!verifyTotp(app.crypto.decrypt(m.totp_secret_enc, 'mfa:' + a.userId), req.body.code)) throw bad('mfa_code_invalid', 'That code did not match. Check the time on your phone and try again.');
      const codes = Array.from({ length: 10 }, () => newToken(8).replace(/[-_]/g, 'x').slice(0, 10));
      await t.query('update user_mfa set enabled_at = now(), recovery_code_hashes = $2 where user_id = $1', [a.userId, codes.map(hashToken)]);
      await t.query('update sessions set mfa_verified_at = now() where id = $1', [a.sessionId]);
      await audit(t, { actor: a.userId, action: 'user.mfa_enabled', targetType: 'user', targetId: a.userId, ip: req.ip });
      return { recoveryCodes: codes };
    });
  });

  app.post('/mfa/verify', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } }, schema: { tags: ['auth'], body: z.object({ code: z.string().max(20) }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select totp_secret_enc, enabled_at, recovery_code_hashes from user_mfa where user_id = $1', [a.userId])).rows[0];
      if (!m?.enabled_at) throw bad('mfa_not_enabled');
      const code = req.body.code.trim();
      let used: 'totp' | 'recovery' | null = null;
      if (verifyTotp(app.crypto.decrypt(m.totp_secret_enc, 'mfa:' + a.userId), code)) used = 'totp';
      else if ((m.recovery_code_hashes as string[]).includes(hashToken(code))) {
        used = 'recovery';
        await t.query('update user_mfa set recovery_code_hashes = array_remove(recovery_code_hashes, $2) where user_id = $1', [a.userId, hashToken(code)]);
      }
      await audit(t, { actor: a.userId, action: used ? 'user.mfa_verified' : 'user.mfa_failed', targetType: 'user', targetId: a.userId, ip: req.ip, detail: { method: used } });
      if (!used) throw bad('mfa_code_invalid', 'That code did not match.');
      await t.query('update sessions set mfa_verified_at = now() where id = $1', [a.sessionId]);
      return { ok: true, method: used };
    });
  });

  app.get('/sessions', { schema: { tags: ['auth'] } }, async (req) => {
    const a = req.requireUser();
    const r = await app.db.tx(req.ctx(), t => t.query(`select id, client, created_at, last_seen_at, user_agent from sessions where user_id = $1 and revoked_at is null and absolute_expires_at > now() order by last_seen_at desc`, [a.userId]));
    return { sessions: r.rows.map(s => ({ id: s.id, client: s.client, createdAt: s.created_at, lastSeenAt: s.last_seen_at, userAgent: s.user_agent, current: s.id === a.sessionId })) };
  });

  app.delete('/sessions/:id', { schema: { tags: ['auth'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    req.requireUser();
    await app.db.tx(req.ctx(), t => t.query('update sessions set revoked_at = now() where id = $1', [req.params.id]));
    return { ok: true };
  });
};
