import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeAdmin, enableMfa, industryId, ensurePlan, uniq, type TestApp, type User } from './helpers.js';
import { addMonthsClamped, isBillable } from '../src/lib/waiver.js';

let t: TestApp; let platform: User;
const H = (u: User | null, slug?: string) => ({ ...(u ? u.auth : {}), ...(slug ? { 'x-thenet-association': slug } : {}) });

async function inviteToken(email: string) {
  const m = (await t.db.system(s => s.query(`select body_text from outbound_messages where to_address = $1 order by created_at desc limit 1`, [email.toLowerCase()]))).rows[0];
  return /token=([A-Za-z0-9_-]+)/.exec(m.body_text)![1]!;
}
async function verifyEmail(u: User) { await t.db.system(s => s.query('update users set email_verified_at = now() where id = $1', [u.id])); }

/** Creates an association through the platform console and gives it an owner who accepted the single-use invite. */
async function makeAssociation(slug: string, name: string) {
  const c = await t.app.inject({ method: 'POST', url: '/v1/platform/associations', headers: H(platform), payload: { slug, name } });
  expect(c.statusCode).toBe(201);
  const id = c.json().id as string;
  const owner = await register(t, name + ' Owner');
  await verifyEmail(owner); await enableMfa(t, owner);
  await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${id}/admin-invite`, headers: H(platform), payload: { email: owner.email } });
  const token = await inviteToken(owner.email);
  const a = await t.app.inject({ method: 'POST', url: '/v1/associations/invites/accept', headers: H(owner, slug), payload: { token } });
  expect(a.json().role).toBe('association_owner');
  // The same link cannot be used twice.
  expect((await t.app.inject({ method: 'POST', url: '/v1/associations/invites/accept', headers: H(owner, slug), payload: { token } })).json().error).toBe('invite_invalid');
  return { id, slug, owner };
}

/** A business joins an association and becomes active through that association's own administrator. */
async function memberIn(slug: string, approver: User, name: string) {
  const u = await register(t, name + ' Owner');
  const b = await t.app.inject({ method: 'POST', url: '/v1/businesses', headers: H(u, slug), payload: { legalName: name + ' LLC', displayName: name, primaryIndustryId: await industryId(t), city: 'Atlanta', region: 'GA', servicesText: 'Commercial electrical contracting' } });
  if (b.statusCode !== 201) throw new Error('biz ' + b.body);
  const biz = b.json();
  const ap = await t.app.inject({ method: 'POST', url: '/v1/membership/applications', headers: H(u, slug), payload: { businessId: biz.id, attest: true } });
  if (ap.statusCode !== 201) throw new Error('apply ' + ap.body);
  const dec = await t.app.inject({ method: 'GET', url: '/v1/associations/current', headers: H(u, slug) }); void dec;
  const dd = await t.app.inject({ method: 'POST', url: `/v1/admin/applications/${ap.json().applicationId}/decision`, headers: H(approver, slug), payload: { decision: 'approve', payOutside: 'Pays the office by check' } });
  if (dd.statusCode !== 200) throw new Error('decide ' + dd.body);
  const plan = await t.app.inject({ method: 'POST', url: '/v1/admin/plans', headers: H(approver, slug), payload: { key: uniq('p').slice(0, 20), nameEn: 'Plan', nameEs: 'Plan', priceCents: 9900, interval: 'month' } });
  if (plan.statusCode !== 201) throw new Error('plan ' + plan.body);
  await t.app.inject({ method: 'POST', url: `/v1/admin/plans/${plan.json().id}/activate`, headers: H(approver, slug), payload: { active: true } });
  const paid = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const p = await t.app.inject({ method: 'POST', url: `/v1/admin/memberships/${biz.id}/manual-payment`, headers: H(approver, slug), payload: { planId: plan.json().id, paidThrough: paid, reference: 'Check 7' } });
  if (p.statusCode !== 200) throw new Error('pay ' + p.body);
  return { user: u, business: biz as { id: string; slug: string } };
}

let dallas: Awaited<ReturnType<typeof makeAssociation>>; let atlanta: Awaited<ReturnType<typeof makeAssociation>>;
beforeAll(async () => {
  t = await makeApp(); platform = await makeAdmin(t);
  dallas = await makeAssociation(uniq('dal'), 'Dallas Builders Network');
  atlanta = await makeAssociation(uniq('atl'), 'Atlanta Trades Alliance');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('separate networks', () => {
  it('an administrator of one network cannot see the other network\'s members, applications or records', async () => {
    const d = await memberIn(dallas.slug, dallas.owner, 'Dallas Roofing');
    const a = await memberIn(atlanta.slug, atlanta.owner, 'Atlanta Electric');
    // Directory search only returns the network the request works in.
    const dsearch = (await t.app.inject({ method: 'GET', url: '/v1/businesses?q=Electric', headers: H(d.user, dallas.slug) })).json();
    expect(dsearch.businesses.map((x: { id: string }) => x.id)).not.toContain(a.business.id);
    const asearch = (await t.app.inject({ method: 'GET', url: '/v1/businesses?q=Electric', headers: H(a.user, atlanta.slug) })).json();
    expect(asearch.businesses.map((x: { id: string }) => x.id)).toContain(a.business.id);
    // Dallas's owner switching the header to Atlanta gains nothing: they hold no role there.
    const peek = await t.app.inject({ method: 'GET', url: '/v1/admin/applications', headers: H(dallas.owner, atlanta.slug) });
    expect(peek.statusCode).toBe(403);
    // In their own network the list holds only their own applicants.
    const own = (await t.app.inject({ method: 'GET', url: '/v1/admin/applications?status=approved', headers: H(dallas.owner, dallas.slug) })).json();
    expect(JSON.stringify(own)).not.toContain(a.business.id);
    // Direct record requests across networks fail.
    const direct = await t.app.inject({ method: 'GET', url: `/v1/businesses/by-slug/${a.business.slug}`, headers: H(d.user, dallas.slug) });
    expect(direct.statusCode).toBe(404);
    const susp = await t.app.inject({ method: 'POST', url: `/v1/admin/memberships/${a.business.id}/suspend`, headers: H(dallas.owner, dallas.slug), payload: { reason: 'Testing cross-network access' } });
    expect([403, 404]).toContain(susp.statusCode);
    // The database layer agrees even without the API's checks.
    const raw = await t.db.tx({ userId: dallas.owner.id, mfa: true, associationId: dallas.id }, s => s.query('select id from businesses where id = $1', [a.business.id]));
    expect(raw.rowCount).toBe(0);
    const users = await t.db.tx({ userId: dallas.owner.id, mfa: true, associationId: dallas.id }, s => s.query('select id from users where id = $1', [a.user.id]));
    expect(users.rowCount).toBe(0);
  });

  it('a member of one network is not an active member of the other', async () => {
    const d = await memberIn(dallas.slug, dallas.owner, 'Dallas Plumbing');
    const feed = await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: H(d.user, atlanta.slug), payload: { kind: 'text', body: 'Hello Atlanta', visibility: 'members' } });
    expect([403, 400]).toContain(feed.statusCode);
  });

  it('a row can never move to another network', async () => {
    const d = await memberIn(dallas.slug, dallas.owner, 'Dallas Concrete');
    await expect(t.db.system(s => s.query('update businesses set association_id = $2 where id = $1', [d.business.id, atlanta.id]))).rejects.toThrow(/association_change_not_allowed/);
  });

  it('the switcher lists only networks the person belongs to', async () => {
    const mine = (await t.app.inject({ method: 'GET', url: '/v1/associations/mine', headers: H(dallas.owner) })).json();
    expect(mine.associations.map((x: { slug: string }) => x.slug)).toEqual([dallas.slug]);
    expect(mine.showSwitcher).toBe(false);
  });

  it('an unknown network in the header is refused', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/v1/associations/current', headers: { 'x-thenet-association': 'no-such-network' } })).statusCode).toBe(404);
  });
});

describe('delegated operations', () => {
  it('an operator manages events until the delegation is revoked and can never change payouts', async () => {
    const op = await register(t, 'Ops Operator'); await enableMfa(t, op);
    const bad = await t.app.inject({ method: 'POST', url: '/v1/associations/delegations', headers: H(dallas.owner, dallas.slug),
      payload: { operatorUserId: op.id, scopes: ['events.manage', 'payouts.manage'], reason: 'Run the spring events', endsAt: new Date(Date.now() + 30 * 864e5).toISOString() } });
    expect(bad.statusCode).toBe(400);
    const g = await t.app.inject({ method: 'POST', url: '/v1/associations/delegations', headers: H(dallas.owner, dallas.slug),
      payload: { operatorUserId: op.id, scopes: ['events.manage', 'events.approve'], reason: 'Run the spring events', endsAt: new Date(Date.now() + 30 * 864e5).toISOString() } });
    expect(g.statusCode).toBe(201);
    const can = async (perm: string, slug = dallas.slug) => (await t.db.tx({ userId: op.id, mfa: true, associationId: slug === dallas.slug ? dallas.id : atlanta.id }, s => s.query('select app.has_perm($1) as ok', [perm]))).rows[0].ok;
    expect(await can('events.manage')).toBe(true);
    expect(await can('payouts.manage')).toBe(false);
    expect(await can('payments.refund')).toBe(false);
    expect(await can('events.manage', atlanta.slug)).toBe(false);
    const list = (await t.app.inject({ method: 'GET', url: '/v1/associations/delegations', headers: H(dallas.owner, dallas.slug) })).json();
    expect(list.delegations[0].active).toBe(true);
    await t.app.inject({ method: 'POST', url: `/v1/associations/delegations/${g.json().id}/revoke`, headers: H(dallas.owner, dallas.slug) });
    expect(await can('events.manage')).toBe(false);
    const aud = (await t.db.system(s => s.query(`select action from audit_log where target_id = $1 order by id`, [g.json().id]))).rows.map(r => r.action);
    expect(aud).toEqual(['association.delegation_granted', 'association.delegation_revoked']);
  });
});

describe('ownership and staff', () => {
  it('ownership moves only after the new owner accepts', async () => {
    const next = await register(t, 'Next Owner'); await verifyEmail(next); await enableMfa(t, next);
    await t.app.inject({ method: 'POST', url: '/v1/associations/staff-invites', headers: H(atlanta.owner, atlanta.slug), payload: { email: next.email, roleKey: 'membership_admin' } });
    await t.app.inject({ method: 'POST', url: '/v1/associations/invites/accept', headers: H(next, atlanta.slug), payload: { token: await inviteToken(next.email) } });
    const wrong = await t.app.inject({ method: 'POST', url: '/v1/associations/transfer', headers: H(atlanta.owner, atlanta.slug), payload: { userId: next.id, confirmName: 'Atlanta' } });
    expect(wrong.json().error).toBe('confirm_name_mismatch');
    const tr = await t.app.inject({ method: 'POST', url: '/v1/associations/transfer', headers: H(atlanta.owner, atlanta.slug), payload: { userId: next.id, confirmName: 'Atlanta Trades Alliance' } });
    expect(tr.json()).toEqual({ ok: true, status: 'awaiting_acceptance' });
    const before = (await t.db.system(s => s.query('select owner_user_id from associations where id = $1', [atlanta.id]))).rows[0].owner_user_id;
    expect(before).toBe(atlanta.owner.id);
    expect((await t.app.inject({ method: 'POST', url: '/v1/associations/transfer/accept', headers: H(next, atlanta.slug) })).statusCode).toBe(200);
    const after = (await t.db.system(s => s.query('select owner_user_id from associations where id = $1', [atlanta.id]))).rows[0].owner_user_id;
    expect(after).toBe(next.id);
    atlanta.owner = next;
  });

  it('an invite only works for the email it was sent to', async () => {
    const other = await register(t, 'Someone Else'); await verifyEmail(other);
    const target = `${uniq('staff')}@example.org`;
    await t.app.inject({ method: 'POST', url: '/v1/associations/staff-invites', headers: H(dallas.owner, dallas.slug), payload: { email: target, roleKey: 'events_admin' } });
    const r = await t.app.inject({ method: 'POST', url: '/v1/associations/invites/accept', headers: H(other, dallas.slug), payload: { token: await inviteToken(target) } });
    expect(r.json().error).toBe('invite_other_email');
  });
});

describe('maintenance fee waiver', () => {
  it('computes the first billable date with the month-end rule', () => {
    expect(addMonthsClamped('2027-01-15', 6)).toBe('2027-07-15');
    expect(addMonthsClamped('2027-08-31', 6)).toBe('2028-02-29');
    expect(addMonthsClamped('2026-08-31', 6)).toBe('2027-02-28');
    expect(addMonthsClamped('2027-03-10', 0)).toBe('2027-03-10');
  });

  it('a July 14 settlement is waived and a July 15 settlement is billable in Chicago time', () => {
    expect(isBillable(new Date('2027-07-15T04:59:00Z'), '2027-07-15', 'America/Chicago')).toBe(false); // 11:59 PM July 14 local
    expect(isBillable(new Date('2027-07-15T05:00:00Z'), '2027-07-15', 'America/Chicago')).toBe(true);  // midnight July 15 local
    expect(isBillable(new Date('2027-09-01T12:00:00Z'), null, 'America/Chicago')).toBe(false);          // no accepted terms: hold billing
  });

  it('binds six months to the founding network, protects them, allows extensions, and keeps the history', async () => {
    const f = (await t.db.system(s => s.query('select id from associations where founding'))).rows[0].id as string;
    const set = await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${f}/fee-terms`, headers: H(platform), payload: { activationDate: '2027-01-15', reason: 'Production activation approved' } });
    expect(set.json()).toEqual({ activationDate: '2027-01-15', waiverMonths: 6, firstBillableDate: '2027-07-15' });
    const shorter = await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${f}/fee-terms`, headers: H(platform), payload: { waiverMonths: 3, reason: 'Attempt to shorten' } });
    expect(shorter.json().error).toBe('founding_waiver_protected');
    const ext = await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${f}/fee-terms`, headers: H(platform), payload: { waiverMonths: 8, reason: 'Board approved two more months' } });
    expect(ext.json().firstBillableDate).toBe('2027-09-15');
    const reset = await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${f}/fee-terms`, headers: H(platform), payload: { activationDate: '2027-06-01', waiverMonths: 8, reason: 'Try to restart the clock' } });
    expect(reset.json().error).toBe('activation_locked');
    const hist = (await t.db.system(s => s.query('select reason from association_fee_term_changes where association_id = $1 order by id', [f]))).rows.map(r => r.reason);
    // Other test files write fee terms for the founding network at the same time (governance ledger basis), so check only this test's own entries, in order.
    const mine = ['Production activation approved', 'Attempt to shorten', 'Board approved two more months', 'Try to restart the clock'];
    expect(hist.filter(r => mine.includes(r))).toEqual(['Production activation approved', 'Board approved two more months']);
  });

  it('other networks need an explicit choice; association staff cannot change terms', async () => {
    const none = await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${dallas.id}/fee-terms`, headers: H(platform), payload: { activationDate: '2027-02-01', waiverMonths: 0, reason: 'No waiver agreed' } });
    expect(none.json().firstBillableDate).toBe('2027-02-01');
    const short = await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${atlanta.id}/fee-terms`, headers: H(platform), payload: { activationDate: '2027-02-01', firstBillableDate: '2027-04-01', reason: 'Two month pilot waiver' } });
    expect(short.json().firstBillableDate).toBe('2027-04-01');
    const byStaff = await t.app.inject({ method: 'POST', url: `/v1/platform/associations/${dallas.id}/fee-terms`, headers: H(dallas.owner, dallas.slug), payload: { waiverMonths: 12, reason: 'Give ourselves a year' } });
    expect(byStaff.statusCode).toBe(403);
    const view = (await t.app.inject({ method: 'GET', url: '/v1/associations/fee-terms', headers: H(dallas.owner, dallas.slug) })).json();
    expect(view.firstBillableDate).toBe('2027-02-01');
  });

  it('a new association is never founding and the founding row cannot be duplicated', async () => {
    await expect(t.db.system(s => s.query(`insert into associations(slug, name, founding) values ('second-founder', 'Second', true)`))).rejects.toThrow();
  });
});

describe('audit chain still verifies with association data', () => {
  it('verifies', async () => {
    const v = (await t.db.system(s => s.query('select * from app.audit_verify()'))).rows[0];
    expect(v.ok).toBe(true);
    void ensurePlan;
  });
});
