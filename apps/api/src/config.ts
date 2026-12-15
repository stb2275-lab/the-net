import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  DATABASE_URL_OWNER: z.string().min(1),
  PUBLIC_WEB_URL: z.string().url(),
  // The association a request works in when it names none (no header, no verified custom domain). The founding network.
  DEFAULT_ASSOCIATION_SLUG: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).default('the-net'),
  API_PUBLIC_URL: z.string().url(),
  CORS_ORIGINS: z.string().default(''),
  FIELD_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/, 'FIELD_ENCRYPTION_KEY must be 32 bytes as 64 hex characters'),
  SESSION_IDLE_MINUTES: z.coerce.number().default(60 * 24 * 7),
  SESSION_ABSOLUTE_DAYS: z.coerce.number().default(30),
  ADMIN_SESSION_IDLE_MINUTES: z.coerce.number().default(30),
  // Feature switches. Each defaults to off so nothing reaches the public, a payment network or a phone until an administrator turns it on.
  PAYMENTS_LIVE: z.enum(['off', 'test', 'live']).default('off'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  COMMUNICATIONS_MODE: z.enum(['outbox_only', 'sandbox', 'production']).default('outbox_only'),
  PUBLIC_INDEXING: z.enum(['off', 'on']).default('off'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  MEDIA_PUBLIC_BASE_URL: z.string().url().optional(),
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().default(3310),
  MALWARE_SCAN: z.enum(['required', 'skip_in_development']).default('required'),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-sonnet-5-5'),
  // Phone answering for the legal information voice agent. Only off or test exist here: there is no live setting until the owner approves a phone provider.
  VOICE_MODE: z.enum(['off', 'test']).default('off'),
  TWILIO_AUTH_TOKEN: z.string().optional(),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) {
    const msg = r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuration is incomplete:\n${msg}`);
  }
  const c = r.data;
  if (c.NODE_ENV === 'production' && c.PAYMENTS_LIVE === 'live' && (!c.STRIPE_SECRET_KEY?.startsWith('sk_live_') || !c.STRIPE_WEBHOOK_SECRET))
    throw new Error('Live payments need a live Stripe secret key and webhook secret.');
  if (c.PAYMENTS_LIVE === 'test' && c.STRIPE_SECRET_KEY && !c.STRIPE_SECRET_KEY.startsWith('sk_test_'))
    throw new Error('PAYMENTS_LIVE=test requires a Stripe test key.');
  if ((c.NODE_ENV === 'production' || c.NODE_ENV === 'staging') && c.MALWARE_SCAN !== 'required') throw new Error('Malware scanning cannot be skipped outside development.');
  return c;
}
