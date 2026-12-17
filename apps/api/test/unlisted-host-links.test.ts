// W-04: a business page link (/m/slug) is sent only while the business is listed (membership in standing). An event or feed post by a business
// whose membership is not in standing names the business without a page link, so no page links to a not-found member page.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let host: Awaited<ReturnType<typeof makeActiveMember>>; let viewer: Awaited<ReturnType<typeof makeActiveMember>>;
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); host = await makeActiveMember(t, admin, 'W04 Host Roofing'); viewer = await makeActiveMember(t, admin, 'W04 Viewer Printing'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('W-04 business page links only for listed businesses', () => {
  it('events and feed posts carry the host page slug while listed and drop it once the membership is not in standing', async () => {
    const ev = await t.app.inject({ method: 'POST', url: '/v1/events', headers: host.user.auth, payload: { organizerBusinessId: host.business.id, kind: 'networking', title: 'W04 Mixer',
      description: 'Meet members', startsAt: inDays(7), endsAt: inDays(7, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX' } });
    expect(ev.statusCode).toBe(201);
    const eid = ev.json().id ?? ev.json().event?.id;
    await t.app.inject({ method: 'POST', url: `/v1/events/${eid}/publish`, headers: host.user.auth });
    const post = (await t.app.inject({ method: 'POST', url: '/v1/social/posts', headers: host.user.auth, payload: { kind: 'announcement', body: 'W04 open house', visibility: 'members', businessId: host.business.id } })).json();

    const evSlug = async () => (await t.app.inject({ method: 'GET', url: `/v1/events/${eid}`, headers: viewer.user.auth })).json().event.organizerSlug;
    const postBiz = async () => (await t.app.inject({ method: 'GET', url: `/v1/social/posts/${post.id}`, headers: viewer.user.auth })).json().post.business;
    expect(await evSlug()).toBe(host.business.slug);
    expect((await postBiz()).slug).toBe(host.business.slug);

    await t.db.system(s => s.query(`update memberships set status = 'approved_unpaid' where business_id = $1`, [host.business.id]));
    expect(await evSlug()).toBeNull();
    const b = await postBiz();
    expect(b.name).toBe('W04 Host Roofing');
    expect(b.slug).toBeNull();
    expect((await t.app.inject({ method: 'GET', url: `/v1/businesses/by-slug/${host.business.slug}`, headers: { "x-thenet-association": "the-net" } })).statusCode).toBe(404);
  });
});
