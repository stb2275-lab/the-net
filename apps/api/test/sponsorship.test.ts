// M-21 (Steven, 16 December 2026: "i need the sponsership clear how to join join within the app. And in the sponsorship, they will have access automatically
// to the documents for the 501c3 information that they will be provided once they have solidified a contract agreement. Then once it's approved, then that
// information will be sent to them. Put that in the portal.")
// Steps: apply, the office uploads the agreement, the sponsor signs it in the portal, the office approves, the 501(c)(3) documents are released with a notice.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = { user: User; business: { id: string } };
let t: TestApp; let office: User; let sponsor: M; let other: M; let tierId = ''; let appId = ''; let npId = ''; let agreementId = ''; let sha = '';
const q = async (sql: string, args: unknown[] = []) => (await t.db.system(s => s.query(sql, args))).rows;
const call = (u: User | null, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u ? u.auth : {}, payload: payload as any });
const sp = (u: User | null, method: string, url: string, payload?: unknown) => call(u, method, '/v1/sponsorship' + url, payload);
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF`).toString('base64');
const notices = async (u: User, ev: string) => (await q(`select title from notifications where user_id = $1 and event_key = $2`, [u.id, ev])).map(r => r.title as string);

beforeAll(async () => {
  t = await makeApp();
  office = await makeAdmin(t, 'sponsor_manager');
  sponsor = await makeActiveMember(t, await makeAdmin(t), 'Delta Builders');
  other = await makeActiveMember(t, await makeAdmin(t), 'Epsilon Legal');
  tierId = (await call(office, 'POST', '/v1/spotlight/sponsors/tiers', { key: 'gold_sp', name: 'Gold sponsor', rank: 2, benefits: ['Logo on event pages'] })).json().id;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('sponsorship join steps', () => {
  it('step 1: a business applies and only one open application is allowed', async () => {
    const r = await call(sponsor.user, 'POST', '/v1/spotlight/sponsors/applications', { businessId: sponsor.business.id, tierId, message: 'We want to sponsor THE NET events' });
    expect(r.statusCode).toBe(201);
    appId = r.json().id;
    expect((await call(sponsor.user, 'POST', '/v1/spotlight/sponsors/applications', { businessId: sponsor.business.id, tierId })).json().error).toBe('application_pending');
  });

  it('the office keeps a 501(c)(3) library that nobody else can manage, and refuses files that are not PDFs', async () => {
    expect((await sp(sponsor.user, 'GET', '/nonprofit-documents')).statusCode).toBe(403);
    expect((await sp(sponsor.user, 'POST', '/nonprofit-documents', { title: 'Determination letter', fileName: 'letter.pdf', contentBase64: pdf('x') })).statusCode).toBe(403);
    const notPdf = await sp(office, 'POST', '/nonprofit-documents', { title: 'Determination letter', fileName: 'letter.pdf', contentBase64: Buffer.from('hello world, not a pdf').toString('base64') });
    expect(notPdf.json().error).toBe('not_pdf');
    const r = await sp(office, 'POST', '/nonprofit-documents', { title: 'IRS determination letter', fileName: 'determination.pdf', contentBase64: pdf('determination letter') });
    expect(r.statusCode).toBe(201);
    npId = r.json().documentId;
    const raw = (await q('select content_enc from sponsor_documents where id = $1', [npId]))[0].content_enc as string;
    expect(raw.includes('determination letter')).toBe(false);
  });

  it('nothing can be approved or signed before the agreement exists, and the 501(c)(3) papers stay hidden', async () => {
    expect((await sp(office, 'POST', `/applications/${appId}/decision`, { decision: 'approved', note: 'Too early' })).json().error).toBe('agreement_not_signed');
    expect((await sp(sponsor.user, 'POST', `/applications/${appId}/sign`, { fullName: 'Dana Delta', title: 'Owner', agreementSha256: 'a'.repeat(64), agree: true })).json().error).toBe('not_ready_to_sign');
    const view = (await sp(sponsor.user, 'GET', `/applications/${appId}`)).json().application;
    expect(view).toMatchObject({ status: 'pending', agreement: null, nonprofitDocuments: [] });
    expect((await sp(sponsor.user, 'GET', `/documents/${npId}/download`)).statusCode).toBe(404);
  });

  it('step 2: only the office uploads the agreement, and the sponsor is told it is ready', async () => {
    expect((await sp(sponsor.user, 'POST', `/applications/${appId}/agreement`, { title: 'Agreement', fileName: 'a.pdf', contentBase64: pdf('a') })).statusCode).toBe(403);
    const r = await sp(office, 'POST', `/applications/${appId}/agreement`, { title: 'Gold sponsorship agreement 2027', fileName: 'gold-agreement.pdf', contentBase64: pdf('agreement v1') });
    expect(r.statusCode).toBe(201);
    agreementId = r.json().documentId; sha = r.json().sha256;
    expect(await notices(sponsor.user, 'sponsor.agreement')).toContain('Your sponsorship agreement is ready to sign');
    const view = (await sp(sponsor.user, 'GET', `/applications/${appId}`)).json().application;
    expect(view.status).toBe('agreement_sent');
    expect(view.agreement).toMatchObject({ id: agreementId, sha256: sha });
    expect(view.nonprofitDocuments).toEqual([]);
    const dl = await sp(sponsor.user, 'GET', `/documents/${agreementId}/download`);
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toBe('application/pdf');
    expect(dl.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('another business can see neither the application nor its documents', async () => {
    expect((await sp(other.user, 'GET', `/applications/${appId}`)).statusCode).toBe(404);
    expect((await sp(other.user, 'GET', `/documents/${agreementId}/download`)).statusCode).toBe(404);
    expect((await sp(other.user, 'GET', `/documents/${npId}/download`)).statusCode).toBe(404);
    expect((await sp(other.user, 'POST', `/applications/${appId}/sign`, { fullName: 'Not Me', title: 'Owner', agreementSha256: sha, agree: true })).statusCode).toBe(404);
  });

  it('step 3: the sponsor signs the exact agreement it opened; a replaced agreement must be opened again', async () => {
    const v2 = await sp(office, 'POST', `/applications/${appId}/agreement`, { title: 'Gold sponsorship agreement 2027 revised', fileName: 'gold-agreement-v2.pdf', contentBase64: pdf('agreement v2') });
    expect((await sp(sponsor.user, 'GET', `/documents/${agreementId}/download`)).statusCode).toBe(404);
    expect((await sp(sponsor.user, 'POST', `/applications/${appId}/sign`, { fullName: 'Dana Delta', title: 'Owner', agreementSha256: sha, agree: true })).json().error).toBe('agreement_changed');
    agreementId = v2.json().documentId; sha = v2.json().sha256;
    const s = await sp(sponsor.user, 'POST', `/applications/${appId}/sign`, { fullName: 'Dana Delta', title: 'Owner', agreementSha256: sha, agree: true });
    expect(s.statusCode).toBe(200);
    expect(await notices(office, 'sponsor.signed')).toContain('Delta Builders signed its sponsorship agreement');
    const view = (await sp(sponsor.user, 'GET', `/applications/${appId}`)).json().application;
    expect(view).toMatchObject({ status: 'signed', signedName: 'Dana Delta', signedTitle: 'Owner', signedAgreementSha256: sha, nonprofitDocuments: [] });
    expect((await sp(office, 'POST', `/applications/${appId}/agreement`, { title: 'Too late', fileName: 'x.pdf', contentBase64: pdf('x') })).json().error).toBe('agreement_locked');
  });

  it('steps 4 and 5: approval releases the 501(c)(3) documents in the portal and sends a notice', async () => {
    expect((await sp(sponsor.user, 'POST', `/applications/${appId}/decision`, { decision: 'approved', note: 'Self approval' })).statusCode).toBe(403);
    const d = await sp(office, 'POST', `/applications/${appId}/decision`, { decision: 'approved', note: 'Welcome to THE NET sponsors' });
    expect(d.json()).toMatchObject({ ok: true, documentsReleased: 1 });
    expect(await notices(sponsor.user, 'sponsor.documents')).toContain('Your 501(c)(3) documents are in the portal');
    const view = (await sp(sponsor.user, 'GET', `/applications/${appId}`)).json().application;
    expect(view.status).toBe('approved');
    expect(view.documentsReleasedAt).toBeTruthy();
    expect(view.nonprofitDocuments.map((x: any) => x.id)).toEqual([npId]);
    expect((await sp(sponsor.user, 'GET', `/documents/${npId}/download`)).statusCode).toBe(200);
    expect((await sp(other.user, 'GET', `/documents/${npId}/download`)).statusCode).toBe(404);
    expect((await call(null, 'GET', '/v1/spotlight/sponsors/current')).json().sponsors.some((x: any) => x.name === 'Delta Builders')).toBe(true);
  });

  it('a document added later reaches approved sponsors, and ending the sponsorship closes access', async () => {
    const r = await sp(office, 'POST', '/nonprofit-documents', { title: 'Form 990 summary', fileName: 'form990.pdf', contentBase64: pdf('990') });
    expect(await notices(sponsor.user, 'sponsor.documents')).toContain('New 501(c)(3) document: Form 990 summary');
    expect((await sp(sponsor.user, 'GET', `/documents/${r.json().documentId}/download`)).statusCode).toBe(200);
    expect((await sp(office, 'POST', `/applications/${appId}/decision`, { decision: 'ended', note: 'Term complete' })).statusCode).toBe(200);
    expect((await sp(sponsor.user, 'GET', `/documents/${npId}/download`)).statusCode).toBe(404);
    expect((await sp(office, 'GET', `/documents/${npId}/download`)).statusCode).toBe(200);
    const log = await q(`select action from audit_log where target_id = $1 order by id`, [appId]);
    expect(log.map(x => x.action)).toEqual(expect.arrayContaining(['sponsor.agreement_sent', 'sponsor.agreement_signed', 'sponsor.approved', 'sponsor.ended']));
  });
});
