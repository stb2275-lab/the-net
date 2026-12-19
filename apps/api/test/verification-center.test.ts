// V30 0065 verification center: credentials carry jurisdiction and scope, a reviewer names how each was checked, a submission
// cannot be changed after it is sent, a representative identity stays private, public badges show only current opted-in
// credentials, and a business is verified only on a current identity check plus a current company registration.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let admin2: User; let a: M; let b: M; let c: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/governance' + url, headers: u ? u.auth : {}, payload: payload as any });
const base = { issuer: 'Texas Secretary of State', jurisdiction: 'Texas', scope: 'Authorized business representative', showOnProfile: false };

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  admin2 = await makeAdmin(t, 'programs_admin');
  a = await makeActiveMember(t, admin, 'Verify Alpha');
  b = await makeActiveMember(t, admin, 'Verify Beta');
  c = await makeActiveMember(t, admin, 'Verify Gamma');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('verification center', () => {
  it('needs jurisdiction and scope, a check method, and keeps an identity check private', async () => {
    expect((await inj(a.user, 'POST', '/credentials', { businessId: a.business.id, kind: 'Bond', issuer: 'Surety Co' })).statusCode).toBe(400);
    expect((await inj(a.user, 'POST', '/credentials', { ...base, businessId: a.business.id, kind: 'Representative identity', number: 'DL-1234' })).statusCode).toBe(400);
    const id = (await inj(a.user, 'POST', '/credentials', { ...base, businessId: a.business.id, kind: 'Bond', issuer: 'Surety Co', scope: 'Contract bond up to 50,000', showOnProfile: true })).json().id;
    expect((await inj(admin2, 'POST', `/credentials/${id}/review`, { decision: 'verified', note: 'Checked with the surety directly.' })).statusCode).toBe(409);
    expect((await inj(admin2, 'POST', `/credentials/${id}/review`, { decision: 'verified', method: 'identity_sighting', note: 'Checked with the surety directly.' })).statusCode).toBe(409);
    expect((await inj(admin2, 'POST', `/credentials/${id}/review`, { decision: 'verified', method: 'issuer_confirmation', note: 'Checked with the surety directly.' })).statusCode).toBe(200);
    const pub = (await inj(c.user, 'GET', `/credentials?businessId=${a.business.id}`)).json().credentials;
    expect(pub).toEqual([expect.objectContaining({ id, kind: 'Bond', jurisdiction: 'Texas', status: 'verified', numberLast4: null })]);
    expect(pub[0].reviewMethod).toBeUndefined();
    // The office can revoke a verified credential, and the badge goes away.
    expect((await inj(admin2, 'POST', `/credentials/${id}/review`, { decision: 'revoked', note: 'The surety cancelled the bond.' })).statusCode).toBe(200);
    expect((await inj(c.user, 'GET', `/credentials?businessId=${a.business.id}`)).json().credentials).toHaveLength(0);
  });

  it('a sent credential cannot be edited, and a credential not opted in never shows publicly', async () => {
    const id = (await inj(a.user, 'POST', '/credentials', { ...base, businessId: a.business.id, kind: 'Business license', issuer: 'City of Plano', scope: 'General business' })).json().id;
    await expect(t.db.system(x => x.query("update credentials set issuer = 'Changed' where id = $1", [id]))).rejects.toThrow(/immutable/);
    expect((await inj(admin2, 'POST', `/credentials/${id}/review`, { decision: 'verified', method: 'issuer_lookup', note: 'Checked the city lookup page.' })).statusCode).toBe(200);
    expect((await inj(c.user, 'GET', `/credentials?businessId=${a.business.id}`)).json().credentials.map((x: any) => x.id)).not.toContain(id);
  });

  it('verifies a business only on a current identity check and company registration, and expires when one is withdrawn', async () => {
    const identity = (await inj(b.user, 'POST', '/credentials', { ...base, businessId: b.business.id, kind: 'Representative identity' })).json().id;
    const registration = (await inj(b.user, 'POST', '/credentials', { ...base, businessId: b.business.id, kind: 'Company registration', scope: 'Texas LLC in good standing', showOnProfile: true })).json().id;
    const request = { businessId: b.business.id, identityCredentialId: identity, registrationCredentialId: registration, attest: true };
    expect((await inj(b.user, 'POST', '/business-verification', request)).statusCode).toBe(409);
    expect((await inj(admin2, 'POST', `/credentials/${identity}/review`, { decision: 'verified', method: 'issuer_lookup', note: 'Wrong method for identity.' })).statusCode).toBe(409);
    expect((await inj(admin2, 'POST', `/credentials/${identity}/review`, { decision: 'verified', method: 'identity_sighting', note: 'Owner and authority seen on a video call.' })).statusCode).toBe(200);
    expect((await inj(admin2, 'POST', `/credentials/${registration}/review`, { decision: 'verified', method: 'issuer_lookup', note: 'Checked the state business search.' })).statusCode).toBe(200);
    const pub = (await inj(c.user, 'GET', `/credentials?businessId=${b.business.id}`)).json().credentials;
    expect(pub.map((v: any) => v.id)).toEqual([registration]);
    const sent = await inj(b.user, 'POST', '/business-verification', request); expect(sent.statusCode, sent.body).toBe(201);
    const rid = sent.json().id;
    expect((await inj(b.user, 'POST', '/business-verification', request)).json().id).toBe(rid);
    expect((await inj(c.user, 'GET', `/business-verification?businessId=${b.business.id}`)).statusCode).toBe(403);
    expect((await inj(admin2, 'POST', `/business-verification/${rid}/review`, { decision: 'verified', note: 'Legal name and authority confirmed.' })).statusCode).toBe(403);
    const ok = await inj(admin, 'POST', `/business-verification/${rid}/review`, { decision: 'verified', note: 'Legal name and authority confirmed.' }); expect(ok.statusCode, ok.body).toBe(200);
    const st = (await inj(b.user, 'GET', `/business-verification?businessId=${b.business.id}`)).json().business;
    expect(st.status).toBe('verified'); expect(st.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The office shortcut is closed while a request waits; here the request is decided, so it is open again.
    expect((await inj(b.user, 'POST', `/credentials/${identity}/withdraw`)).statusCode).toBe(200);
    expect((await inj(b.user, 'GET', `/business-verification?businessId=${b.business.id}`)).json().business.status).toBe('expired');
  });
});
