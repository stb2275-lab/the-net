// RR-136 (C21-0157; matching member app R-136): the Social profiles view of the member directory lists member businesses in good standing
// that chose to list social accounts, shows each link only when it is on its platform's own host, in platform order, and filters by
// search, industry and platform with counts.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, makeBusiness, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let c: M; let d: M;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, url: string) => t.app.inject({ method: 'GET', url, headers: u.auth });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const list = async (u: User, qs = '') => (await go(u, `/v1/classroom/members/social?q=${n}${qs}`)).json();
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Social Alpha ${n}`); b = await makeActiveMember(t, admin, `Social Beta ${n}`);
  c = await makeActiveMember(t, admin, `Social Gamma ${n}`); d = await makeActiveMember(t, admin, `Social Delta ${n}`);
  const ind = (await sys('select id, name_en from industries order by id limit 2')).rows;
  await sys(`update businesses set social_links = $2, website = 'https://alpha.example.com', city = 'Dallas', region = 'TX', primary_industry_id = $3 where id = $1`,
    [a.business.id, ['https://www.youtube.com/@alpha', 'https://evil.example.net/instagram.com/alpha', 'https://www.instagram.com/alpha', 'https://facebook.com.evil.example/alpha', 'https://www.facebook.com/alpha'], ind[0].id]);
  await sys(`update businesses set social_links = $2, website = null, city = 'Plano', region = 'TX', primary_industry_id = $3 where id = $1`,
    [b.business.id, ['https://www.instagram.com/beta', 'https://wa.me/12145550100', 'https://business.google.com/beta'], ind[1].id]);
  await sys(`update businesses set social_links = $2 where id = $1`, [c.business.id, ['https://www.linkedin.com/company/gamma']]);
  await sys(`update memberships set status = 'suspended', suspended_reason = 'Dues review', updated_at = now() where business_id = $1`, [c.business.id]);
  await sys(`update businesses set social_links = $2 where id = $1`, [d.business.id, ['https://notasocialsite.example.org/delta']]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Social profiles directory', () => {
  it('lists businesses in good standing with social links, own-host links only, in platform order, with the owner, area and industry', async () => {
    const r = await list(a.user);
    expect(r.profiles.map((p: any) => p.business)).toEqual([`Social Alpha ${n}`, `Social Beta ${n}`]);
    const al = r.profiles[0];
    expect(al).toMatchObject({ businessId: a.business.id, person: `Social Alpha ${n} Owner`, city: 'Dallas', region: 'TX' });
    expect(al.industry).toBeTruthy();
    expect(al.links).toEqual([
      { platform: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/alpha' },
      { platform: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/alpha' },
      { platform: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/@alpha' },
      { platform: 'website', label: 'Website', url: 'https://alpha.example.com' }]);
    expect(r.profiles[1].links.map((l: any) => l.label)).toEqual(['Instagram', 'WhatsApp', 'Google Business Profile']);
    expect(JSON.stringify(r)).not.toContain('evil.example');
    expect(JSON.stringify(r)).not.toContain('Gamma');
    expect(JSON.stringify(r)).not.toContain('Delta');
  });

  it('platform counts follow search and industry; the platform filter narrows the rows', async () => {
    const r = await list(b.user);
    expect(r.platforms).toEqual([{ key: 'facebook', label: 'Facebook', count: 1 }, { key: 'instagram', label: 'Instagram', count: 2 }, { key: 'youtube', label: 'YouTube', count: 1 },
      { key: 'whatsapp', label: 'WhatsApp', count: 1 }, { key: 'google', label: 'Google Business Profile', count: 1 }]);
    expect(r.total).toBe(2);
    expect((await list(b.user, '&platform=whatsapp')).profiles.map((p: any) => p.business)).toEqual([`Social Beta ${n}`]);
    expect((await list(b.user, '&platform=instagram')).profiles).toHaveLength(2);
    expect((await list(b.user, '&platform=linkedin')).profiles).toEqual([]);
    const ind = r.profiles[0].industry;
    const f = await list(b.user, `&industry=${encodeURIComponent(ind)}`);
    expect(f.profiles.map((p: any) => p.business)).toEqual([`Social Alpha ${n}`]);
    expect(f.platforms.find((p: any) => p.key === 'instagram').count).toBe(1);
    expect(r.industries).toContain(ind);
    expect((await go(b.user, `/v1/classroom/members/social?q=Plano ${n}`)).json().profiles).toEqual([]);
    expect((await go(b.user, '/v1/classroom/members/social?platform=myspace')).statusCode).toBe(400);
  });

  it('a pending applicant and a suspended member get 403', async () => {
    const ap = await register(t, 'Social Applicant'); const pb = await makeBusiness(t, ap, `Social Pending ${n}`);
    expect((await t.app.inject({ method: 'POST', url: '/v1/membership/applications', headers: ap.auth, payload: { businessId: pb.id, attest: true } })).statusCode).toBe(201);
    expect((await go(ap, '/v1/classroom/members/social')).statusCode).toBe(403);
    expect((await go(c.user, '/v1/classroom/members/social')).statusCode).toBe(403);
  });
});
