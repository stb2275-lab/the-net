// RR-79 (S25-0425): a business keeps documents with a CRM contact or deal: upload with the vault file checks, list, download
// byte for byte with its SHA-256, a file entry on the contact timeline, delete. Other businesses cannot see or fetch them.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash } from 'node:crypto';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

let t: TestApp; let admin: User; let m: Awaited<ReturnType<typeof makeActiveMember>>; let other: Awaited<ReturnType<typeof makeActiveMember>>;
beforeAll(async () => { t = await makeApp(); admin = await makeAdmin(t); m = await makeActiveMember(t, admin, 'Documents Co'); other = await makeActiveMember(t, admin, 'Other Documents Co'); });
afterAll(async () => { await t.app.close(); await t.db.close(); });

const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF\n', 'latin1');

describe('CRM documents', () => {
  it('uploads to a contact and a deal, lists, downloads, logs and deletes', async () => {
    const base = `/v1/crm/${m.business.id}`; const h = m.user.auth;
    const contact = (await t.app.inject({ method: 'POST', url: `${base}/contacts`, headers: h, payload: { firstName: 'Dana', lastName: 'Docs' } })).json().contact;
    const deal = (await t.app.inject({ method: 'POST', url: `${base}/opportunities`, headers: h, payload: { name: 'Docs deal', contactId: contact.id } })).json().opportunity;
    const up = (payload: object, u: User = m.user) => t.app.inject({ method: 'POST', url: `${base}/documents`, headers: u.auth, payload });

    expect((await up({ filename: 'quote.pdf', base64: pdf.toString('base64') })).json().error).toBe('document_target');
    expect((await up({ contactId: contact.id, filename: 'run.exe', base64: pdf.toString('base64') })).json().error).toBe('file_type');
    expect((await up({ contactId: contact.id, filename: 'fake.pdf', base64: Buffer.from('not a pdf').toString('base64') })).statusCode).toBe(400);

    const r = await up({ contactId: contact.id, title: 'Signed quote', filename: 'quote.pdf', base64: pdf.toString('base64') });
    expect(r.statusCode).toBe(201);
    const doc = r.json().document;
    expect(doc).toMatchObject({ title: 'Signed quote', filename: 'quote.pdf', contentType: 'application/pdf', sizeBytes: pdf.length, sha256: createHash('sha256').update(pdf).digest('hex'), contactId: contact.id });
    const d2 = (await up({ opportunityId: deal.id, filename: 'notes.txt', base64: Buffer.from('Scope notes').toString('base64') })).json().document;
    expect(d2.title).toBe('notes.txt');

    expect((await t.app.inject({ method: 'GET', url: `${base}/documents?contactId=${contact.id}`, headers: h })).json().documents.map((d: any) => d.title)).toEqual(['Signed quote']);
    expect((await t.app.inject({ method: 'GET', url: `${base}/documents?opportunityId=${deal.id}`, headers: h })).json().documents.map((d: any) => d.title)).toEqual(['notes.txt']);

    const file = await t.app.inject({ method: 'GET', url: `${base}/documents/${doc.id}/file`, headers: h });
    expect(file.statusCode).toBe(200); expect(file.headers['content-type']).toBe('application/pdf'); expect(file.rawPayload.equals(pdf)).toBe(true);
    expect(file.headers['x-sha256']).toBe(doc.sha256);

    const tl = (await t.db.system(s => s.query(`select kind, body from crm_activities where contact_id = $1 and kind = 'file'`, [contact.id]))).rows;
    expect(tl).toEqual([{ kind: 'file', body: 'Document added: Signed quote' }]);

    // Another business sees nothing and cannot fetch, upload against or delete these.
    expect((await t.app.inject({ method: 'GET', url: `${base}/documents`, headers: other.user.auth })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: `/v1/crm/${other.business.id}/documents/${doc.id}/file`, headers: other.user.auth })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'POST', url: `/v1/crm/${other.business.id}/documents`, headers: other.user.auth, payload: { contactId: contact.id, filename: 'x.txt', base64: Buffer.from('x').toString('base64') } })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'DELETE', url: `/v1/crm/${other.business.id}/documents/${doc.id}`, headers: other.user.auth })).statusCode).toBe(404);

    expect((await t.app.inject({ method: 'DELETE', url: `${base}/documents/${doc.id}`, headers: h })).json()).toEqual({ ok: true });
    expect((await t.app.inject({ method: 'GET', url: `${base}/documents`, headers: h })).json().documents.map((d: any) => d.title)).toEqual(['notes.txt']);
    expect((await t.app.inject({ method: 'GET', url: `${base}/documents/${doc.id}/file`, headers: h })).statusCode).toBe(404);
  });
});
