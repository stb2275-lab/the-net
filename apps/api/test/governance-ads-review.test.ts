// RR-92: the advertising list says whether the caller may review placements (ads.manage), so the website shows the review buttons only then.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Ad review buttons', () => {
  it('canReview is true for ads.manage and false for a member', async () => {
    const m = await makeActiveMember(t, admin, 'Ad Review Member');
    expect((await t.app.inject({ method: 'GET', url: '/v1/governance/ads', headers: admin.auth })).json().canReview).toBe(true);
    expect((await t.app.inject({ method: 'GET', url: '/v1/governance/ads', headers: m.user.auth })).json().canReview).toBe(false);
  });
});
