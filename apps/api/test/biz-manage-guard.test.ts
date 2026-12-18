// RR-155 (verifier finding W-06): app.biz_manage is false, not null, for a caller with no role in the business, so the definer guards in
// app.sponsor_month_report and app.save_card_exchange refuse a member of another business. The business's own owner still gets the report.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let a: M; let b: M; let outsider: M; let assoc: string;
const n = Math.random().toString(36).slice(2, 7);
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const as = (u: User, q: string, p: unknown[] = []) => t.db.tx({ userId: u.id, mfa: false, associationId: assoc }, x => x.query(q, p));
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, `Guard A ${n}`); b = await makeActiveMember(t, admin, `Guard B ${n}`); outsider = await makeActiveMember(t, admin, `Guard Outsider ${n}`);
  assoc = (await sys('select association_id x from businesses where id = $1', [a.business.id])).rows[0].x;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Business manager check is never null', () => {
  it('app.biz_manage is true for the owner and false, not null, for anyone else', async () => {
    expect((await as(a.user, 'select app.biz_manage($1) x', [a.business.id])).rows[0].x).toBe(true);
    expect((await as(outsider.user, 'select app.biz_manage($1) x', [a.business.id])).rows[0].x).toBe(false);
  });

  it('a member of another business cannot read the sponsor monthly report; the owner can', async () => {
    await expect(as(outsider.user, `select app.sponsor_month_report($1, date_trunc('month', now())::date, (date_trunc('month', now()) + interval '1 month - 1 day')::date) r`, [a.business.id]))
      .rejects.toThrow(/not allowed/);
    const own = (await as(a.user, `select app.sponsor_month_report($1, date_trunc('month', now())::date, (date_trunc('month', now()) + interval '1 month - 1 day')::date) r`, [a.business.id])).rows[0].r;
    expect(own).toBeTruthy();
  });

  it('a member of neither business cannot save an approved card exchange', async () => {
    const x = (await sys(`insert into card_exchanges(association_id, card_business_id, requester_business_id, requester_user_id, status) values ($4,$1,$2,$3,'approved') returning id`,
      [a.business.id, b.business.id, b.user.id, assoc])).rows[0].id;
    await expect(as(outsider.user, 'select app.save_card_exchange($1)', [x])).rejects.toThrow(/not allowed/);
    expect((await sys('select saved_at from card_exchanges where id = $1', [x])).rows[0].saved_at).toBeNull();
  });
});
