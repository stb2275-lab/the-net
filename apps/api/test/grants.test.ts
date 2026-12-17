import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M; let b: M;
const inj = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/grants' + url, headers: u ? u.auth : {}, payload: payload as any });

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Alpha Grants');
  b = await makeActiveMember(t, admin, 'Beta Outsider');
  for (const u of [a.user, b.user]) await inj(u, 'POST', '/advisory/ack', { version: '1.0' });
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('grant agent', () => {
  let pid = '';
  it('carries the 23 stages and the official source list, with the writing agent off', async () => {
    const r = (await inj(null, 'GET', '/reference')).json();
    expect(r.stages).toHaveLength(23);
    expect(r.stages[2].title).toBe('Check eligibility before drafting');
    expect(r.officialSources.every((s: any) => s.url.startsWith('https://'))).toBe(true);
    expect(r.agent.available).toBe(false);
  });
  it('projects are private to the business', async () => {
    pid = (await inj(a.user, 'POST', '/projects', { businessId: a.business.id, name: 'Workforce training grant', funder: 'Texas Workforce Commission', ceilingCents: 5_000_000, closeAt: '2099-06-01T17:00:00Z' })).json().id;
    expect((await inj(b.user, 'GET', `/projects/${pid}`)).statusCode).toBe(404);
    expect((await inj(b.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Not mine', url: 'https://example.com' })).statusCode).toBe(404);
    expect((await inj(b.user, 'GET', '/projects')).json().projects).toHaveLength(0);
  });
  it('holds release until notice, eligibility, every stage approval and budget evidence are in place', async () => {
    const first = (await inj(a.user, 'GET', `/projects/${pid}`)).json();
    expect(first.releaseIssues).toContain('The controlling funding notice has not been added.');
    expect((await inj(a.user, 'GET', `/projects/${pid}/package`)).statusCode).toBe(409);
    await inj(a.user, 'POST', `/projects/${pid}/sources`, { kind: 'notice', title: 'Skills Development Fund notice', url: 'https://twc.texas.gov/skills', version: '2099-1' });
    expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/3`, { content: 'Applicant is a Texas employer.' })).json().error).toBe('eligibility_required');
    const held = await inj(a.user, 'PUT', `/projects/${pid}/stages/8`, { content: 'Statement of need' });
    expect(held.statusCode).toBe(409);
    expect(held.json().error).toBe('drafting_held');
    await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'geography', rule: 'Training must take place in Texas', citation: 'Notice section 2.2', evidence: 'Training site lease', result: 'pass' });
    for (let n = 1; n <= 21; n++) {
      const body: any = { content: `Stage ${n} text written from the notice.` };
      if (n === 3) body.eligibility = 'pass';
      if (n === 4) body.openItems = [{ item: 'Signed partner letter', mandatory: true }];
      expect((await inj(a.user, 'PUT', `/projects/${pid}/stages/${n}`, body)).statusCode).toBe(200);
      expect((await inj(a.user, 'POST', `/projects/${pid}/stages/${n}/approve`)).statusCode).toBe(200);
    }
    await inj(a.user, 'POST', `/projects/${pid}/budget`, { category: 'contractual', description: 'Trainer fees', qty: 40, rateCents: 15000, fundingSource: 'requested' });
    let p = (await inj(a.user, 'GET', `/projects/${pid}`)).json();
    expect(p.releaseIssues).toEqual(expect.arrayContaining(['Stage 4 mandatory item open: Signed partner letter']));
    expect(p.releaseIssues.some((i: string) => i.startsWith('Stage 13 is out of date'))).toBe(true);
    expect(p.releaseIssues.some((i: string) => i.includes('no cost evidence'))).toBe(true);
    expect(p.budget.requested).toBe(0);
  });
  it('releases Word and PDF packages once everything clears', async () => {
    const lines = (await inj(a.user, 'GET', `/projects/${pid}`)).json().budget.lines;
    await inj(a.user, 'DELETE', `/projects/${pid}/budget/${lines[0].id}`);
    await inj(a.user, 'POST', `/projects/${pid}/budget`, { category: 'contractual', description: 'Trainer fees', qty: 40, rateCents: 15000, fundingSource: 'requested', evidence: 'Quote from trainer dated March 2099' });
    for (const n of [13, 14, 15]) {
      await inj(a.user, 'PUT', `/projects/${pid}/stages/${n}`, { content: `Stage ${n} revised for the budget.` });
      await inj(a.user, 'POST', `/projects/${pid}/stages/${n}/approve`);
    }
    await inj(a.user, 'POST', `/projects/${pid}/stages/4/clear`, { item: 'Signed partner letter', note: 'Letter received and filed.' });
    expect((await inj(a.user, 'POST', `/projects/${pid}/rules`, { category: 'applicant_type', rule: 'Applicant must be a Texas employer', citation: 'Notice section 2.1', evidence: 'Texas registration', result: 'pass' })).statusCode).toBe(201);
    await inj(a.user, 'PATCH', `/projects/${pid}`, { aiPolicy: 'allowed', aiPolicyCite: 'Notice section 9' });
    expect((await inj(a.user, 'POST', `/projects/${pid}/notice-check`, { note: 'No amendments posted on the listing.' })).statusCode).toBe(200);
    const p = (await inj(a.user, 'GET', `/projects/${pid}`)).json();
    expect(p.releaseIssues).toEqual([]);
    expect(p.budget.requested).toBe(600000);
    const docx = await inj(a.user, 'GET', `/projects/${pid}/package?format=docx`);
    expect(docx.statusCode).toBe(200);
    expect(docx.rawPayload.subarray(0, 2).toString()).toBe('PK');
    const pdf = await inj(a.user, 'GET', `/projects/${pid}/package?format=pdf`);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const json = (await inj(a.user, 'GET', `/projects/${pid}/package`)).json();
    expect(json.blocks.some((x: any) => x.t === 'h' && x.text === 'Statement of need')).toBe(true);
  });
  it('flags a requested amount over the ceiling', async () => {
    await inj(a.user, 'PATCH', `/projects/${pid}`, { ceilingCents: 100000 });
    const p = (await inj(a.user, 'GET', `/projects/${pid}`)).json();
    expect(p.releaseIssues.some((i: string) => i.includes('exceed the funding ceiling'))).toBe(true);
  });
});
