// RR-95 (S25-0501): My Numbers shows the original source of each lead and the conversions attributable to it. Leads added inside the
// period are grouped by the source recorded when each contact was added; converted means a won opportunity for that contact.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let c: Awaited<ReturnType<typeof makeActiveMember>>; let o: Awaited<ReturnType<typeof makeActiveMember>>;
const get = (u: User, url: string) => t.app.inject({ method: 'GET', url: '/v1/revenue-reports' + url, headers: u.auth });
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  c = await makeActiveMember(t, admin, 'Lead Source Hand Count Tile'); o = await makeActiveMember(t, admin, 'Lead Source Outsider');
  const biz = c.business.id; const uid = c.user.id;
  await t.db.system(async s => {
    const ids = (await s.query(`insert into crm_contacts (business_id, first_name, last_name, source, source_detail, created_by, created_at) values
      ($1,'Ana','Event','event','Spring mixer',$2,'2026-01-15 18:00Z'), ($1,'Ben','Event','event',null,$2,'2026-02-01 18:00Z'), ($1,'Cy','Event','event',null,$2,'2026-03-30 18:00Z'),
      ($1,'Di','Qr','qr','Booth sign',$2,'2026-02-10 18:00Z'), ($1,'Ed','Hand','manual',null,$2,'2026-03-01 18:00Z'),
      ($1,'Old','Event','event',null,$2,'2025-12-31 18:00Z'), ($1,'Late','Qr','qr',null,$2,'2026-04-01 18:00Z')
      returning first_name, id`, [biz, uid])).rows;
    const id = (n: string) => ids.find((r: any) => r.first_name === n).id;
    const { ensurePipeline } = await import('../src/routes/v1/crm.js');
    const pipe = await ensurePipeline(s as any, biz, 'sales');
    // Ana: two won (1,000 and 500). Ben: open. Cy: lost. Di: won 2,500 (won after the period ends: still counts). Ed: none. Old: won, but added before the period.
    await s.query(`insert into crm_opportunities (business_id, pipeline_id, contact_id, stage_key, name, status, value_cents, created_by, created_at, won_at, lost_at, loss_reason) values
      ($1,$2,$4,'won','Ana tile','won',100000,$3,'2026-01-20 18:00Z','2026-01-25 18:00Z',null,null), ($1,$2,$4,'won','Ana grout','won',50000,$3,'2026-02-20 18:00Z','2026-02-25 18:00Z',null,null),
      ($1,$2,$5,'qualified','Ben floor','open',90000,$3,'2026-02-02 18:00Z',null,null,null), ($1,$2,$6,'lost','Cy wall','lost',30000,$3,'2026-03-30 19:00Z',null,'2026-03-31 18:00Z','price'),
      ($1,$2,$7,'won','Di patio','won',250000,$3,'2026-02-11 18:00Z','2026-05-01 18:00Z',null,null), ($1,$2,$8,'won','Old job','won',70000,$3,'2026-01-02 18:00Z','2026-01-03 18:00Z',null,null)`,
      [biz, pipe.id, uid, id('Ana'), id('Ben'), id('Cy'), id('Di'), id('Old')]);
  });
});
afterAll(async () => { await t.app.close(); await t.db.close(); });
const Q = (biz: string) => `?businessId=${biz}&period=custom&from=2026-01-01&to=2026-03-31`;

describe('Leads by source', () => {
  it('matches hand counts for January to March 2026', async () => {
    const r = await get(c.user, '/lead-sources' + Q(c.business.id));
    expect(r.statusCode).toBe(200);
    expect(r.json().sources).toEqual([
      { source: 'event', label: 'Event', leads: 3, withOpportunity: 3, converted: 1, wonValueCents: 150000, conversionPercent: 33.3 },
      { source: 'manual', label: 'Added by hand', leads: 1, withOpportunity: 0, converted: 0, wonValueCents: 0, conversionPercent: 0 },
      { source: 'qr', label: 'QR code', leads: 1, withOpportunity: 1, converted: 1, wonValueCents: 250000, conversionPercent: 100 },
    ]);
    expect(r.json().period).toMatchObject({ from: '2026-01-01', to: '2026-03-31' });
    expect((await get(c.user, `/lead-sources?businessId=${c.business.id}&period=custom&from=2027-01-01&to=2027-01-31`)).json().sources).toEqual([]);
  });
  it('each lead shows its source, detail and result, and both download as CSV', async () => {
    const rec = (await get(c.user, '/metrics/records' + Q(c.business.id) + '&metric=crm_leads')).json();
    expect(rec.columns).toEqual(['Added', 'Contact', 'Source', 'Source detail', 'Result', 'Won value']);
    expect(rec.rows).toEqual([
      ['2026-03-30', 'Cy Event', 'Event', '', 'Lost', ''], ['2026-03-01', 'Ed Hand', 'Added by hand', '', 'No opportunity yet', ''],
      ['2026-02-10', 'Di Qr', 'QR code', 'Booth sign', 'Won', 250000], ['2026-02-01', 'Ben Event', 'Event', '', 'Open opportunity', ''],
      ['2026-01-15', 'Ana Event', 'Event', 'Spring mixer', 'Won', 150000]]);
    const csv = await get(c.user, '/metrics.csv' + Q(c.business.id) + '&report=lead_sources');
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-disposition']).toBe('attachment; filename="lead-sources-2026-01-01-2026-03-31.csv"');
    expect(csv.body).toBe('Period,From,To,Source,Leads,With an opportunity,Converted,Conversion,Won value\r\n'
      + '2026-01-01 to 2026-03-31,2026-01-01,2026-03-31,Event,3,3,1,33.3%,1500.00\r\n'
      + '2026-01-01 to 2026-03-31,2026-01-01,2026-03-31,Added by hand,1,0,0,0%,0.00\r\n'
      + '2026-01-01 to 2026-03-31,2026-01-01,2026-03-31,QR code,1,1,1,100%,2500.00\r\n');
  });
  it('only the business team can see it', async () => {
    expect((await get(o.user, '/lead-sources' + Q(c.business.id))).statusCode).toBe(403);
    expect((await get(o.user, '/metrics.csv' + Q(c.business.id) + '&report=lead_sources')).statusCode).toBe(403);
    expect((await get(c.user, '/metrics.csv' + Q(c.business.id) + '&report=other')).statusCode).toBe(400);
  });
});
