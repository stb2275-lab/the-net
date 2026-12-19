import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, type TestApp, type User } from './helpers.js';

let t: TestApp; let writer: User; let other: User;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/governance' + url, headers: u.auth, payload: payload as any });
const item = async (u: User, id: string) => (await inj(u, 'GET', '/policy')).json().items.find((x: any) => x.id === id);

beforeAll(async () => {
  t = await makeApp();
  writer = await makeAdmin(t, 'programs_admin');
  other = await makeAdmin(t, 'programs_admin');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('policy position needs a second administrator', () => {
  it('the writer cannot approve, another administrator can', async () => {
    const id = (await inj(writer, 'POST', '/policy', { jurisdiction: 'Texas Legislature', ident: 'HB 0001', title: 'Second approver check', stage: 'Public hearing',
      officialUrl: 'https://capitol.texas.gov/', summary: 'Test item for the second approver rule.', topics: ['test'], position: 'Draft position text.' })).json().id;
    expect(await item(writer, id)).toMatchObject({ positionStatus: 'draft', positionWrittenByMe: true, canApprovePosition: false });
    expect(await item(other, id)).toMatchObject({ positionWrittenByMe: false, canApprovePosition: true });
    const r = await inj(writer, 'POST', `/policy/${id}/approve-position`);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('second_approver_required');
    expect((await item(writer, id)).positionStatus).toBe('draft');
    expect((await inj(other, 'POST', `/policy/${id}/approve-position`)).statusCode).toBe(200);
    expect((await item(writer, id)).positionStatus).toBe('approved');
  });
  it('rewriting the position moves it back to draft and makes the rewriter its writer', async () => {
    const id = (await inj(writer, 'POST', '/policy', { jurisdiction: 'City of Dallas', ident: 'Ord. 0002', title: 'Rewrite check', stage: 'Public hearing',
      officialUrl: 'https://dallascityhall.com/', summary: 'Test item for rewrites.', topics: ['test'], position: 'First text.' })).json().id;
    expect((await inj(other, 'PATCH', `/policy/${id}`, { position: 'Second text.' })).statusCode).toBe(200);
    expect(await item(other, id)).toMatchObject({ positionStatus: 'draft', positionWrittenByMe: true, canApprovePosition: false });
    expect((await inj(other, 'POST', `/policy/${id}/approve-position`)).json().error).toBe('second_approver_required');
    expect((await inj(writer, 'POST', `/policy/${id}/approve-position`)).statusCode).toBe(200);
  });
});
