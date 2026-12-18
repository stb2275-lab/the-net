// RR-131 (S25-0581; matching member app R-133): export rights after a membership ends. The owner or a manager of a business whose
// membership is suspended, canceled or expired, or whose application was not approved, downloads its records right away. Active members
// and pending applicants get nothing new. Document file contents are left out, and nothing is changed or deleted.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let s: M; let live: M; let mgr: User; let rep: User;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const list = async (u: User) => (await go(u, 'GET', '/v1/privacy/ended-export')).json().businesses as any[];
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  s = await makeActiveMember(t, admin, `Ended Alpha ${n}`); live = await makeActiveMember(t, admin, `Ended Live ${n}`);
  const crm = `/v1/crm/${s.business.id}`;
  const c = (await go(s.user, 'POST', `${crm}/contacts`, { firstName: 'Tia', lastName: 'Customer', email: `tia-${n}@example.org` })).json();
  const contact = c.contact?.id ?? c.id;
  const tk = (await go(s.user, 'POST', `${crm}/tickets`, { contactId: contact, subject: 'Leaky roof', channel: 'email' })).json();
  await go(s.user, 'POST', `${crm}/tickets/${tk.id ?? tk.ticket?.id}/notes`, { body: 'Booked for Tuesday' });
  await sys(`insert into crm_documents(business_id, contact_id, title, filename, content_type, bytes, size_bytes, sha256, scanned, uploaded_by) values ($1,$2,'Quote','quote.pdf','application/pdf', $3, 9, 'abc123', true, $4)`,
    [s.business.id, contact, Buffer.from('%PDF-1.4 secret'), s.user.id]).catch(async () =>
    sys(`insert into crm_documents(business_id, contact_id, title, filename, content_type, size_bytes, sha256, uploaded_by) values ($1,$2,'Quote','quote.pdf','application/pdf', 9, 'abc123', $3)`, [s.business.id, contact, s.user.id]));
  mgr = await register(t, 'Ended Manager'); rep = await register(t, 'Ended Rep');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active'), ($1,$3,'sales_rep','active')`, [s.business.id, mgr.id, rep.id]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Download my data after a membership ends', () => {
  it('active members, sales reps and pending applicants see nothing and get 403', async () => {
    expect(await list(s.user)).toEqual([]);
    expect((await go(s.user, 'GET', `/v1/privacy/ended-export/${s.business.id}`)).json().error).toBe('export_not_available');
    const ap = await register(t, 'Pending Applicant'); const pb = await makeBusiness(t, ap, `Ended Pending ${n}`);
    expect((await go(ap, 'POST', '/v1/membership/applications', { businessId: pb.id, attest: true })).statusCode).toBe(201);
    expect(await list(ap)).toEqual([]);
    expect((await go(ap, 'GET', `/v1/privacy/ended-export/${pb.id}`)).statusCode).toBe(403);
  });

  it('a suspended business: the owner and a manager download its records at once; a sales rep and others cannot; nothing changes', async () => {
    await sys(`update memberships set status = 'suspended', suspended_reason = 'Dues review', updated_at = now() where business_id = $1`, [s.business.id]);
    const before = (await sys('select (select count(*) from crm_contacts where business_id = $1) c, (select count(*) from crm_tickets where business_id = $1) k, (select status from memberships where business_id = $1) st', [s.business.id])).rows[0];
    expect(await list(s.user)).toEqual([{ businessId: s.business.id, name: `Ended Alpha ${n}`, role: 'owner', state: 'suspended', stateLabel: 'Membership suspended' }]);
    expect((await list(mgr)).map(x => x.role)).toEqual(['manager']);
    expect(await list(rep)).toEqual([]);
    expect((await go(rep, 'GET', `/v1/privacy/ended-export/${s.business.id}`)).statusCode).toBe(403);
    expect((await go(live.user, 'GET', `/v1/privacy/ended-export/${s.business.id}`)).statusCode).toBe(403);
    const r = await go(s.user, 'GET', `/v1/privacy/ended-export/${s.business.id}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="thenet-business-data-/);
    const d = r.json();
    expect(d.membershipState).toBe('suspended');
    expect(d.profile.id).toBe(s.user.id);
    expect(d.business).toMatchObject({ id: s.business.id, display_name: `Ended Alpha ${n}` });
    expect(d.memberships[0]).toMatchObject({ status: 'suspended', suspended_reason: 'Dues review' });
    expect(d.applications[0].status).toBe('approved');
    expect(d.crm.contacts.map((x: any) => x.first_name)).toEqual(['Tia']);
    expect(d.crm.tickets[0]).toMatchObject({ subject: 'Leaky roof', notes: [{ body: 'Booked for Tuesday' }] });
    expect(d.crm.documents[0]).toMatchObject({ title: 'Quote', filename: 'quote.pdf', sha256: 'abc123' });
    expect(Object.keys(d.crm.documents[0])).not.toContain('bytes');
    expect(JSON.stringify(d)).not.toContain('secret');
    expect(Object.keys(d.crm).sort()).toEqual(['activity', 'appointments', 'campaigns', 'companies', 'contacts', 'deals', 'documents', 'segments', 'tasks', 'tickets']);
    expect(d.scope).toMatch(/Document file contents and other people's sealed messages are not included/);
    const after = (await sys('select (select count(*) from crm_contacts where business_id = $1) c, (select count(*) from crm_tickets where business_id = $1) k, (select status from memberships where business_id = $1) st', [s.business.id])).rows[0];
    expect(after).toEqual(before);
    expect((await sys(`select count(*)::int n from audit_log where action = 'privacy.ended_export_downloaded' and target_id = $1`, [s.business.id])).rows[0].n).toBe(1);
    expect((await go(mgr, 'GET', `/v1/privacy/ended-export/${s.business.id}`)).statusCode).toBe(200);
  });

  it('canceled and expired memberships count as ended; restoring the membership takes the download away', async () => {
    await sys(`update memberships set status = 'canceled', updated_at = now() where business_id = $1`, [s.business.id]);
    expect((await list(s.user))[0].stateLabel).toBe('Membership canceled');
    await sys(`update memberships set status = 'expired', updated_at = now() where business_id = $1`, [s.business.id]);
    expect((await list(s.user))[0].stateLabel).toBe('Membership expired');
    await sys(`update memberships set status = 'active', updated_at = now() where business_id = $1`, [s.business.id]);
    expect(await list(s.user)).toEqual([]);
    expect((await go(s.user, 'GET', `/v1/privacy/ended-export/${s.business.id}`)).statusCode).toBe(403);
  });

  it('an applicant who was not approved downloads their business record and application', async () => {
    const ap = await register(t, 'Declined Applicant'); const pb = await makeBusiness(t, ap, `Ended Declined ${n}`);
    const id = (await go(ap, 'POST', '/v1/membership/applications', { businessId: pb.id, attest: true })).json().applicationId;
    expect((await go(admin, 'POST', `/v1/admin/applications/${id}/decision`, { decision: 'reject', note: 'Outside the service area' })).statusCode).toBe(200);
    expect(await list(ap)).toEqual([{ businessId: pb.id, name: `Ended Declined ${n}`, role: 'owner', state: 'not_approved', stateLabel: 'Application not approved' }]);
    const d = (await go(ap, 'GET', `/v1/privacy/ended-export/${pb.id}`)).json();
    expect(d.membershipState).toBe('not_approved');
    expect(d.memberships).toEqual([]);
    expect(d.applications[0]).toMatchObject({ status: 'rejected', decision_note: 'Outside the service area' });
  });
});
