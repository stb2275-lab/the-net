// M-20 (Steven, 16 December 2026: "make the CRM has leadership portal login and only them with messaging inside and emails to send to each other").
// Leaders are board seat holders, administrators and people the office adds. Only leaders see the leader list and leadership mail,
// and mail with To, CC and replies reaches only current leaders. Nothing is sent by email from the server.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, register, type TestApp, type User } from './helpers.js';

let t: TestApp; let office: User; let boardMember: User; let added: User; let member: User; let former: User;
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/leadership' + url, headers: u.auth, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  office = await makeAdmin(t, 'membership_admin');
  boardMember = await register(t, 'Board Director');
  added = await register(t, 'Chapter Chair');
  member = await register(t, 'Ordinary Member');
  former = await register(t, 'Former Leader');
  await q(`insert into board_seats(association_id, user_id, title) select id, $1, 'Treasurer' from associations where slug = 'the-net'`, [boardMember.id]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('leadership portal', () => {
  it('tells a member they are not a leader and keeps the leader list and mail from them', async () => {
    expect((await inj(member, 'GET', '/me')).json()).toMatchObject({ leader: false });
    expect((await inj(member, 'GET', '/leaders')).statusCode).toBe(403);
    expect((await inj(member, 'GET', '/mail')).statusCode).toBe(403);
    expect((await inj(member, 'POST', '/mail', { subject: 'x', to: [boardMember.id], body: 'x' })).statusCode).toBe(403);
    expect((await inj(boardMember, 'GET', '/me')).json()).toMatchObject({ leader: true, canManage: false });
  });

  it('lets the office add and remove leaders by account email, and nobody else', async () => {
    expect((await inj(boardMember, 'POST', '/leaders', { email: added.email, title: 'Chapter chair' })).statusCode).toBe(403);
    expect((await inj(office, 'POST', '/leaders', { email: 'nobody-here@example.org', title: 'Chair' })).statusCode).toBe(404);
    const r = await inj(office, 'POST', '/leaders', { email: added.email, title: 'Chapter chair' });
    expect(r.statusCode).toBe(201);
    expect((await inj(office, 'POST', '/leaders', { email: former.email, title: 'Past chair' })).statusCode).toBe(201);
    const list = (await inj(added, 'GET', '/leaders')).json().leaders;
    const byId = new Map(list.map((l: any) => [l.userId, l]));
    expect((byId.get(boardMember.id) as any).roles).toEqual(['Board: Treasurer']);
    expect((byId.get(added.id) as any)).toMatchObject({ email: added.email, roles: ['Leadership: Chapter chair'], added: true });
    expect((byId.get(office.id) as any).roles).toEqual(['Administrator: Membership administrator']);
    expect(byId.has(member.id)).toBe(false);
    expect((await inj(office, 'DELETE', `/leaders/${boardMember.id}`)).statusCode).toBe(404);
  });

  it('sends leadership mail with To and CC, notifies in the app, and replies reach everyone on the thread', async () => {
    const bad = await inj(added, 'POST', '/mail', { subject: 'Agenda', to: [member.id], body: 'Draft agenda attached in the board packet.' });
    expect(bad.statusCode).toBe(400);
    const s = await inj(added, 'POST', '/mail', { subject: 'January agenda', to: [boardMember.id], cc: [office.id, former.id], body: 'Here is the January agenda.' });
    expect(s.statusCode, s.body).toBe(201);
    const id = s.json().threadId;
    const inbox = (await inj(boardMember, 'GET', '/mail')).json().threads;
    expect(inbox.find((x: any) => x.id === id)).toMatchObject({ subject: 'January agenda', unread: 1, lastFrom: 'Chapter Chair' });
    expect((await inj(added, 'GET', '/mail?box=sent')).json().threads.some((x: any) => x.id === id)).toBe(true);
    const n = await q(`select user_id, link from notifications where event_key = 'leader.mail' and link like $1 order by user_id`, [`%${id}%`]);
    expect(n.map(x => x.user_id).sort()).toEqual([boardMember.id, office.id, former.id].sort());
    const stored = await q('select body_enc from leader_mail_messages where thread_id = $1', [id]);
    expect(stored[0].body_enc).not.toContain('January agenda');

    const view = (await inj(boardMember, 'GET', `/mail/threads/${id}`)).json();
    expect(view.messages[0]).toMatchObject({ body: 'Here is the January agenda.', from: { name: 'Chapter Chair' } });
    expect(view.messages[0].to.map((x: any) => x.userId)).toEqual([boardMember.id]);
    expect(view.messages[0].cc.map((x: any) => x.userId).sort()).toEqual([office.id, former.id].sort());
    expect((await inj(boardMember, 'GET', '/mail')).json().threads.find((x: any) => x.id === id).unread).toBe(0);

    const rp = await inj(boardMember, 'POST', `/mail/threads/${id}/reply`, { body: 'Looks good. Add the budget item.' });
    expect(rp.statusCode).toBe(201);
    const after = (await inj(added, 'GET', `/mail/threads/${id}`)).json();
    expect(after.messages).toHaveLength(2);
    expect(after.messages[1].to.map((x: any) => x.userId)).toEqual([added.id]);
    expect(after.messages[1].cc.map((x: any) => x.userId).sort()).toEqual([office.id, former.id].sort());
    expect((await inj(member, 'GET', `/mail/threads/${id}`)).statusCode).toBe(403);
    const rls = await t.db.tx({ userId: member.id, mfa: false }, s => s.query('select (select count(*) from leader_mail_messages where thread_id = $1)::int m, (select count(*) from leader_mail_threads where id = $1)::int th', [id]));
    expect(rls.rows[0]).toEqual({ m: 0, th: 0 });
  });

  it('keeps old mail out of reach of a removed leader and archives per person until a new message', async () => {
    const id = (await inj(added, 'GET', '/mail?box=sent')).json().threads[0].id;
    expect((await inj(office, 'DELETE', `/leaders/${former.id}`)).statusCode).toBe(200);
    expect((await inj(former, 'GET', `/mail/threads/${id}`)).statusCode).toBe(403);
    const view = (await inj(added, 'GET', `/mail/threads/${id}`)).json();
    expect(view.messages[0].cc.find((x: any) => x.userId === former.id).name).toBe('Former Leader');
    expect((await inj(added, 'POST', `/mail/threads/${id}/reply`, { body: 'Former leader stays off.', to: [former.id] })).statusCode).toBe(400);

    expect((await inj(boardMember, 'POST', `/mail/threads/${id}/archive`, { archived: true })).statusCode).toBe(200);
    expect((await inj(boardMember, 'GET', '/mail')).json().threads.some((x: any) => x.id === id)).toBe(false);
    expect((await inj(boardMember, 'GET', '/mail?box=archived')).json().threads.some((x: any) => x.id === id)).toBe(true);
    expect((await inj(added, 'GET', '/mail?box=sent')).json().threads.some((x: any) => x.id === id)).toBe(true);
    await inj(added, 'POST', `/mail/threads/${id}/reply`, { body: 'One more item.', to: [boardMember.id] });
    expect((await inj(boardMember, 'GET', '/mail')).json().threads.some((x: any) => x.id === id)).toBe(true);
  });
});
