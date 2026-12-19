// RR-216 (V30 0050): daily and weekly notification digests go to the outbox once, and the message readiness check
// classifies waiting messages without sending anything. A business sees only its own counts.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';
import { queueNotificationDigests, evaluateOutboundReadiness } from '../src/lib/operations/communications.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let other: M; let reader: User;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Lifecycle Digest Owner Co'); other = await makeActiveMember(t, admin, 'Lifecycle Other Co'); reader = await register(t, 'Lifecycle Reader');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Notification digests and message readiness', () => {
  it('queues one daily digest email with the count and never repeats it', async () => {
    const u = reader.id;
    await t.db.system(async s => {
      await s.query('update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [u]);
      await s.query(`insert into notification_settings(user_id, digest_hour) values ($1, 0) on conflict (user_id) do update set digest_hour = 0, quiet_start = null, quiet_end = null`, [u]);
      await s.query(`insert into notification_preferences(user_id, event_key, channel, mode) values ($1, 'membership.status', 'email', 'daily') on conflict (user_id, event_key, channel) do update set mode = 'daily'`, [u]);
      for (const k of ['one', 'two']) await s.query(`insert into notifications(user_id, event_key, title, body, dedupe_key, created_at) values ($1, 'membership.status', 'Status', 'Private detail ${k}', $2, now() - interval '1 day')`, [u, 'lifecycle-test-' + k + '-' + u]);
    });
    await queueNotificationDigests(t.db, t.cfg);
    const sent = (await t.db.system(s => s.query(`select template_key, to_address, body_text, status from outbound_messages where user_id = $1 and template_key like 'notification_digest_%'`, [u]))).rows;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ template_key: 'notification_digest_daily', to_address: reader.email, status: 'queued' });
    expect(sent[0].body_text).toMatch(/^You have 2 unread updates\. Sign in to see them: http.*\/portal\/notifications$/);
    expect(sent[0].body_text).not.toMatch(/Private detail/);
    await queueNotificationDigests(t.db, t.cfg);
    expect((await t.db.system(s => s.query(`select count(*)::int n from outbound_messages where user_id = $1 and template_key like 'notification_digest_%'`, [u]))).rows[0].n).toBe(1);
    expect((await t.db.system(s => s.query(`select count(*)::int n from notification_digest_items i join notifications n on n.id = i.notification_id where n.user_id = $1`, [u]))).rows[0].n).toBe(2);
  });

  it('classifies a waiting CRM message, shows counts to its own business only, and sends nothing', async () => {
    const c = (await t.app.inject({ method: 'POST', url: `/v1/crm/${a.business.id}/contacts`, headers: a.user.auth, payload: { firstName: 'Readiness', lastName: 'Contact', email: `ready-${Date.now()}@example.org`, allowDuplicate: true } })).json();
    const contactId = c.contact?.id ?? c.id;
    const email = (await t.db.system(s => s.query('select email from crm_contacts where id = $1', [contactId]))).rows[0].email;
    const id = (await t.db.system(s => s.query(`insert into outbound_messages(business_id, crm_contact_id, channel, to_address, template_key, body_text, dedupe_key)
      values ($1, $2, 'email', $3, 'crm_campaign', 'Hello', $4) returning id`, [a.business.id, contactId, email, 'readiness-test-' + contactId]))).rows[0].id;
    // Each pass checks up to 250 waiting messages, oldest check first, so a shared test database can need several passes.
    for (let i = 0; i < 40; i++) {
      await evaluateOutboundReadiness(t.db);
      if ((await t.db.system(s => s.query('select 1 from outbound_readiness where message_id = $1', [id]))).rowCount) break;
    }
    const row = (await t.db.system(s => s.query('select r.disposition, r.reason, m.status, m.sent_at, m.attempts from outbound_readiness r join outbound_messages m on m.id = r.message_id where r.message_id = $1', [id]))).rows[0];
    expect(['ready_for_provider', 'blocked', 'deferred']).toContain(row.disposition);
    expect(row).toMatchObject({ status: 'queued', sent_at: null, attempts: 0 });
    const r = await t.app.inject({ method: 'GET', url: `/v1/crm/${a.business.id}/marketing/delivery-readiness`, headers: a.user.auth });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.externalDeliveryEnabled).toBe(false);
    expect(body.counts.find((x: any) => x.reason === row.reason && x.disposition === row.disposition)?.total).toBeGreaterThanOrEqual(1);
    expect((await t.app.inject({ method: 'GET', url: `/v1/crm/${a.business.id}/marketing/delivery-readiness`, headers: other.user.auth })).statusCode).toBe(403);
  });
});
