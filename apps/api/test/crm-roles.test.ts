// RR-83 (S25-0449): an owner adds a manager, a sales representative and an assistant to the business team, and each role
// gets its CRM rights: sales representatives work their own and unassigned contacts, assistants read and add notes only,
// managers and owners see everything; only the owner manages the team.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>; let mgr: User; let rep: User; let asst: User;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1' + url, headers: u.auth, payload: payload as any });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Roles Co');
  mgr = await register(t, 'Mia Manager'); rep = await register(t, 'Sam Sales'); asst = await register(t, 'Ari Assistant');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM roles', () => {
  it('owner builds the team and each role has its CRM rights', async () => {
    const team = `/businesses/${m.business.id}/team`;
    for (const [u, role] of [[mgr, 'manager'], [rep, 'sales_rep'], [asst, 'assistant']] as const)
      expect((await inj(m.user, 'POST', team, { email: u.email, role })).json()).toEqual({ ok: true });
    expect((await inj(rep, 'POST', team, { email: asst.email, role: 'manager' })).statusCode).toBe(403);
    const list = (await inj(rep, 'GET', team)).json();
    expect(list.myRole).toBe('sales_rep');
    expect(list.team.slice(1).map((x: any) => [x.name, x.role])).toEqual([['Mia Manager', 'manager'], ['Sam Sales', 'sales_rep'], ['Ari Assistant', 'assistant']]);
    expect(list.team.map((x: any) => x.role)).toEqual(['owner', 'manager', 'sales_rep', 'assistant']);
    expect(list.team.find((x: any) => x.me).role).toBe('sales_rep');

    const crm = `/crm/${m.business.id}`;
    const ownersOwn = (await inj(m.user, 'POST', `${crm}/contacts`, { firstName: 'Owned', lastName: 'ByOwner' })).json().contact;
    const open = (await inj(m.user, 'POST', `${crm}/contacts`, { firstName: 'Open', lastName: 'Lead', ownerUserId: null })).json().contact;
    const repOwn = await inj(rep, 'POST', `${crm}/contacts`, { firstName: 'Rep', lastName: 'Lead' });
    expect(repOwn.statusCode).toBe(201);
    const names = async (u: User) => (await inj(u, 'GET', `${crm}/contacts?limit=200`)).json().contacts.map((c: any) => c.firstName).sort();
    expect(await names(rep)).toEqual(['Open', 'Rep']);
    expect(await names(mgr)).toEqual(['Open', 'Owned', 'Rep']);
    expect(await names(asst)).toEqual(['Open', 'Owned', 'Rep']);
    expect((await inj(rep, 'GET', `${crm}/contacts/${ownersOwn.id}`)).statusCode).toBe(404);

    // Assistants add notes, nothing else.
    expect((await inj(asst, 'POST', `${crm}/contacts`, { firstName: 'Nope' })).statusCode).toBe(403);
    expect((await inj(asst, 'POST', `${crm}/activities`, { contactId: open.id, kind: 'note', body: 'Called back' })).statusCode).toBe(201);
    expect((await inj(asst, 'POST', `${crm}/activities`, { contactId: open.id, kind: 'call', body: 'Call' })).statusCode).toBe(403);

    // The owner removes a team member, who then has no CRM access.
    expect((await inj(m.user, 'DELETE', `${team}/${asst.id}`)).json()).toEqual({ ok: true });
    expect((await inj(asst, 'GET', `${crm}/contacts`)).statusCode).toBe(403);
  });
});
