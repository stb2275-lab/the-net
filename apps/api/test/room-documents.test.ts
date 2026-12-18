// RR-144 (C21-0212): shared documents in a collaboration room, for people in the room only; the person who added a document or the host
// removes it; file type, signature and SHA-256 checked; every change in the room history.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash } from 'node:crypto';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let host: M; let a: M; let b: M; let out: M; let room: string;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/spotlight' + url, headers: u.auth, payload: payload as any });
const plans = async (u: User) => (await inj(u, 'GET', `/rooms/${room}/plans`)).json();
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const csv = Buffer.from('item,qty\nshingles,40\n');
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  [host, a, b, out] = [await makeActiveMember(t, admin, 'Room Doc Host'), await makeActiveMember(t, admin, 'Room Doc Alpha'), await makeActiveMember(t, admin, 'Room Doc Beta'), await makeActiveMember(t, admin, 'Room Doc Outsider')];
  room = (await inj(host.user, 'POST', '/rooms', { name: 'Allen bid packet', kind: 'project', openToJoin: false, businessId: host.business.id })).json().id;
  for (const m of [a, b]) {
    const inv = (await inj(host.user, 'POST', `/rooms/${room}/invites`, { businessId: m.business.id })).json();
    expect((await inj(m.user, 'POST', `/room-invites/${inv.id}`, { accept: true })).statusCode).toBe(200);
  }
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Room documents', () => {
  let d1 = ''; let d2 = '';
  it('people in the room add documents; type and signature are checked; everyone in the room downloads the same bytes; outsiders cannot', async () => {
    expect((await plans(a.user)).documents).toEqual([]);
    expect((await inj(a.user, 'POST', `/rooms/${room}/documents`, { filename: 'tool.exe', base64: Buffer.from('MZ....').toString('base64') })).json().error).toBe('file_type');
    expect((await inj(a.user, 'POST', `/rooms/${room}/documents`, { filename: 'fake.pdf', base64: Buffer.from('not a pdf').toString('base64') })).json().error).toBe('file_signature');
    expect((await inj(out.user, 'POST', `/rooms/${room}/documents`, { filename: 'scope.pdf', base64: pdf.toString('base64') })).statusCode).toBe(404);
    const r1 = await inj(a.user, 'POST', `/rooms/${room}/documents`, { title: 'Scope of work', filename: 'scope.pdf', base64: pdf.toString('base64') });
    expect(r1.statusCode).toBe(201); d1 = r1.json().id;
    expect(r1.json().sha256).toBe(createHash('sha256').update(pdf).digest('hex'));
    d2 = (await inj(b.user, 'POST', `/rooms/${room}/documents`, { filename: 'materials.csv', base64: csv.toString('base64') })).json().id;
    const p = await plans(host.user);
    expect(p.documents.map((d: any) => [d.title, d.filename, d.contentType, d.sizeBytes, d.canRemove])).toEqual([
      ['materials.csv', 'materials.csv', 'text/csv', csv.length, true], ['Scope of work', 'scope.pdf', 'application/pdf', pdf.length, true]]);
    expect((await plans(b.user)).documents.map((d: any) => d.canRemove)).toEqual([true, false]);
    const dl = await inj(b.user, 'GET', `/rooms/${room}/documents/${d1}`);
    expect(dl.statusCode).toBe(200); expect(dl.rawPayload.equals(pdf)).toBe(true);
    expect(dl.headers['x-sha256']).toBe(createHash('sha256').update(pdf).digest('hex'));
    expect(dl.headers['content-disposition']).toBe('attachment; filename="scope.pdf"');
    expect((await inj(out.user, 'GET', `/rooms/${room}/documents/${d1}`)).statusCode).toBe(404);
    const direct = await t.db.tx({ userId: out.user.id, mfa: false, associationId: (await t.db.system(x => x.query('select association_id x from businesses where id = $1', [host.business.id]))).rows[0].x },
      x => x.query('select count(*)::int n from collab_room_documents where room_id = $1', [room]));
    expect(direct.rows[0].n).toBe(0);
  });

  it('the person who added it or the host removes it; a changed file is not sent; history lists adds and removals', async () => {
    expect((await inj(b.user, 'DELETE', `/rooms/${room}/documents/${d1}`)).json().error).toBe('uploader_or_host');
    await t.db.system(x => x.query(`update collab_room_documents set bytes = $2 where id = $1`, [d2, Buffer.from('item,qty\nshingles,99\n')]));
    expect((await inj(a.user, 'GET', `/rooms/${room}/documents/${d2}`)).json().error).toBe('file_check_failed');
    expect((await inj(host.user, 'DELETE', `/rooms/${room}/documents/${d2}`)).json()).toEqual({ ok: true });
    expect((await inj(a.user, 'DELETE', `/rooms/${room}/documents/${d1}`)).json()).toEqual({ ok: true });
    expect((await inj(a.user, 'DELETE', `/rooms/${room}/documents/${d1}`)).statusCode).toBe(404);
    const p = await plans(b.user);
    expect(p.documents).toEqual([]);
    expect(p.history.slice(0, 4).map((h: any) => [h.action, h.detail])).toEqual([['document_removed', 'Scope of work'], ['document_removed', 'materials.csv'],
      ['document_added', 'materials.csv (materials.csv)'], ['document_added', 'Scope of work (scope.pdf)']]);
    const log = (await t.db.system(x => x.query(`select action from audit_log where target_id = $1 order by id`, [d1]))).rows.map(r => r.action);
    expect(log).toEqual(['room.document_added', 'room.document_removed']);
  });
});
