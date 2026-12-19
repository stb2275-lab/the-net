// RR-230 (V30I-0679, V30I-0729, S25-0873): the redacted outside service inventory, ported from V30 GET /v1/admin/integrations.
// It reports each service's mode, whether its credentials are set on the host (never the values), whether an emergency control pauses it,
// and providerVerified false, because it never contacts a provider. Only security.manage may read it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let moderator: User; let member: User;
const n = Math.random().toString(36).slice(2, 7);
const get = (u: User) => t.app.inject({ method: 'GET', url: '/v1/admin/integrations', headers: u.auth });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); moderator = await makeAdmin(t, 'content_moderator');
  member = (await makeActiveMember(t, admin, `Inventory Member ${n}`)).user;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Outside service inventory', () => {
  it('lists every service with mode, credentials set, pause and an unverified connection, and no secret values', async () => {
    const r = await get(admin);
    expect(r.statusCode, r.body).toBe(200);
    const d = r.json();
    expect(d.externalDeliveryEnabled).toBe(false);
    expect(d.integrations.map((x: any) => x.key)).toEqual(['payments', 'communications', 'storage', 'malware', 'voice', 'ai', 'indexing']);
    for (const x of d.integrations) {
      expect(Object.keys(x).sort()).toEqual(['configured', 'detail', 'key', 'label', 'mode', 'note', 'paused', 'providerVerified']);
      expect(x.providerVerified).toBe(false);
      expect(typeof x.configured).toBe('boolean');
    }
    expect(d.integrations.find((x: any) => x.key === 'communications')).toMatchObject({ mode: 'outbox_only', configured: false });
    expect(d.integrations.find((x: any) => x.key === 'ai').configured).toBe(false);
    for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'S3_SECRET_ACCESS_KEY', 'TWILIO_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'FIELD_ENCRYPTION_KEY']) {
      const v = (t.cfg as any)[k]; if (v) expect(r.body).not.toContain(v);
    }
  });

  it('shows an emergency pause', async () => {
    await t.db.system(x => x.query(`update platform_controls set enabled = true where key = 'payments.paused'`));
    try {
      expect((await get(admin)).json().integrations.find((x: any) => x.key === 'payments').paused).toBe(true);
    } finally { await t.db.system(x => x.query(`update platform_controls set enabled = false where key = 'payments.paused'`)); }
  });

  it('refuses people without security.manage', async () => {
    expect((await get(moderator)).statusCode).toBe(403);
    expect((await get(member)).statusCode).toBe(403);
  });
});
