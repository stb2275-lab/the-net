// S-14 Share kit (MBP 07 acceptance: approve and publish a spotlight item, share it manually, and the app tells apart share intent, confirmed
// posting and tracked clicks; withdraw it and its assets and tracking link are disabled).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let featured: M; let sharer: M; let other: M; let visitor: User; let item = ''; let pending = ''; let link = '';
const kit = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/share-kit' + url, headers: u ? u.auth : { 'x-thenet-association': 'the-net' }, payload: payload as any });
const spot = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  featured = await makeActiveMember(t, admin, 'Kit Featured Bakery');
  sharer = await makeActiveMember(t, admin, 'Kit Sharer Agency');
  other = await makeActiveMember(t, admin, 'Kit Other Studio');
  visitor = await register(t, 'Kit Visitor');
  item = (await spot(featured.user, 'POST', '/library', { businessId: featured.business.id, kind: 'graphic', title: 'Holiday spotlight graphic', url: 'https://img.example.com/bakery-spotlight.png', caption: 'Meet Kit Featured Bakery, a member of THE NET.' })).json().id;
  // An item the Spotlight team adds waits for the business to approve it and cannot be shared until then.
  pending = (await spot(admin, 'POST', '/library', { businessId: featured.business.id, kind: 'photo', title: 'Team photo from the meeting', url: 'https://img.example.com/team.jpg' })).json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('share kit', () => {
  it('lists only approved items to active members', async () => {
    const ids = (await kit(sharer.user, 'GET', `/items?businessId=${sharer.business.id}`)).json().items.map((i: any) => i.id);
    expect(ids).toContain(item); expect(ids).not.toContain(pending);
    expect((await kit(sharer.user, 'POST', `/items/${pending}/link`, { businessId: sharer.business.id })).statusCode).toBe(404);
    expect((await kit(visitor, 'GET', `/items?businessId=${sharer.business.id}`)).statusCode).toBe(403);
  });

  it('keeps share intent, confirmed posts and tracked clicks apart', async () => {
    link = (await kit(sharer.user, 'POST', `/items/${item}/link`, { businessId: sharer.business.id })).json().trackedLink;
    expect(link).toMatch(/\/s\/[A-Za-z0-9_-]{16}$/);
    expect((await kit(sharer.user, 'POST', `/items/${item}/link`, { businessId: sharer.business.id })).json().trackedLink).toBe(link);
    for (const action of ['copy_caption', 'copy_link', 'download']) expect((await kit(sharer.user, 'POST', `/items/${item}/intent`, { businessId: sharer.business.id, action })).statusCode).toBe(204);
    expect((await kit(sharer.user, 'POST', `/items/${item}/intent`, { businessId: sharer.business.id, action: 'channel', channel: 'linkedin' })).statusCode).toBe(204);
    expect((await kit(sharer.user, 'POST', `/items/${item}/intent`, { businessId: sharer.business.id, action: 'channel' })).statusCode).toBe(400);
    let s = (await kit(featured.user, 'GET', `/items/${item}/stats?businessId=${featured.business.id}`)).json();
    expect(s).toMatchObject({ confirmedPosts: 0, trackedClicks: 0 });
    expect(s.intents.reduce((n: number, x: any) => n + x.n, 0)).toBe(4);
    const token = link.split('/s/')[1];
    const go = await kit(null, 'GET', `/go/${token}`);
    expect(go.json().url).toBe('https://img.example.com/bakery-spotlight.png');
    await kit(null, 'GET', `/go/${token}`);
    expect((await spot(sharer.user, 'POST', '/shares', { businessId: sharer.business.id, featuredBusinessId: featured.business.id, platform: 'linkedin', url: 'https://www.linkedin.com/posts/kit-sharer-1', itemId: item })).statusCode).toBe(201);
    s = (await kit(featured.user, 'GET', `/items/${item}/stats?businessId=${featured.business.id}`)).json();
    expect(s).toMatchObject({ scope: 'all sharers', confirmedPosts: 1, trackedClicks: 2 });
    expect(s.intents.reduce((n: number, x: any) => n + x.n, 0)).toBe(4);
    const mine = (await kit(other.user, 'GET', `/items/${item}/stats?businessId=${other.business.id}`)).json();
    expect(mine).toMatchObject({ scope: 'your business', confirmedPosts: 0, trackedClicks: 0, intents: [] });
  });

  it('another member cannot read the sharer intents or links directly', async () => {
    const assoc = (await t.db.system(s => s.query('select association_id a from share_links limit 1'))).rows[0].a;
    const n = (await t.db.tx({ userId: other.user.id, mfa: false, associationId: assoc }, s => s.query('select (select count(*) from share_intents)::int a, (select count(*) from share_links)::int b'))).rows[0];
    expect(n).toEqual({ a: 0, b: 0 });
  });

  it('only the featured business withdraws; withdrawal disables the kit, the tracked link and new confirmed posts', async () => {
    expect((await kit(sharer.user, 'POST', `/items/${item}/withdraw`, { reason: 'Not mine' })).statusCode).toBe(403);
    expect((await kit(featured.user, 'POST', `/items/${item}/withdraw`, { reason: 'Photo is out of date' })).statusCode).toBe(200);
    expect((await kit(null, 'GET', `/go/${link.split('/s/')[1]}`)).statusCode).toBe(404);
    expect((await kit(sharer.user, 'GET', `/items?businessId=${sharer.business.id}`)).json().items.map((i: any) => i.id)).not.toContain(item);
    expect((await kit(sharer.user, 'POST', `/items/${item}/intent`, { businessId: sharer.business.id, action: 'copy_link' })).statusCode).toBe(404);
    expect((await spot(sharer.user, 'POST', '/shares', { businessId: sharer.business.id, featuredBusinessId: featured.business.id, platform: 'facebook', url: 'https://www.facebook.com/kit-sharer/posts/2', itemId: item })).statusCode).toBe(400);
    expect((await spot(sharer.user, 'GET', '/library')).json().items.map((i: any) => i.id)).not.toContain(item);
    const own = (await spot(featured.user, 'GET', `/library?businessId=${featured.business.id}`)).json().items.find((i: any) => i.id === item);
    expect(own.withdrawn.reason).toBe('Photo is out of date');
  });
});
