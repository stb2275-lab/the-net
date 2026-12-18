// RR-106 (PROMPT 18 S25-0607): the security incident register. Administrators with security.manage record an incident, assign it to an
// administrator who handles security, add dated notes and move it from open to contained, resolved and closed; each step sets its time once.
// Notes cannot be edited or deleted, even by the database owner role the app runs as. Members and administrators without security.manage
// cannot read the register.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let moderator: User; let member: M;
const n = Math.random().toString(36).slice(2, 8);
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/admin/incidents' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const base = { title: `Password spraying on sign in ${n}`, category: 'account_compromise', severity: 'high', summary: 'Repeated failed sign ins from one network against many accounts.',
  detectedAt: '2026-12-17T20:00:00Z', affectedUsers: 4 };
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); moderator = await makeAdmin(t, 'content_moderator'); member = await makeActiveMember(t, admin, `Incident Member ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Security incident register', () => {
  let id: string;
  it('only security administrators open and read incidents; inputs are checked', async () => {
    for (const u of [member.user, moderator]) {
      { const x = await inj(u, "POST", "/", base); expect(x.statusCode, x.body).toBe(403); }
      expect((await inj(u, 'GET', '/')).statusCode).toBe(403);
    }
    expect((await inj(admin, 'POST', '/', { ...base, category: 'rumor' })).statusCode).toBe(400);
    expect((await inj(admin, 'POST', '/', { ...base, detectedAt: '2099-01-01T00:00:00Z' })).json().error).toBe('detected_in_future');
    expect((await inj(admin, 'POST', '/', { ...base, ownerUserId: member.user.id })).json().error).toBe('owner_not_staff');
    const r = await inj(admin, 'POST', '/', { ...base, ownerUserId: admin.id }); expect(r.statusCode, r.body).toBe(201); id = r.json().id;
    const list = (await inj(admin, 'GET', '/')).json();
    expect(list.owners.map((o: any) => o.userId)).toContain(admin.id);
    expect(list.owners.map((o: any) => o.userId)).not.toContain(moderator.id);
    expect(list.incidents.find((i: any) => i.id === id)).toMatchObject({ title: base.title, category: 'account_compromise', severity: 'high', status: 'open', affectedUsers: 4,
      affectedRecords: null, ownerUserId: admin.id, detectedAt: '2026-12-17T20:00:00.000Z', containedAt: null, notes: 0 });
    expect((await sys(`select count(*)::int n from audit_log where action = 'incident.open' and target_id = $1`, [id])).rows[0].n).toBe(1);
  });

  it('notes move the incident through contained, resolved and closed, setting each time once; a closed incident takes notes only when reopened', async () => {
    expect((await inj(admin, 'POST', `/${id}/notes`, { body: 'Blocked the network range at the proxy.' })).json()).toMatchObject({ status: 'open' });
    expect((await inj(admin, 'POST', `/${id}/notes`, { body: 'Forced password resets for the four accounts.', status: 'contained' })).json()).toMatchObject({ status: 'contained' });
    const c1 = (await inj(admin, 'GET', `/${id}`)).json().incident.containedAt; expect(c1).toBeTruthy();
    expect((await inj(admin, 'POST', `/${id}/notes`, { body: 'No further attempts in 24 hours.', status: 'resolved' })).statusCode).toBe(201);
    expect((await inj(admin, 'POST', `/${id}/notes`, { body: 'Closed after review.', status: 'closed' })).statusCode).toBe(201);
    let d = (await inj(admin, 'GET', `/${id}`)).json();
    expect(d.incident).toMatchObject({ status: 'closed', containedAt: c1, notes: 4 });
    expect(d.incident.resolvedAt).toBeTruthy(); expect(d.incident.closedAt).toBeTruthy();
    expect(d.notes.map((x: any) => [x.statusFrom, x.statusTo])).toEqual([[null, null], ['open', 'contained'], ['contained', 'resolved'], ['resolved', 'closed']]);
    expect((await inj(admin, 'POST', `/${id}/notes`, { body: 'One more thing.' })).json().error).toBe('incident_closed');
    expect((await inj(admin, 'POST', `/${id}/notes`, { body: 'Reopened: the same range came back.', status: 'open' })).json().status).toBe('open');
    d = (await inj(admin, 'GET', `/${id}`)).json();
    expect(d.incident).toMatchObject({ status: 'open', closedAt: null, containedAt: c1 });
    expect((await inj(admin, 'GET', '/?status=active')).json().incidents.some((i: any) => i.id === id)).toBe(true);
    expect((await inj(admin, 'GET', '/?status=closed')).json().incidents.some((i: any) => i.id === id)).toBe(false);
    expect((await sys(`select count(*)::int n from audit_log where action = 'incident.status' and target_id = $1`, [id])).rows[0].n).toBe(4);
  });

  it('details change through PATCH; notes cannot be edited or deleted by the app and incidents cannot be deleted', async () => {
    expect((await inj(admin, 'PATCH', `/${id}`, { severity: 'critical', affectedRecords: 12, ownerUserId: null })).statusCode).toBe(200);
    expect((await inj(admin, 'GET', `/${id}`)).json().incident).toMatchObject({ severity: 'critical', affectedRecords: 12, affectedUsers: 4, ownerUserId: null, status: 'open' });
    const note = (await sys('select id from security_incident_notes where incident_id = $1 limit 1', [id])).rows[0].id;
    const as = (q: string, p: unknown[]) => t.db.tx({ userId: admin.id, mfa: true }, x => x.query(q, p));
    expect((await as(`update security_incident_notes set body = 'changed' where id = $1`, [note])).rowCount).toBe(0);
    expect((await as(`delete from security_incident_notes where id = $1`, [note])).rowCount).toBe(0);
    expect((await as(`delete from security_incidents where id = $1`, [id])).rowCount).toBe(0);
    expect((await sys('select body from security_incident_notes where id = $1', [note])).rows[0].body).not.toBe('changed');
  });
});
