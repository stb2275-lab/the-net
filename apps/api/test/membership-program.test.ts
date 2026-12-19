import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeAdmin, enableMfa, industryId, uniq, type TestApp, type User } from './helpers.js';
import { productFor } from '../src/lib/access.js';
import { addMonthsClamped } from '../src/lib/waiver.js';

let t: TestApp; let platform: User; let slug: string; let owner: User;
const H = (u: User | null) => ({ ...(u ? u.auth : {}), 'x-thenet-association': slug });
const post = (u: User | null, url: string, payload: unknown) => t.app.inject({ method: 'POST', url, headers: H(u), payload: payload as any });
const get = (u: User | null, url: string) => t.app.inject({ method: 'GET', url, headers: H(u) });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

async function inviteToken(email: string) {
  const m = (await t.db.system(s => s.query(`select body_text from outbound_messages where to_address = $1 order by created_at desc limit 1`, [email.toLowerCase()]))).rows[0];
  return /token=([A-Za-z0-9_-]+)/.exec(m.body_text)![1]!;
}
async function member(name: string) {
  const u = await register(t, name + ' Owner');
  const b = await post(u, '/v1/businesses', { legalName: name + ' LLC', displayName: name, primaryIndustryId: await industryId(t), city: 'Dallas', region: 'TX', servicesText: 'Commercial roofing and repair' });
  const ap = await post(u, '/v1/membership/applications', { businessId: b.json().id, attest: true });
  expect((await post(owner, `/v1/admin/applications/${ap.json().applicationId}/decision`, { decision: 'approve', payOutside: 'Pays the office by check' })).statusCode).toBe(200);
  return { user: u, businessId: b.json().id as string };
}

beforeAll(async () => {
  t = await makeApp(); platform = await makeAdmin(t);
  slug = uniq('drv');
  const c = await t.app.inject({ method: 'POST', url: '/v1/platform/associations', headers: platform.auth, payload: { slug, name: 'Drive Test Network' } });
  expect(c.statusCode).toBe(201);
  owner = await register(t, 'Drive Network Owner');
  await t.db.system(s => s.query('update users set email_verified_at = now() where id = $1', [owner.id]));
  await enableMfa(t, owner);
  await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${c.json().id}/admin-invite`, headers: platform.auth, payload: { email: owner.email } });
  expect((await post(owner, '/v1/associations/invites/accept', { token: await inviteToken(owner.email) })).json().role).toBe('association_owner');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('membership types, access and the membership drive', () => {
  it('maps member tools to products and leaves public pages alone', () => {
    expect(productFor('GET', '/v1/crm/0b7c6c2e-8a51-4c43-a7a2-6b1f1f7a1d11/contacts?limit=5')?.key).toBe('crm');
    expect(productFor('POST', '/v1/events')?.key).toBe('event_hosting');
    expect(productFor('POST', '/v1/events/invites/0b7c6c2e-8a51-4c43-a7a2-6b1f1f7a1d11/respond')).toBeNull();
    expect(productFor('GET', '/v1/listings')).toBeNull();
    expect(productFor('GET', '/v1/pages/some-business')).toBeNull();
  });

  it('keeps amounts open, offers three types and limits access by type once tier access is on', async () => {
    const t1 = await post(owner, '/v1/admin/membership/types', { tierRank: 1, nameEn: 'Type one', products: ['messages', 'referrals'] });
    expect(t1.statusCode).toBe(201);
    const t2 = await post(owner, '/v1/admin/membership/types', { tierRank: 2, nameEn: 'Type two', products: ['messages', 'referrals', 'crm'] });
    const t3 = await post(owner, '/v1/admin/membership/types', { tierRank: 3, nameEn: 'Type three', products: ['messages', 'referrals', 'crm', 'grants'] });
    for (const x of [t1, t2, t3]) expect((await post(owner, `/v1/admin/membership/types/${x.json().id}/offer`, { active: true })).statusCode).toBe(200);
    // Only one type per tier at a time.
    const dup = await post(owner, '/v1/admin/membership/types', { tierRank: 1, nameEn: 'Another one' });
    expect((await post(owner, `/v1/admin/membership/types/${dup.json().id}/offer`, { active: true })).json().error).toBe('tier_taken');

    const pub = await get(null, '/v1/membership/program');
    expect(pub.json().types.map((x: any) => [x.tierRank, x.amountOpen])).toEqual([[1, true], [2, true], [3, true]]);
    expect(pub.json().drive).toBeNull();

    // An open amount is recorded as a membership with no charge: enroll through the drive later. Here the member chooses type one.
    const m = await member('Tier Roofing');
    await t.db.system(s => s.query(`update memberships set status = 'active', current_period_end = now() + interval '30 days' where business_id = $1`, [m.businessId]));
    expect((await post(m.user, '/v1/membership/choose-type', { businessId: m.businessId, planId: t1.json().id })).statusCode).toBe(200);

    // Before tier access is on, nothing is limited.
    expect((await get(m.user, `/v1/crm/${m.businessId}/contacts`)).statusCode).toBe(200);
    expect((await post(owner, '/v1/admin/membership/settings', { tiersEnforced: true })).statusCode).toBe(200);
    const blocked = await get(m.user, `/v1/crm/${m.businessId}/contacts`);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error).toBe('not_in_membership_type');
    const acc = await get(m.user, `/v1/membership/access?businessId=${m.businessId}`);
    expect(acc.json().products.find((p: any) => p.key === 'crm').allowed).toBe(false);
    expect(acc.json().products.find((p: any) => p.key === 'messages').allowed).toBe(true);

    // The open amount can be set once; after that it is locked while offered.
    expect((await post(owner, `/v1/admin/membership/types/${t1.json().id}`, { priceCents: 25000, interval: 'year' })).statusCode).toBe(200);
    expect((await post(owner, `/v1/admin/membership/types/${t1.json().id}`, { priceCents: 30000 })).json().error).toBe('price_locked');
    // Access rules can change at any time.
    expect((await post(owner, `/v1/admin/membership/types/${t1.json().id}`, { products: ['messages', 'referrals', 'crm'] })).statusCode).toBe(200);
    expect((await get(m.user, `/v1/crm/${m.businessId}/contacts`)).statusCode).toBe(200);
    await post(owner, `/v1/admin/membership/types/${t1.json().id}`, { products: ['messages', 'referrals'] });

    // ---- the membership drive: 8 months by default, amount open, complete access for every active member
    const dr = await post(owner, '/v1/admin/membership/drives', { name: 'Founding membership drive', startsOn: today() });
    expect(dr.statusCode).toBe(201);
    expect(dr.json().endsOn).toBe(addMonthsClamped(today(), 8));
    expect((await post(owner, '/v1/admin/membership/drives', { name: 'Second drive', startsOn: today() })).json().error).toBe('drive_open');
    // A draft drive grants nothing.
    expect((await get(m.user, `/v1/crm/${m.businessId}/contacts`)).statusCode).toBe(403);
    expect((await post(owner, `/v1/admin/membership/drives/${dr.json().id}/start`, {})).statusCode).toBe(200);
    expect((await get(m.user, `/v1/crm/${m.businessId}/contacts`)).statusCode).toBe(200);
    const acc2 = await get(m.user, `/v1/membership/access?businessId=${m.businessId}`);
    expect(acc2.json().driveOn).toBe(true);
    expect(acc2.json().products.every((p: any) => p.allowed)).toBe(true);
    const pub2 = (await get(null, '/v1/membership/program')).json();
    expect(pub2.drive.months).toBe(8);
    expect(pub2.drive.amountOpen).toBe(true);

    // Enrolling a member in the drive records dues received outside the card processor.
    const m2 = await member('Drive Plumbing');
    const paid = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
    expect((await post(owner, `/v1/admin/membership/enroll/${m2.businessId}`, { paidThrough: paid, reference: 'Check 2207', planId: t2.json().id })).statusCode).toBe(200);
    expect((await get(m2.user, '/v1/grants/projects')).statusCode).toBe(200);

    // Extend by months, then to a chosen last day. Each extension is kept with its reason.
    const old = pub2.drive.endsOn as string;
    const e1 = await post(owner, `/v1/admin/membership/drives/${dr.json().id}/extend`, { months: 2, reason: 'Board approved a two month extension' });
    expect(e1.statusCode).toBe(200);
    expect(e1.json().endsOn > old).toBe(true);
    expect((await post(owner, `/v1/admin/membership/drives/${dr.json().id}/extend`, { lastDay: old, reason: 'Earlier date' })).json().error).toBe('not_later');
    const e2 = await post(owner, `/v1/admin/membership/drives/${dr.json().id}/extend`, { lastDay: '2029-12-31', reason: 'Extended through the end of 2029' });
    expect(e2.json().lastDay).toBe('2029-12-31');
    expect(e2.json().endsOn).toBe('2030-01-01');
    expect((await post(owner, `/v1/admin/membership/drives/${dr.json().id}`, { months: 3 })).json().error).toBe('drive_running');
    // The open drive amount can be set while it runs.
    expect((await post(owner, `/v1/admin/membership/drives/${dr.json().id}`, { priceCents: 50000, interval: 'one_time' })).statusCode).toBe(200);
    const adm = (await get(owner, '/v1/admin/membership')).json();
    expect(adm.extensions.length).toBe(2);
    expect(adm.drives[0].members).toBe(1);
    expect(adm.drives[0].priceCents).toBe(50000);

    // A member cannot use the administration routes.
    expect((await post(m.user, `/v1/admin/membership/drives/${dr.json().id}/extend`, { months: 1, reason: 'Not allowed here' })).statusCode).toBe(403);

    // Ending the drive returns members to the access of their type.
    expect((await post(owner, `/v1/admin/membership/drives/${dr.json().id}/end`, { reason: 'Drive closed by the board' })).statusCode).toBe(200);
    expect((await get(m.user, `/v1/crm/${m.businessId}/contacts`)).statusCode).toBe(403);
    expect((await post(owner, `/v1/admin/membership/drives/${dr.json().id}/extend`, { months: 1, reason: 'Too late now' })).json().error).toBe('drive_ended');
  });
});
