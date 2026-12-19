import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, register, makeBusiness, makePaidBusiness, type TestApp, type User } from './helpers.js';

let t: TestApp; let owner: User; let biz: { id: string }; let outsider: User;
const base = () => `/v1/crm/${biz.id}`;
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;

beforeAll(async () => {
  t = await makeApp();
  owner = await register(t, 'CRM Owner');
  biz = await makePaidBusiness(t, owner, 'Prairie Electric');
  outsider = await register(t, 'Outsider');
  await makePaidBusiness(t, outsider, 'Outsider Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('private CRM', () => {
  it('flags duplicates by email or phone and only creates one when told to', async () => {
    const a = await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: owner.auth, payload: { firstName: 'Ana', email: 'ana@example.org', phone: '(214) 555-0101' } });
    expect(a.statusCode).toBe(201);
    const dup = await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: owner.auth, payload: { firstName: 'Ana B', phone: '+1 214 555 0101' } });
    expect(dup.statusCode).toBe(200);
    expect(dup.json().duplicate).toBe(true);
    const forced = await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: owner.auth, payload: { firstName: 'Ana B', phone: '+1 214 555 0101', allowDuplicate: true } });
    expect(forced.statusCode).toBe(201);
  });

  it('an edit changes only the fields sent', async () => {
    const c = (await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: owner.auth, payload: { firstName: 'Ben', email: 'ben@example.org', emailOk: true, tags: ['client'], source: 'referral' } })).json().contact;
    const p = await t.app.inject({ method: 'PATCH', url: `${base()}/contacts/${c.id}`, headers: owner.auth, payload: { title: 'Owner' } });
    expect(p.json().contact).toMatchObject({ title: 'Owner', emailOk: true, tags: ['client'], source: 'referral' });
  });

  it('keeps one business out of another business CRM', async () => {
    expect((await t.app.inject({ method: 'GET', url: `${base()}/contacts`, headers: outsider.auth })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: outsider.auth, payload: { firstName: 'X' } })).statusCode).toBe(403);
    const rows = await t.db.tx({ userId: outsider.id, mfa: false }, s => s.query('select count(*)::int n from crm_contacts where business_id = $1', [biz.id]));
    expect(rows.rows[0].n).toBe(0);
  });

  it('imports a CSV with preview, gives imported contacts no email or text permission, and neutralizes formulas on export', async () => {
    const csv = 'First Name,Last Name,Email,Phone,Company,Tags\nCara,Diaz,cara@example.org,2145550102,Diaz Builders,gc;tx\n=HYPERLINK("x"),Evil,evil@example.org,,,\nAna,Again,ana@example.org,,,\n,,bad-email,,,';
    const pv = await t.app.inject({ method: 'POST', url: `${base()}/contacts/import/preview`, headers: owner.auth, payload: { csv } });
    expect(pv.statusCode).toBe(200);
    const rows = pv.json().rows;
    expect(rows[2].existingMatches.length).toBe(1);
    expect(rows[3].problems.length).toBeGreaterThan(0);
    const cm = await t.app.inject({ method: 'POST', url: `${base()}/contacts/import/commit`, headers: owner.auth, payload: { rows: rows.filter((r: any) => !r.problems.length).map((r: any) => ({ firstName: r.firstName, lastName: r.lastName, email: r.email, phone: r.phone, company: r.company, tags: r.tags })) } });
    expect(cm.json()).toEqual({ created: 2, skipped: 1 });
    const cara = (await q(`select * from crm_contacts where business_id = $1 and email = 'cara@example.org'`, [biz.id]))[0];
    expect(cara.email_ok).toBe(false);
    expect(cara.sms_ok).toBe(false);
    expect(cara.tags).toEqual(['gc', 'tx']);
    const ex = await t.app.inject({ method: 'GET', url: `${base()}/contacts.csv`, headers: owner.auth });
    expect(ex.body).toContain(`'=HYPERLINK(x)`);
  });

  it('merges duplicates and undoes the merge', async () => {
    const a = (await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: owner.auth, payload: { firstName: 'Dee', email: 'dee@example.org' } })).json().contact;
    const b = (await t.app.inject({ method: 'POST', url: `${base()}/contacts`, headers: owner.auth, payload: { lastName: 'Fox', phone: '2145550199', allowDuplicate: true } })).json().contact;
    await t.app.inject({ method: 'POST', url: `${base()}/activities`, headers: owner.auth, payload: { contactId: b.id, kind: 'call', body: 'Left voicemail' } });
    const m = await t.app.inject({ method: 'POST', url: `${base()}/contacts/merge`, headers: owner.auth, payload: { survivorId: a.id, mergedId: b.id } });
    expect(m.statusCode).toBe(200);
    const s = (await q('select * from crm_contacts where id = $1', [a.id]))[0];
    expect(s.last_name).toBe('Fox');
    expect((await q(`select count(*)::int n from crm_activities where contact_id = $1 and kind = 'call'`, [a.id]))[0].n).toBe(1);
    const u = await t.app.inject({ method: 'POST', url: `${base()}/merges/${m.json().mergeId}/undo`, headers: owner.auth });
    expect(u.statusCode).toBe(200);
    expect((await q('select merged_into from crm_contacts where id = $1', [b.id]))[0].merged_into).toBeNull();
    expect((await q(`select count(*)::int n from crm_activities where contact_id = $1 and kind = 'call'`, [b.id]))[0].n).toBe(1);
    expect((await q('select last_name from crm_contacts where id = $1', [a.id]))[0].last_name).toBeNull();
  });

  it('runs deals through a pipeline, requires a loss reason, and labels the forecast as an estimate', async () => {
    const o = await t.app.inject({ method: 'POST', url: `${base()}/opportunities`, headers: owner.auth, payload: { name: 'Panel upgrade', valueCents: 400000 } });
    expect(o.statusCode).toBe(201);
    const id = o.json().opportunity.id;
    expect((await t.app.inject({ method: 'PATCH', url: `${base()}/opportunities/${id}`, headers: owner.auth, payload: { stage: 'lost' } })).statusCode).toBe(400);
    const won = await t.app.inject({ method: 'PATCH', url: `${base()}/opportunities/${id}`, headers: owner.auth, payload: { stage: 'won' } });
    expect(won.json().opportunity.status).toBe('won');
    await t.app.inject({ method: 'POST', url: `${base()}/opportunities`, headers: owner.auth, payload: { name: 'Lighting', valueCents: 100000, stage: 'proposal' } });
    const rep = (await t.app.inject({ method: 'GET', url: `${base()}/reports`, headers: owner.auth })).json();
    expect(rep.forecast[0]).toMatchObject({ kind: 'estimate', openValueCents: 100000, weightedCents: 60000 });
    expect(rep.winRate).toBe(100);
  });

  it('tasks notify the assignee and reassignment moves open work', async () => {
    const helper = await register(t, 'Helper');
    await q(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'sales_rep','active')`, [biz.id, helper.id]);
    const tk = await t.app.inject({ method: 'POST', url: `${base()}/tasks`, headers: owner.auth, payload: { title: 'Send estimate', assignedTo: helper.id } });
    expect(tk.statusCode).toBe(201);
    expect((await q(`select 1 from notifications where user_id = $1 and event_key = 'crm.task_assigned'`, [helper.id])).length).toBe(1);
    const r = await t.app.inject({ method: 'POST', url: `${base()}/reassign`, headers: owner.auth, payload: { fromUserId: helper.id, toUserId: owner.id } });
    expect(r.json().tasks).toBe(1);
  });

  it('tracked links redirect only to the approved destination and store no IP address', async () => {
    const c = await t.app.inject({ method: 'POST', url: `${base()}/campaigns`, headers: owner.auth, payload: { name: 'Fall', channel: 'facebook', destinationUrl: 'https://example.org/fall' } });
    expect(c.statusCode).toBe(201);
    const link = (await q(`select code from tracked_links where business_id = $1 order by created_at desc limit 1`, [biz.id]))[0];
    const r = await t.app.inject({ method: 'GET', url: `/v1/l/${link.code}`, headers: { 'user-agent': 'Mozilla/5.0' } });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toContain('https://example.org/fall');
    const cols = (await q(`select column_name from information_schema.columns where table_name = 'link_clicks'`)).map(x => x.column_name);
    expect(cols).not.toContain('ip');
    expect((await t.app.inject({ method: 'GET', url: '/v1/l/zzzzzzzz' })).statusCode).toBe(404);
  });
});
