// Release guards. BR-10: while COMMUNICATIONS_MODE is outbox_only nothing leaves the outbox and no outbound call is made.
// BR-11: while PAYMENTS_LIVE is off no payment provider is called and paid sales are refused.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeApp, makeAdmin, makeActiveMember, makeNetworkHost, register, TEST_ENV, type TestApp, type User } from './helpers.js';
import { loadConfig } from '../src/config.js';
import { tick as workflowTick, deliverWebhooks } from '../src/lib/workflows/engine.js';

let t: TestApp; let admin: User;
const SENT = `status in ('sending','sent','delivered')`;

function srcFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? srcFiles(p) : p.endsWith('.ts') ? [p] : []; });
}
async function queueWebhook(biz: string, by: string) {
  return t.db.system(async s => {
    const d = (await s.query(`insert into crm_webhook_destinations(business_id, name, url, signing_secret_enc, status, requested_by, decided_by, decided_at)
      values ($1, 'Guard check', 'https://hooks.example.org/guard', 'enc', 'approved', $2, $2, now()) returning id`, [biz, by])).rows[0].id;
    return (await s.query(`insert into crm_webhook_deliveries(business_id, destination_id, payload, signature, status) values ($1,$2,'{"x":1}','sig','queued') returning id`, [biz, d])).rows[0].id as string;
  });
}

beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); });
afterAll(async () => { await t.app.close(); await t.db.close(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('BR-10 outbox_only: nothing leaves the outbox', () => {
  it('runs in outbox_only unless another mode is set', () => {
    expect(t.cfg.COMMUNICATIONS_MODE).toBe('outbox_only');
  });

  it('keeps queued email in the outbox through the workflow worker and makes no outbound call', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const u = await register(t, 'Guard Person');
    await t.app.inject({ method: 'POST', url: '/v1/auth/password/forgot', payload: { email: u.email } });
    const m = await makeActiveMember(t, admin, 'Guard Outbox Co');
    const wh = await queueWebhook(m.business.id, admin.id);
    await workflowTick(t.db, t.cfg);
    expect(await deliverWebhooks(t.db, t.cfg)).toBe(0);
    const rows = (await t.db.system(s => s.query(`select status from outbound_messages where to_address = $1`, [u.email]))).rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r: any) => r.status === 'queued')).toBe(true);
    expect((await t.db.system(s => s.query(`select count(*)::int n from outbound_messages where ${SENT}`))).rows[0].n).toBe(0);
    expect((await t.db.system(s => s.query('select status, attempts from crm_webhook_deliveries where id = $1', [wh]))).rows[0]).toMatchObject({ status: 'queued', attempts: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('no worker delivers the outbox: the outbox.deliver queue has no handler', () => {
    const worker = readFileSync(join(__dirname, '../src/worker.ts'), 'utf8');
    expect(worker).not.toMatch(/work\w*\(\s*['"]outbox\.deliver['"]/);
  });

  it('the mode is what holds delivery: in production mode the same queued webhook is sent', async () => {
    const prod = await makeApp({ COMMUNICATIONS_MODE: 'production' });
    try {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok', { status: 200 }));
      const m = await makeActiveMember(t, admin, 'Guard Prod Co');
      const wh = await queueWebhook(m.business.id, admin.id);
      expect(await deliverWebhooks(prod.db, prod.cfg)).toBeGreaterThan(0);
      expect(fetchSpy).toHaveBeenCalled();
      expect((await t.db.system(s => s.query('select status from crm_webhook_deliveries where id = $1', [wh]))).rows[0].status).toBe('sent');
    } finally { await prod.app.close(); await prod.db.close(); }
  });
});

describe('BR-11 PAYMENTS_LIVE off: no payment call', () => {
  it('runs with payments off unless another value is set', () => {
    expect(t.cfg.PAYMENTS_LIVE).toBe('off');
  });

  it('refuses a paid ticket and calls no payment provider', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const host = await makeNetworkHost(t, admin, 'Guard Events Co');
    const start = new Date(Date.now() + 9 * 864e5);
    const e = await t.app.inject({ method: 'POST', url: '/v1/events', headers: host.user.auth, payload: { organizerBusinessId: host.business.id, kind: 'seminar', title: 'Guard paid seminar',
      startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 2 * 36e5).toISOString(), timeZone: 'America/Chicago', address: '1 Elm', refundPolicy: 'Full refund up to 48 hours before', tickets: [{ name: 'Seat', priceCents: 1000 }] } });
    expect(e.statusCode).toBe(201);
    expect((await t.app.inject({ method: 'POST', url: `/v1/events/${e.json().id}/publish`, headers: host.user.auth })).statusCode).toBeLessThan(300);
    const buyer = await makeActiveMember(t, admin, 'Guard Buyer Co');
    const r = await t.app.inject({ method: 'POST', url: `/v1/events/${e.json().id}/register`, headers: buyer.user.auth, payload: { policyAccepted: true } });
    expect(r.json().error).toBe('payments_not_enabled');
    expect(fetchSpy.mock.calls.filter(c => String(c[0]).includes('stripe.com'))).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // Changed for M-22 (card payments in Stripe test mode): the Stripe library is now loaded by the payments route only, and that route opens a
  // checkout only in test mode with a test key. With payments off the checkout is refused and no request leaves the server.
  it('only the payments route loads the Stripe library, and with payments off it opens no checkout and calls nobody', async () => {
    const hits = srcFiles(join(__dirname, '../src')).filter(f => /from\s+['"]stripe['"]|require\(\s*['"]stripe['"]\s*\)/.test(readFileSync(f, 'utf8')));
    expect(hits.map(f => f.replace(/\\/g, '/').split('/src/')[1])).toEqual(['routes/v1/payments.ts']);
    const src = readFileSync(hits[0]!, 'utf8');
    expect(src).toContain("app.cfg.PAYMENTS_LIVE === 'test' && !!app.cfg.STRIPE_SECRET_KEY?.startsWith('sk_test_')");
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const m = await makeActiveMember(t, admin, 'Guard Dues Co');
    const r = await t.app.inject({ method: 'POST', url: '/v1/payments/checkout', headers: m.user.auth, payload: { purpose: 'dues', businessId: m.business.id } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('payments_not_enabled');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a live key in test mode and live mode without a live key and webhook secret', () => {
    expect(() => loadConfig({ ...TEST_ENV, PAYMENTS_LIVE: 'test', STRIPE_SECRET_KEY: 'sk_live_x' })).toThrow(/test key/);
    expect(() => loadConfig({ ...TEST_ENV, NODE_ENV: 'production', PAYMENTS_LIVE: 'live', STRIPE_SECRET_KEY: 'sk_test_x' })).toThrow();
  });
});
