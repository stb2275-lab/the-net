import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

// Steven, 16 December 2026: "we need admin messages inside the CRM unlimited members".
// An administrator messages any number of members from the CRM. Delivery is in the app only, members can reply,
// and the office sees who read it and every reply.
let t: TestApp; let admin: User; let support: User; let a: { user: User; businessId: string }; let b: { user: User; businessId: string }; let outsider: User;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t, 'membership_admin');
  support = await makeAdmin(t, 'events_admin');
  const m1 = await makeActiveMember(t, admin, 'Office Message One');
  const m2 = await makeActiveMember(t, admin, 'Office Message Two');
  a = { user: m1.user, businessId: m1.business.id };
  b = { user: m2.user, businessId: m2.business.id };
  outsider = await register(t, 'Not A Member');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('admin messages from the CRM', () => {
  it('only administrators who hold members.message can send', async () => {
    const body = { subject: 'Hello', body: 'Welcome', audience: { kind: 'all' } };
    expect((await inj(a.user, 'POST', '/v1/admin-messages', body)).statusCode).toBe(403);
    expect((await inj(support, 'POST', '/v1/admin-messages', body)).statusCode).toBe(403);
    expect((await inj(admin, 'GET', '/v1/admin-messages/audience-options')).statusCode).toBe(200);
  });

  it('has no recipient limit: chosen members beyond fifty are all delivered', async () => {
    const ids = (await t.db.system(async s => {
      const assoc = (await s.query(`select id from associations where slug = 'the-net'`)).rows[0].id;
      const out: string[] = [];
      for (let i = 0; i < 120; i++) {
        const u = (await s.query(`insert into users(email, display_name) values ($1,$2) returning id`, [`bulk${i}-${Date.now()}@example.test`, `Bulk Member ${i}`])).rows[0].id;
        const bz = (await s.query(`insert into businesses(slug, legal_name, display_name, association_id) values ($1,$2,$2,$3) returning id`, [`bulk-member-${i}-${Date.now()}`, `Bulk Member ${i} LLC`, assoc])).rows[0].id;
        await s.query(`insert into business_members(business_id, user_id, role) values ($1,$2,'owner')`, [bz, u]);
        await s.query(`insert into memberships(business_id, status, association_id) values ($1,'active',$2)`, [bz, assoc]);
        out.push(bz);
      }
      return out;
    }));
    const chosen = [...ids, a.businessId];
    const pv = await inj(admin, 'POST', '/v1/admin-messages/preview', { audience: { kind: 'chosen', businessIds: chosen } });
    expect(pv.json()).toEqual({ recipients: 121, businesses: 121 });
    const r = await inj(admin, 'POST', '/v1/admin-messages', { subject: 'Membership drive update', body: 'The drive runs through August.', audience: { kind: 'chosen', businessIds: chosen } });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().recipients).toBe(121);
    const n = (await t.db.system(s => s.query(`select count(*)::int c from notifications where event_key = 'admin.message' and dedupe_key like $1`, [`amsg:${r.json().id}:%`]))).rows[0].c;
    expect(n).toBe(121);
  });

  it('reaches every member in standing with "all" and leaves out people who are not members', async () => {
    const r = await inj(admin, 'POST', '/v1/admin-messages', { subject: 'Board meeting', body: 'The board meets Thursday at 6 PM.', audience: { kind: 'all' } });
    expect(r.statusCode, r.body).toBe(201);
    const inbox = async (u: User) => (await inj(u, 'GET', '/v1/admin-messages/inbox')).json().messages as any[];
    expect((await inbox(a.user)).some(m => m.id === r.json().id && m.unread)).toBe(true);
    expect((await inbox(b.user)).some(m => m.id === r.json().id)).toBe(true);
    expect((await inbox(outsider)).length).toBe(0);
    expect((await inj(outsider, 'GET', `/v1/admin-messages/inbox/${r.json().id}`)).statusCode).toBe(404);
  });

  it('lets a member read and reply, and the office sees read status and the reply', async () => {
    const r = (await inj(admin, 'POST', '/v1/admin-messages', { subject: 'Dues question', body: 'Please confirm your billing contact.', audience: { kind: 'chosen', businessIds: [a.businessId, b.businessId] } })).json();
    const read = (await inj(a.user, 'GET', `/v1/admin-messages/inbox/${r.id}`)).json();
    expect(read.message).toMatchObject({ subject: 'Dues question', body: 'Please confirm your billing contact.' });
    expect((await inj(a.user, 'POST', `/v1/admin-messages/inbox/${r.id}/reply`, { body: 'Billing goes to our office manager.' })).statusCode).toBe(201);
    const list = (await inj(admin, 'GET', '/v1/admin-messages')).json().messages.find((m: any) => m.id === r.id);
    expect(list).toMatchObject({ recipients: 2, read: 1, replies: 1, unreadReplies: 1 });
    const d = (await inj(admin, 'GET', `/v1/admin-messages/${r.id}`)).json();
    expect(d.recipients.find((x: any) => x.userId === a.user.id).readAt).not.toBeNull();
    expect(d.recipients.find((x: any) => x.userId === b.user.id).readAt).toBeNull();
    expect(d.replies[0]).toMatchObject({ memberUserId: a.user.id, fromMember: true, body: 'Billing goes to our office manager.' });
    expect((await inj(admin, 'POST', `/v1/admin-messages/${r.id}/replies`, { memberUserId: a.user.id, body: 'Thank you, updated.' })).statusCode).toBe(201);
    const thread = (await inj(a.user, 'GET', `/v1/admin-messages/inbox/${r.id}`)).json().replies;
    expect(thread.map((x: any) => [x.fromMe, x.body])).toEqual([[true, 'Billing goes to our office manager.'], [false, 'Thank you, updated.']]);
    expect((await inj(b.user, 'GET', `/v1/admin-messages/inbox/${r.id}`)).json().replies).toEqual([]);
    expect((await inj(admin, 'GET', '/v1/admin-messages')).json().messages.find((m: any) => m.id === r.id).unreadReplies).toBe(0);
  });

  it('stores the message text encrypted and records an audit entry', async () => {
    const r = (await inj(admin, 'POST', '/v1/admin-messages', { subject: 'Private note', body: 'Encrypted body text 42', audience: { kind: 'chosen', businessIds: [b.businessId] } })).json();
    const row = (await t.db.system(s => s.query('select body_enc from admin_messages where id = $1', [r.id]))).rows[0];
    expect(row.body_enc).not.toContain('Encrypted body text 42');
    const au = (await t.db.system(s => s.query(`select detail from audit_log where action = 'admin_message.sent' and target_id = $1`, [r.id]))).rows[0];
    expect(au.detail.recipients).toBe(1);
  });

  it('refuses an empty audience', async () => {
    const r = await inj(admin, 'POST', '/v1/admin-messages', { subject: 'x', body: 'y', audience: { kind: 'chosen', businessIds: [] } });
    expect(r.statusCode).toBe(400);
  });
});
