// RR-218 (V30 0054): an owner or manager links a CRM contact to a member business by hand, and the Spotlight team can start a Spotlight from
// that contact, keeping which CRM contact it came from (office only). Links the system made are never overwritten or removed here.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let office: M; let x: M; let y: M; let contact = ''; let iv = '';
const n = Math.random().toString(36).slice(2, 7);
const crm = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: `/v1/crm/${office.business.id}` + url, headers: u.auth, payload: payload as any });
const sp = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(s => s.query(q, p));
const monthAhead = (k: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  office = await makeActiveMember(t, admin, `CRM Office ${n}`); x = await makeActiveMember(t, admin, `CRM Featured ${n}`); y = await makeActiveMember(t, admin, `CRM Other ${n}`);
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active')`, [office.business.id, admin.id]);
  const c = (await crm(office.user, 'POST', '/contacts', { firstName: 'Dana', lastName: `Owner ${n}`, allowDuplicate: true })).json();
  contact = c.contact?.id ?? c.id;
  iv = (await sp(x.user, 'POST', '/interviews', { businessId: x.business.id, preferredMonth: monthAhead(21), topics: 'Our story' })).json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM member link and CRM-sourced Spotlight', () => {
  it('links a contact to a member business by hand, refuses own business and overwrites, and unlinks only a hand-made link', async () => {
    expect((await crm(office.user, 'PUT', `/contacts/${contact}/member-link`, { memberBusinessId: office.business.id })).json().error).toBe('own_business');
    const r = await crm(office.user, 'PUT', `/contacts/${contact}/member-link`, { memberBusinessId: x.business.id });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().contact).toMatchObject({ linkedBusinessId: x.business.id, manualMemberLink: true });
    expect((await crm(office.user, 'PUT', `/contacts/${contact}/member-link`, { memberBusinessId: y.business.id })).json().error).toBe('member_link_exists');
    expect((await t.app.inject({ method: 'PUT', url: `/v1/crm/${office.business.id}/contacts/${contact}/member-link`, headers: y.user.auth, payload: { memberBusinessId: null } })).statusCode).toBe(403);
    const u = await crm(office.user, 'PUT', `/contacts/${contact}/member-link`, { memberBusinessId: null });
    expect(u.json().contact).toMatchObject({ linkedBusinessId: null, manualMemberLink: false });
    // A link THE NET made (here set directly) stays.
    await sys('update crm_contacts set linked_business_id = $2 where id = $1', [contact, y.business.id]);
    expect((await crm(office.user, 'PUT', `/contacts/${contact}/member-link`, { memberBusinessId: null })).json().error).toBe('verified_link_immutable');
    await sys('update crm_contacts set linked_business_id = null where id = $1', [contact]);
    expect((await crm(office.user, 'PUT', `/contacts/${contact}/member-link`, { memberBusinessId: x.business.id })).statusCode).toBe(200);
    const log = (await sys(`select action from audit_log where target_id = $1 and action like 'crm.contact.member_%' order by id`, [contact])).rows.map(r => r.action);
    expect(log).toEqual(['crm.contact.member_link', 'crm.contact.member_unlink', 'crm.contact.member_link']);
  });

  it('starts a Spotlight from the linked contact and keeps where it came from for the office only', async () => {
    const body = { month: monthAhead(21), businessId: x.business.id, interviewId: iv, headline: `CRM Featured ${n} keeps Dallas building`, story: 'A family business that has served Dallas homes for three decades.', allowMultiple: true };
    expect((await sp(admin, 'POST', '/features', { ...body, crmBusinessId: office.business.id })).json().error).toBe('crm_source_incomplete');
    expect((await sp(admin, 'POST', '/features', { ...body, businessId: y.business.id, crmBusinessId: office.business.id, crmContactId: contact })).json().error).toBe('spotlight_member_mismatch');
    const r = await sp(admin, 'POST', '/features', { ...body, crmBusinessId: office.business.id, crmContactId: contact });
    expect(r.statusCode, r.body).toBe(201);
    const f = ((await sp(admin, 'GET', '/features/admin')).json().features as any[]).find(z => z.id === r.json().id);
    expect(f.crmSource).toEqual({ businessId: office.business.id, businessName: `CRM Office ${n}`, contactId: contact });
    expect((await sys('select count(*)::int c from spotlight_crm_sources where feature_id = $1', [r.json().id])).rows[0].c).toBe(1);
    // The featured business's own view does not carry the office's contact.
    const mine = (await sp(x.user, 'GET', `/features/mine?businessId=${x.business.id}`)).json().features.find((z: any) => z.id === r.json().id);
    expect(mine.crmSource).toBeUndefined();
  });
});
