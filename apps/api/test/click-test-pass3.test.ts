// RR-221 (click test pass 3): the owner gets the wording notice when a Spotlight is created for approval and when an office edit sends it
// back; notice titles read plainly; a verified business cannot file a new verification request until the last 30 days of its check.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let admin2: User; let a: M; let b: M;
const n = Math.random().toString(36).slice(2, 7);
const sp = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
const gov = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/governance' + url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const monthAhead = (k: number) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
const titles = async (u: string, like: string) => (await sys(`select title from notifications where user_id = $1 and title like $2 order by created_at`, [u, like])).rows.map(r => r.title as string);
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); admin2 = await makeAdmin(t, 'programs_admin');
  a = await makeActiveMember(t, admin, `Pass Three Spot ${n}`); b = await makeActiveMember(t, admin, `Pass Three Verify ${n}`);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Spotlight wording notices', () => {
  it('notifies the owner when created with Send for approval now and when an office edit sends it back', async () => {
    const iv = (await sp(a.user, 'POST', '/interviews', { businessId: a.business.id, preferredMonth: monthAhead(21), topics: 'Our story in Dallas' })).json().id;
    await sp(admin, 'POST', `/interviews/${iv}`, { action: 'schedule', scheduledAt: new Date(Date.now() + 864e5).toISOString(), location: 'Studio' });
    await sp(admin, 'POST', `/interviews/${iv}`, { action: 'recorded' });
    expect((await sp(a.user, 'POST', `/interviews/${iv}`, { action: 'consent' })).statusCode).toBe(200);
    const body = { month: monthAhead(21), businessId: a.business.id, interviewId: iv, headline: `Pass Three ${n} builds Dallas`, story: 'A family business serving Dallas for three decades.', allowMultiple: true };
    const r = await sp(admin, 'POST', '/features', { ...body, submit: true });
    expect(r.statusCode, r.body).toBe(201);
    expect(await titles(a.user.id, 'Approve the wording of your Spotlight%')).toHaveLength(1);
    const f = r.json().id;
    const mine = (await sp(a.user, 'GET', `/features/mine?businessId=${a.business.id}`)).json().features.find((x: any) => x.id === f);
    expect((await sp(a.user, 'POST', `/features/${f}/wording`, { revision: mine.revision, approve: true })).statusCode).toBe(200);
    expect((await sp(admin, 'POST', `/features/${f}/status`, { action: 'approve' })).statusCode).toBe(200);
    expect((await sp(admin, 'PATCH', `/features/${f}`, { ...body, headline: `Pass Three ${n} keeps Dallas building` })).statusCode).toBe(200);
    expect(await titles(a.user.id, 'Approve the wording of your Spotlight%')).toHaveLength(2);
    // An edit that leaves the wording alone sends no second notice for the same revision.
    expect((await sp(admin, 'PATCH', `/features/${f}`, { ...body, headline: `Pass Three ${n} keeps Dallas building`, socialMessage: 'Share this' })).statusCode).toBe(200);
    expect(await titles(a.user.id, 'Approve the wording of your Spotlight%')).toHaveLength(2);
  });
});

describe('Business verification', () => {
  it('reads plainly and refuses a new request while the check has more than 30 days left', async () => {
    const base = { issuer: 'Texas Secretary of State', jurisdiction: 'Texas', scope: 'Authorized business representative', showOnProfile: false, businessId: b.business.id };
    const identity = (await gov(b.user, 'POST', '/credentials', { ...base, kind: 'Representative identity' })).json().id;
    const registration = (await gov(b.user, 'POST', '/credentials', { ...base, kind: 'Company registration', scope: 'Texas LLC in good standing' })).json().id;
    await gov(admin2, 'POST', `/credentials/${identity}/review`, { decision: 'verified', method: 'identity_sighting', note: 'Owner and authority seen on a video call.' });
    await gov(admin2, 'POST', `/credentials/${registration}/review`, { decision: 'verified', method: 'issuer_lookup', note: 'Checked the state business search.' });
    expect(await titles(b.user.id, 'Your company registration%')).toEqual(['Your company registration was checked']);
    const request = { businessId: b.business.id, identityCredentialId: identity, registrationCredentialId: registration, attest: true };
    const rid = (await gov(b.user, 'POST', '/business-verification', request)).json().id;
    expect((await gov(b.user, 'GET', `/business-verification?businessId=${b.business.id}`)).json().business.canAsk).toBe(true);
    expect((await gov(admin, 'POST', `/business-verification/${rid}/review`, { decision: 'verified', note: 'Legal name and authority confirmed.' })).statusCode).toBe(200);
    expect(await titles(b.user.id, 'Your business%')).toEqual(['Your business was verified']);
    const st = (await gov(b.user, 'GET', `/business-verification?businessId=${b.business.id}`)).json().business;
    expect(st).toMatchObject({ status: 'verified', canAsk: false });
    expect(st.renewFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const again = await gov(b.user, 'POST', '/business-verification', request);
    expect(again.statusCode).toBe(409); expect(again.json().error).toBe('already_verified');
  });
});
