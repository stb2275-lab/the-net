import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import { serializerCompiler, validatorCompiler, jsonSchemaTransform, hasZodFastifySchemaValidationErrors, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Config } from './config.js';
import { Db, type Ctx } from './db.js';
import { FieldCrypto } from './security/fieldcrypto.js';
import { hashToken, safeEqual } from './security/tokens.js';
import { ApiError, forbidden, notFound, unauthorized } from './lib/errors.js';
import { registerRoutes } from './routes/index.js';
import { Storage } from './lib/storage.js';
import type { JobQueue } from './jobs/queue.js';

export interface AuthState { userId: string; sessionId: string; mfa: boolean; client: 'web' | 'mobile'; via: 'cookie' | 'bearer' }

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthState | null;
    association: { id: string; slug: string; status: string } | null;
    ctx(): Ctx;
    requireUser(): AuthState;
  }
  interface FastifyInstance { db: Db; cfg: Config; crypto: FieldCrypto; storage: Storage; jobs: JobQueue; clearAssociationCache(): void }
}

export const SESSION_COOKIE = 'thenet_session';
export const CSRF_COOKIE = 'thenet_csrf';

export async function buildApp(cfg: Config, db: Db, jobs: JobQueue): Promise<FastifyInstance> {
  const app = Fastify({
    logger: cfg.NODE_ENV === 'test' ? false : { redact: ['req.headers.authorization', 'req.headers.cookie'] },
    trustProxy: true,
    bodyLimit: 1_000_000,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('db', db);
  app.decorate('cfg', cfg);
  app.decorate('crypto', new FieldCrypto(cfg.FIELD_ENCRYPTION_KEY));
  app.decorate('storage', new Storage(cfg));
  app.decorate('jobs', jobs);

  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } });
  await app.register(cookie);
  await app.register(cors, {
    origin: [cfg.PUBLIC_WEB_URL, ...cfg.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)],
    credentials: true,
    // The mobile app's web preview calls the API cross-origin; @fastify/cors allows only GET, HEAD and POST unless the methods are listed.
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });
  await app.register(rateLimit, { max: Number(process.env.RATE_LIMIT_MAX ?? 300), timeWindow: '1 minute', keyGenerator: r => r.auth?.userId ?? r.ip });
  await app.register(swagger, {
    openapi: { info: { title: 'THE NET API', version: '1.0.0', description: 'Shared authenticated API for THE NET website and mobile apps.' },
      components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE }, bearer: { type: 'http', scheme: 'bearer' } } } },
    transform: jsonSchemaTransform,
  });

  app.decorateRequest('auth', null);
  app.decorateRequest('association', null);
  app.decorateRequest('ctx', function (this: FastifyRequest): Ctx { return { userId: this.auth?.userId ?? null, mfa: !!this.auth?.mfa, associationId: this.association?.id ?? null }; });

  // Which association (network) the request works in: the x-thenet-association header (slug), else a verified custom domain,
  // else the founding network. This only picks the context. Every privilege is still checked against memberships and roles
  // inside that association, so naming another association never grants access to it.
  const assocCache = new Map<string, { v: { id: string; slug: string; status: string } | null; at: number }>();
  async function resolveAssoc(kind: 'slug' | 'domain', key: string) {
    const ck = kind + ':' + key; const hit = assocCache.get(ck);
    if (hit && Date.now() - hit.at < 30_000) return hit.v;
    const r = await db.app.query(kind === 'slug' ? 'select * from app.assoc_by_slug($1)' : 'select * from app.assoc_by_domain($1)', [key]);
    const v = r.rows[0] ?? null; assocCache.set(ck, { v, at: Date.now() }); return v;
  }
  app.decorate('clearAssociationCache', () => assocCache.clear());
  app.addHook('onRequest', async (req) => {
    const h = req.headers['x-thenet-association'];
    if (typeof h === 'string' && h) {
      const a = await resolveAssoc('slug', h.toLowerCase().slice(0, 60));
      if (!a) throw notFound('association');
      req.association = a; return;
    }
    const host = (req.hostname || '').split(':')[0]!.toLowerCase();
    if (host && host !== 'localhost') { const a = await resolveAssoc('domain', host); if (a) { req.association = a; return; } }
    req.association = await resolveAssoc('slug', cfg.DEFAULT_ASSOCIATION_SLUG);
  });
  app.decorateRequest('requireUser', function (this: FastifyRequest) { if (!this.auth) throw unauthorized(); return this.auth; });

  // One authentication system for web and mobile: an opaque session token, stored only as a SHA-256 hash.
  app.addHook('onRequest', async (req) => {
    const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const cookieTok = req.cookies[SESSION_COOKIE];
    const token = bearer ?? cookieTok;
    if (!token) return;
    const th = hashToken(token);
    const r = await db.app.query('select * from app.session_lookup($1)', [th]);
    const s = r.rows[0];
    if (!s || s.user_status !== 'active') return;
    req.auth = { userId: s.user_id, sessionId: s.session_id, mfa: !!s.mfa_verified_at, client: s.client, via: bearer ? 'bearer' : 'cookie' };
    // Sliding idle expiry, capped by the absolute expiry.
    // Privileged users get a short idle timeout.
    const idleMin = s.is_admin ? cfg.ADMIN_SESSION_IDLE_MINUTES : cfg.SESSION_IDLE_MINUTES;
    await db.tx({ userId: s.user_id, mfa: false }, t => t.query(
      `update sessions set last_seen_at = now(), idle_expires_at = least(absolute_expires_at, now() + make_interval(mins => $2)) where id = $1 and last_seen_at < now() - interval '1 minute'`,
      [s.session_id, idleMin]));
  });

  // CSRF protection for cookie sessions: double-submit token plus an Origin check. Bearer tokens are not sent automatically by browsers.
  app.addHook('preHandler', async (req) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    if (!req.cookies[SESSION_COOKIE] || req.headers.authorization) return;
    const origin = req.headers.origin;
    const allowed = [cfg.PUBLIC_WEB_URL, ...cfg.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)];
    if (origin && !allowed.includes(origin)) throw forbidden('bad_origin');
    const h = req.headers['x-csrf-token'];
    const c = req.cookies[CSRF_COOKIE];
    if (typeof h !== 'string' || !c || !safeEqual(h, c)) throw forbidden('csrf_failed', 'Refresh the page and try again.');
  });

  app.setErrorHandler((err, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({ error: 'invalid_input', message: 'Some fields are missing or invalid.', fields: err.validation.map(v => ({ path: v.instancePath, message: v.message })) });
    }
    if (err instanceof ApiError) return reply.code(err.status).send({ error: err.code, message: err.message, detail: err.detail });
    const pgCode = (err as { code?: string }).code;
    if (pgCode === '42501') return reply.code(403).send({ error: 'forbidden', message: 'You do not have permission to do that.' });
    if (pgCode === '23502' && /association_required/.test((err as Error).message)) return reply.code(400).send({ error: 'association_required', message: 'Choose a network first.' });
    // RR-190: sponsor package rules enforced in the database (tier full, category taken) come back as a 409 with the rule's own wording.
    if (pgCode === 'P0001' && /^sponsor_[a-z_]+$/.test((err as Error).message)) return reply.code(409).send({ error: (err as Error).message, message: (err as { hint?: string }).hint ?? 'That sponsorship is not available.' });
    if (pgCode === '23505') return reply.code(409).send({ error: 'duplicate', message: 'That record already exists.' });
    if (pgCode === '23514' || pgCode === '22P02' || pgCode === '23503') return reply.code(400).send({ error: 'invalid_input', message: 'Some fields are invalid.' });
    // RR-177: a request Fastify cannot read (an empty JSON body, a body that is not JSON, the wrong content type, a body that is too large)
    // is the caller's mistake, so it answers with Fastify's own 4xx status and not as a server error.
    const sc = (err as { statusCode?: number }).statusCode; const fc = (err as { code?: string }).code ?? '';
    if (sc && sc >= 400 && sc < 500 && sc !== 429 && fc.startsWith('FST_')) return reply.code(sc).send({ error: 'bad_request', message: 'The request could not be read. Send a JSON body, or no content type when there is no body.' });
    if ((err as { statusCode?: number }).statusCode === 429) return reply.code(429).send({ error: 'rate_limited', message: 'Too many requests. Wait a moment and try again.' });
    req.log.error(err);
    return reply.code(500).send({ error: 'server_error', message: 'Something went wrong on our side.' });
  });

  app.get('/health', { schema: { hide: true } }, async () => {
    await db.app.query('select 1');
    return { ok: true };
  });

  await registerRoutes(app);
  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
