// RR-97 (PROMPT 15: S25-0509, 0510, 0512 to 0516, 0521 to 0523, 0525): industry communities. Administrators create as many as they need over
// one or more catalog industries, name moderators and community sponsors (current sponsors only); active members join one or many, which also
// joins the group messaging room; the community page gathers the industry feed, directory with introductions and referrals wanted, events and
// open opportunities. Moderators can remove a member. Visitors and members without a current membership cannot see communities.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, uniq, industryId, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let s: M; let lone: User; let cons: number; let fin: number; let assoc: string;
const n = Math.random().toString(36).slice(2, 8);
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/communities' + url, headers: u?.auth ?? {}, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const pdf = (x: string) => Buffer.from('%PDF-1.4\n% ' + x + '\n%%EOF').toString('base64');
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  cons = await industryId(t, 'construction'); fin = await industryId(t, 'finance');
  a = await makeActiveMember(t, admin, `Community Alpha Builders ${n}`); b = await makeActiveMember(t, admin, `Community Beta Lending ${n}`); s = await makeActiveMember(t, admin, `Community Sponsor Supply ${n}`);
  lone = await register(t, 'No Membership Person');
  assoc = (await sys('select association_id from businesses where id = $1', [a.business.id])).rows[0].association_id;
  await sys(`update businesses set primary_industry_id = $2, referral_preferences = 'Commercial remodels' where id = $1`, [a.business.id, cons]);
  await sys(`update businesses set primary_industry_id = $2 where id = $1`, [b.business.id, fin]);
  await sys(`delete from business_industries where business_id = $1`, [b.business.id]);
  await sys(`insert into business_industries (business_id, industry_id) values ($1, $2) on conflict do nothing`, [b.business.id, fin]);
  await sys(`update businesses set primary_industry_id = $2 where id = $1`, [s.business.id, cons]);
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Industry communities', () => {
  let cid: string; let slug: string;
  it('administrators create communities over catalog industries; others cannot', async () => {
    expect((await inj(a.user, 'POST', '/', { name: `Builders ${n}`, industryIds: [cons] })).statusCode).toBe(403);
    expect((await inj(admin, 'POST', '/', { name: `Builders ${n}`, industryIds: [999999] })).statusCode).toBe(400);
    const r = await inj(admin, 'POST', '/', { name: `Builders and Trades ${n}`, description: 'Construction businesses working together.', industryIds: [cons] });
    expect(r.statusCode, r.body).toBe(201);
    cid = r.json().id; slug = r.json().slug;
    expect(slug).toBe(`builders-and-trades-${n}`);
    expect((await inj(admin, 'POST', '/', { name: `Builders and Trades ${n}`, industryIds: [cons] })).statusCode).toBe(400);
    const r2 = await inj(admin, 'POST', '/', { name: `Money ${n}`, slug: `money-${n}`, industryIds: [fin] });
    expect(r2.statusCode).toBe(201);
    const list = (await inj(a.user, 'GET', '/')).json();
    expect(list.canManage).toBe(false);
    expect(list.communities.filter((c: any) => c.name.endsWith(n)).map((c: any) => c.name).sort()).toEqual([`Builders and Trades ${n}`, `Money ${n}`]);
    expect(list.communities.find((c: any) => c.id === cid)).toMatchObject({ members: 0, joined: false, industries: [{ id: cons }] });
    expect((await inj(lone, 'GET', '/')).statusCode).toBe(403);
    expect((await inj(null, 'GET', '/')).statusCode).toBe(401);
  });
  it('members join one or many communities and their messaging rooms, and can leave', async () => {
    expect((await inj(a.user, 'POST', `/${cid}/join`, {})).json()).toEqual({ ok: true, joined: true });
    const money = (await inj(a.user, 'GET', '/')).json().communities.find((c: any) => c.slug === `money-${n}`);
    expect((await inj(a.user, 'POST', `/${money.id}/join`, {})).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', '/')).json().communities.filter((c: any) => c.joined && c.name.endsWith(n))).toHaveLength(2);
    const page = (await inj(a.user, 'GET', `/${slug}`)).json();
    expect(page.community).toMatchObject({ name: `Builders and Trades ${n}`, joined: true, members: 1, canModerate: false });
    const roomId = page.community.room.split('id=')[1];
    const room = await t.app.inject({ method: 'GET', url: `/v1/spotlight/rooms/${roomId}`, headers: a.user.auth });
    expect(room.statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/rooms/${roomId}`, headers: b.user.auth })).statusCode).toBe(404);
    expect((await inj(b.user, 'GET', `/${slug}`)).json().community.room).toBeNull();
    expect((await inj(a.user, 'POST', `/${money.id}/join`, { leave: true })).json()).toEqual({ ok: true, joined: false });
    expect((await inj(lone, 'POST', `/${cid}/join`, {})).statusCode).toBe(403);
  });
  it('the community page gathers the industry feed, directory, events and opportunities', async () => {
    await sys(`insert into posts (association_id, author_user_id, business_id, kind, body, status, published_at, industry_id) values
      ($1,$2,$3,'text',$5,'published',now(),$4), ($1,$6,$7,'text',$8,'published',now(),$9)`, [assoc, a.user.id, a.business.id, cons, `New crane on site ${n}`, b.user.id, b.business.id, `Rates update ${n}`, fin]);
    await sys(`insert into events (association_id, organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, status, visibility, industry_id)
      values ($1,$2,$3,'networking',$5, now() + interval '10 days', now() + interval '10 days 2 hours','America/Chicago','published','public',$4)`, [assoc, a.business.id, a.user.id, cons, `Builders breakfast ${n}`]);
    await sys(`insert into exchange_posts (association_id, business_id, user_id, kind, title, details, offering, seeking, industry_id, status) values ($1,$2,$3,'barter',$5,'Need two framers next month','Concrete work','Framing crew',$4,'open')`,
      [assoc, a.business.id, a.user.id, cons, `Framers wanted ${n}`]);
    await sys(`insert into jobs (association_id, business_id, user_id, title, kind, location, description, apply_email, status) values ($1,$2,$3,$4,'full_time','Plano','Site work for commercial builds','jobs@example.org','open')`,
      [assoc, s.business.id, s.user.id, `Site supervisor ${n}`]);
    const p = (await inj(b.user, 'GET', `/${slug}`)).json();
    expect(p.feed.map((x: any) => x.body)).toContain(`New crane on site ${n}`);
    expect(p.feed.map((x: any) => x.body)).not.toContain(`Rates update ${n}`);
    const al = p.directory.find((x: any) => x.businessId === a.business.id);
    expect(al).toMatchObject({ name: `Community Alpha Builders ${n}`, referralsWanted: 'Commercial remodels',
      actions: { requestIntroduction: `/portal/introductions?to=${a.business.id}`, sendReferral: `/portal/referrals?tab=new&to=${a.business.id}` } });
    expect(p.directory.find((x: any) => x.businessId === b.business.id)).toBeUndefined();
    expect(p.events.map((e: any) => e.title)).toContain(`Builders breakfast ${n}`);
    expect(p.opportunities.find((o: any) => o.title === `Framers wanted ${n}`)).toMatchObject({ kind: 'Barter', detail: 'Framing crew' });
    // Other test files count open requests, so this one is closed once checked.
    await sys(`update exchange_posts set status = 'closed' where title = $1`, [`Framers wanted ${n}`]);
    expect(p.opportunities.find((o: any) => o.title === `Site supervisor ${n}`)).toMatchObject({ kind: 'Job opening' });
    expect((await inj(lone, 'GET', `/${slug}`)).statusCode).toBe(403);
  });
  it('administrators name moderators and current sponsors; a moderator can remove a member', async () => {
    expect((await inj(admin, 'POST', `/${cid}/sponsors`, { businessId: s.business.id })).statusCode).toBe(400);
    const tr = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/tiers', headers: admin.auth, payload: { key: uniq('comm').replace(/[^a-z0-9_]/g, '').slice(0, 30), name: 'Gold', priceCents: 10000, interval: 'year', benefits: ['Recognition'] } });
    const ap = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/applications', headers: s.user.auth, payload: { businessId: s.business.id, tierId: tr.json().id } }); const id = ap.json().id;
    const up = await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/agreement`, headers: admin.auth, payload: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(id) } });
    await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/sign`, headers: s.user.auth, payload: { fullName: 'Owner Name', title: 'Owner', agreementSha256: up.json().sha256, agree: true } });
    expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/decision`, headers: admin.auth, payload: { decision: 'approved', note: 'Approved' } })).statusCode).toBe(200);
    expect((await inj(admin, 'POST', `/${cid}/sponsors`, { businessId: s.business.id })).statusCode).toBe(200);
    expect((await inj(a.user, 'POST', `/${cid}/sponsors`, { businessId: s.business.id })).statusCode).toBe(403);
    expect((await inj(a.user, 'GET', `/${slug}`)).json().sponsors).toEqual([{ businessId: s.business.id, name: `Community Sponsor Supply ${n}`, label: 'Sponsor, Gold', link: expect.stringMatching(/^\/sponsors\//) }]);

    expect((await inj(admin, 'POST', `/${cid}/moderators`, { userId: lone.id })).statusCode).toBe(400);
    expect((await inj(admin, 'POST', `/${cid}/moderators`, { userId: b.user.id })).statusCode).toBe(200);
    const pb = (await inj(b.user, 'GET', `/${slug}`)).json();
    expect(pb.community).toMatchObject({ canModerate: true, joined: true, members: 2 });
    expect(pb.moderators.map((m: any) => m.userId)).toEqual([b.user.id]);
    expect((await inj(a.user, 'POST', `/${cid}/members/${b.user.id}/remove`)).statusCode).toBe(403);
    expect((await inj(b.user, 'POST', `/${cid}/members/${a.user.id}/remove`)).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', `/${slug}`)).json().community).toMatchObject({ joined: false, members: 1, room: null });
    expect((await sys(`select action from audit_log where target_id = $1::text order by at, id`, [cid])).rows.map(r => r.action))
      .toEqual(['community.create', 'community.sponsor_add', 'community.moderator_add', 'community.member_remove']);
  });
  it('archiving hides a community from members', async () => {
    expect((await inj(admin, 'PATCH', `/${cid}`, { status: 'archived', industryIds: [cons, fin] })).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', `/${slug}`)).statusCode).toBe(404);
    expect((await inj(a.user, 'GET', '/')).json().communities.find((c: any) => c.id === cid)).toBeUndefined();
    expect((await inj(admin, 'GET', `/${slug}`)).json().community).toMatchObject({ status: 'archived', industries: expect.arrayContaining([expect.objectContaining({ id: cons }), expect.objectContaining({ id: fin })]) });
  });
});
