// RR-173 (LP-0024): member page cards. A podcast clip card (show name, episode, length, link) and an event photos card (photo link,
// event name, date). Owners and managers add and remove them; anyone reads them while the business page is listed.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Podcast Card Co'); other = await makeActiveMember(t, admin, 'Card Other Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
const pod = { kind: 'podcast', title: 'Growing a roofing business', showName: 'Dallas Builders Radio', url: 'https://example.org/ep12', minutes: 4, seconds: 30 };
const photo = { kind: 'event_photos', title: 'Spring mixer at the Arts District', url: 'https://example.org/mixer.jpg', eventDate: '2026-04-18' };

describe('member page cards', () => {
  it('the business adds podcast and event photo cards, anyone reads them, and only the business removes them', async () => {
    const post = (h: any, p: any) => t.app.inject({ method: 'POST', url: `/v1/businesses/${m.business.id}/page-cards`, headers: h, payload: p });
    expect((await post(other.user.auth, pod)).statusCode).toBe(403);
    expect((await post(m.user.auth, { ...pod, url: 'http://example.org' })).statusCode).toBe(400);
    expect((await post(m.user.auth, { ...pod, minutes: 0, seconds: 0 })).json().error).toBe('length_required');
    expect((await post(m.user.auth, { ...photo, eventDate: '2099-01-01' })).json().error).toBe('event_date_future');
    const { showName, ...noShow } = pod; expect((await post(m.user.auth, noShow)).statusCode).toBe(400);
    const a = await post(m.user.auth, pod); expect(a.statusCode, a.body).toBe(201);
    expect(a.json().card).toMatchObject({ kind: 'podcast', showName: 'Dallas Builders Radio', lengthSeconds: 270, eventDate: null });
    const p = await post(m.user.auth, photo); expect(p.statusCode, p.body).toBe(201);
    expect(p.json().card).toMatchObject({ kind: 'event_photos', eventDate: '2026-04-18', showName: null, lengthSeconds: null });

    const guest = await t.app.inject({ method: 'GET', url: `/v1/businesses/${m.business.id}/page-cards` });
    expect(guest.statusCode, guest.body).toBe(200);
    expect(guest.json().podcasts.map((c: any) => c.title)).toEqual(['Growing a roofing business']);
    expect(guest.json().eventPhotos.map((c: any) => c.title)).toEqual(['Spring mixer at the Arts District']);

    for (let i = 0; i < 5; i++) expect((await post(m.user.auth, { ...pod, title: `Episode ${i}` })).statusCode).toBe(201);
    expect((await post(m.user.auth, { ...pod, title: 'Seventh' })).json().error).toBe('too_many_cards');

    const del = (h: any) => t.app.inject({ method: 'DELETE', url: `/v1/businesses/${m.business.id}/page-cards/${a.json().card.id}`, headers: h, payload: {} });
    expect((await del(other.user.auth)).statusCode).toBe(403);
    expect((await del(m.user.auth)).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/v1/businesses/${m.business.id}/page-cards` })).json().podcasts.length).toBe(5);

    // Row rule: another member cannot write a card for this business directly.
    const assoc = (await t.db.system(q => q.query("select id from associations where slug = 'the-net'"))).rows[0].id;
    await expect(t.db.tx({ associationId: assoc, userId: other.user.id, mfa: false }, q => q.query(`insert into page_cards(business_id, kind, title, url, event_date, created_by) values ($1,'event_photos','Forged card','https://example.org/x.jpg','2026-01-01',$2)`, [m.business.id, other.user.id]))).rejects.toThrow(/row-level security/);
  });
});
