// RR-90 (S25-0400): duplicate accounts. One mailbox written another way cannot open a second account, and the application review
// shows other member businesses with the same name, website, people, email address written another way, or phone number.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, industryId, uniq, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
const sys = (q: string, p: unknown[] = []) => t.db.system(s => s.query(q, p));
const reg = (email: string) => t.app.inject({ method: 'POST', url: '/v1/auth/register', remoteAddress: '10.90.' + Math.floor(Math.random() * 250) + '.' + Math.floor(Math.random() * 250 + 1),
  payload: { email, password: 'correct horse battery staple', displayName: 'Dup Check', client: 'mobile' } });
async function applyFor(u: User, name: string, website?: string) {
  const b = await t.app.inject({ method: 'POST', url: '/v1/businesses', headers: u.auth, payload: { legalName: name, displayName: name, primaryIndustryId: await industryId(t), city: 'Dallas', region: 'TX', servicesText: 'Roofing', ...(website ? { website } : {}) } });
  expect(b.statusCode, b.body).toBe(201);
  const ap = await t.app.inject({ method: 'POST', url: '/v1/membership/applications', headers: u.auth, payload: { businessId: b.json().id, attest: true } });
  expect(ap.statusCode, ap.body).toBe(201);
  return { biz: b.json().id as string, app: ap.json().applicationId as string };
}
const listed = async (appId: string) => (await t.app.inject({ method: 'GET', url: '/v1/admin/applications?status=submitted', headers: admin.auth })).json().applications.find((a: any) => a.id === appId);

beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Duplicate accounts', () => {
  it('refuses a second account for the same mailbox written another way', async () => {
    const k = uniq('dup').replace(/[^a-z0-9]/g, '');
    expect((await reg(`${k}.owner+news@gmail.com`)).statusCode).toBe(201);
    for (const e of [`${k}owner@gmail.com`, `${k}.Owner@googlemail.com`, `${k}.o.w.n.e.r+x@GMAIL.com`]) {
      const r = await reg(e); expect(r.statusCode, e).toBe(409); expect(r.json().error).toBe('email_taken');
    }
    expect((await reg(`${k}+a@example.org`)).statusCode).toBe(201);
    expect((await reg(`${k}+b@example.org`)).statusCode).toBe(409);
    expect((await reg(`${k}.x@example.org`)).statusCode).toBe(201); // dots matter outside Gmail
  });

  it('shows the reviewer businesses with the same name, website, people, email or phone, and records them on the decision', async () => {
    const n = Math.floor(Math.random() * 1e9).toString(36);
    const first = await makeActiveMember(t, admin, `Lone Oak Roofing ${n}`);
    await sys(`update businesses set website = $2 where id = $1`, [first.business.id, `https://www.lone-oak-${n}.com`]);
    await sys(`update users set phone_e164 = $2 where id = $1`, [first.user.id, '+1214555' + String(Math.floor(Math.random() * 9000) + 1000)]);
    const phone = (await sys('select phone_e164 from users where id = $1', [first.user.id])).rows[0].phone_e164;

    const byName = await applyFor(await register(t, 'Name Twin'), `The Lone Oak Roofing ${n}, LLC`);
    const bySite = await applyFor(await register(t, 'Site Twin'), `Different Name ${n}`, `https://lone-oak-${n}.com/contact`);
    const samePerson = await applyFor(first.user, `Second Venture ${n}`);
    const phoneUser = await register(t, 'Phone Twin');
    await sys(`update users set phone_e164 = $2 where id = $1`, [phoneUser.id, phone]);
    const byPhone = await applyFor(phoneUser, `Phone Twin Shop ${n}`);
    const clean = await applyFor(await register(t, 'Clean Applicant'), `Unrelated Bakery ${n}`);

    const d = async (id: string) => (await listed(id)).possibleDuplicates;
    expect(await d(byName.app)).toEqual([{ businessId: first.business.id, name: `Lone Oak Roofing ${n}`, status: 'active', reasons: ['Same business name'] }]);
    expect((await d(bySite.app)).map((x: any) => x.reasons)).toEqual([['Same website']]);
    expect((await d(samePerson.app))[0]).toMatchObject({ businessId: first.business.id, reasons: ['Same person is an owner or team member'] });
    expect((await d(byPhone.app))[0]).toMatchObject({ businessId: first.business.id, reasons: ['Same phone number'] });
    expect(await d(clean.app)).toEqual([]);

    // The check needs members.approve; a call with no administrator is refused.
    await expect(sys('select * from app.possible_duplicates($1)', [byName.biz])).rejects.toThrow(/permission denied/);

    // Approval stays the reviewer's decision (one owner may run more than one business); the audit row keeps what was shown.
    expect((await t.app.inject({ method: 'POST', url: `/v1/admin/applications/${samePerson.app}/decision`, headers: admin.auth, payload: { decision: 'approve', payOutside: 'Pays the office by check' } })).statusCode).toBe(200);
    const au = (await sys(`select detail from audit_log where target_id = $1 and action = 'membership.application_approved'`, [samePerson.app])).rows[0];
    // The second venture's owner also shares the phone number given to the Phone Twin applicant, so both are listed.
    expect(au.detail.possibleDuplicates).toEqual([{ businessId: first.business.id, reasons: ['Same person is an owner or team member'] }, { businessId: byPhone.biz, reasons: ['Same phone number'] }]);
  });
});
