// RR-59 (S25-0325..0334, 25 prompts, Prompt 09): each sponsor receives a dedicated profile with logo, description, story, promotional video, products and
// services, website, contact information, special offers, sponsored events and call to action buttons. Shown only while the sponsorship is current.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let s: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>;
const pdf = (x: string) => Buffer.from('%PDF-1.4\n% ' + x + '\n%%EOF').toString('base64');
const inDays = (d: number, h = 18) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(h, 0, 0, 0); return x.toISOString(); };
let slug: string;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t); s = await makeActiveMember(t, admin, 'Profile Sponsor Co'); other = await makeActiveMember(t, admin, 'Profile Other Co');
  slug = (await t.db.system(q => q.query('select slug from businesses where id = $1', [s.business.id]))).rows[0].slug;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

async function makeSponsor() {
  const tr = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/tiers', headers: admin.auth, payload: { key: 'profile_test', name: 'Gold', priceCents: 10000, interval: 'year', benefits: ['Recognition'] } });
  expect(tr.statusCode, tr.body).toBe(201);
  const ap = await t.app.inject({ method: 'POST', url: '/v1/spotlight/sponsors/applications', headers: s.user.auth, payload: { businessId: s.business.id, tierId: tr.json().id } });
  expect(ap.statusCode, ap.body).toBe(201); const id = ap.json().id;
  const up = await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/agreement`, headers: admin.auth, payload: { title: 'Sponsorship agreement', fileName: 'a.pdf', contentBase64: pdf(id) } });
  expect(up.statusCode, up.body).toBe(201);
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/sign`, headers: s.user.auth, payload: { fullName: 'Owner Name', title: 'Owner', agreementSha256: up.json().sha256, agree: true } })).statusCode).toBe(200);
  expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${id}/decision`, headers: admin.auth, payload: { decision: 'approved', note: 'Approved' } })).statusCode).toBe(200);
  return id;
}

describe('sponsor profile', () => {
  it('is not found until the business is a current sponsor', async () => {
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/profile/${slug}` })).statusCode).toBe(404);
  });

  it('shows the sponsor\'s description, products, contact at the chosen level, offers to members only, sponsored events and buttons', async () => {
    const appId = await makeSponsor();
    // Business details, a public listing, a business card with public phone and members-only email, a member offer.
    await t.db.system(async q => {
      await q.query(`update businesses set summary = 'Commercial roofing across Dallas', website = 'https://example.org/roof' where id = $1`, [s.business.id]);
      await q.query(`insert into listings(business_id, kind, name, description, pricing_mode, price_cents, primary_action, status, visibility) values ($1,'service','Roof inspection','A full inspection.','fixed',25000,'request_information','published','public')`, [s.business.id]);
      await q.query(`insert into listings(business_id, kind, name, pricing_mode, primary_action, status, visibility) values ($1,'service','Members repair plan','request','request_information','published','members')`, [s.business.id]);
      await q.query(`insert into business_cards(association_id, business_id, token, person_name, person_title, phone, email, phone_level, email_level)
        select association_id, id, 'cardtokenprofiletest0001', 'Pat Roofer', 'Owner', '214-555-0100', 'pat@example.org', 'public', 'members' from businesses where id = $1`, [s.business.id]);
      await q.query(`insert into member_offers(association_id, business_id, title, details, created_by) select association_id, id, 'Ten percent off inspections', 'For members of THE NET this quarter.', $2 from businesses where id = $1`, [s.business.id, s.user.id]);
    });
    // The host names the sponsor on a public event; a business not in good standing cannot be named.
    const ev = await t.app.inject({ method: 'POST', url: '/v1/events', headers: other.user.auth, payload: { organizerBusinessId: other.business.id, kind: 'networking', title: 'Sponsored Mixer',
      description: 'Meet members', startsAt: inDays(8), endsAt: inDays(8, 20), timeZone: 'America/Chicago', address: '1 Main St, Dallas, TX', visibility: 'public', sponsorBusinessIds: [s.business.id, s.business.id] } });
    expect(ev.statusCode, ev.body).toBe(201); const evId = ev.json().id;
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${evId}/publish`, headers: other.user.auth })).statusCode).toBeLessThan(300);
    await t.app.inject({ method: 'POST', url: `/v1/events/${evId}/review`, headers: admin.auth, payload: { decision: 'approve', reason: 'Approved' } });
    const bad = await t.app.inject({ method: 'PATCH', url: `/v1/events/${evId}`, headers: other.user.auth, payload: { sponsorBusinessIds: ['00000000-0000-4000-8000-000000000000'] } });
    expect(bad.statusCode).toBe(400); expect(bad.json().error).toBe('sponsor_not_listed');
    expect((await t.app.inject({ method: 'GET', url: `/v1/events/${evId}`, headers: other.user.auth })).json().event.sponsorBusinessIds).toEqual([s.business.id]);

    const cur = (await t.app.inject({ method: 'GET', url: '/v1/spotlight/sponsors/current' })).json().sponsors.find((x: any) => x.slug === slug);
    expect(cur).toMatchObject({ businessId: s.business.id, name: 'Profile Sponsor Co', tier: 'Gold' });

    const guest = await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/profile/${slug}` });
    expect(guest.statusCode, guest.body).toBe(200); const g = guest.json();
    expect(g.sponsor).toMatchObject({ name: 'Profile Sponsor Co', tier: 'Gold' });
    expect(g.business).toMatchObject({ summary: 'Commercial roofing across Dallas', website: 'https://example.org/roof' });
    expect(g.listings.map((l: any) => l.name)).toEqual(['Roof inspection']);
    expect(g.contact).toMatchObject({ personName: 'Pat Roofer', phone: '214-555-0100', email: null });
    expect(g.offers).toBeNull(); expect(g.offerCount).toBe(1);
    expect(g.events.map((e: any) => e.title)).toEqual(['Sponsored Mixer']);
    expect(guest.body).not.toContain('Ten percent off');

    const mem = (await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/profile/${slug}`, headers: other.user.auth })).json();
    expect(mem.contact.email).toBe('pat@example.org');
    expect(mem.offers.map((o: any) => o.title)).toEqual(['Ten percent off inspections']);
    expect(mem.listings.map((l: any) => l.name).sort()).toEqual(['Members repair plan', 'Roof inspection']);

    // When the sponsorship ends the profile is gone, and so are the definers' answers.
    expect((await t.app.inject({ method: 'POST', url: `/v1/sponsorship/applications/${appId}/decision`, headers: admin.auth, payload: { decision: 'ended', note: 'Term over' } })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/v1/spotlight/sponsors/profile/${slug}` })).statusCode).toBe(404);
    const assoc = (await t.db.system(q => q.query("select id from associations where slug = 'the-net'"))).rows[0].id;
    const after = await t.db.tx({ associationId: assoc, userId: other.user.id, mfa: false }, q => q.query('select app.sponsor_contact($1) c, app.sponsor_offer_count($1) n', [s.business.id]));
    expect(after.rows[0]).toEqual({ c: null, n: 0 });
  });
});
