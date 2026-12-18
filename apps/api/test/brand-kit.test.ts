// RR-135 (C21-0160 brand asset storage; matching member app R-135): a private brand kit per member business. People in the business
// read it, the owner and managers change it, and nobody outside the business (other members, the office) can see it. Files must match
// their type by signature, stay within 5 MB and 20 files, and the SHA-256 is checked again on download.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, register, type TestApp, type User } from './helpers.js';

type M = Awaited<ReturnType<typeof makeActiveMember>>;
let t: TestApp; let admin: User; let s: M; let other: M; let mgr: User; let rep: User;
const n = Math.random().toString(36).slice(2, 8);
const go = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
const sys = (q: string, p: unknown[] = []) => t.db.system(x => x.query(q, p));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('logo pixels')]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#0B5"/></svg>');
const b64 = (b: Buffer) => b.toString('base64');
let base: string;
beforeAll(async () => {
  t = await makeApp(); admin = await makeAdmin(t);
  s = await makeActiveMember(t, admin, `Brand Alpha ${n}`); other = await makeActiveMember(t, admin, `Brand Other ${n}`);
  mgr = await register(t, 'Brand Manager'); rep = await register(t, 'Brand Rep');
  await sys(`insert into business_members(business_id, user_id, role, status) values ($1,$2,'manager','active'), ($1,$3,'sales_rep','active')`, [s.business.id, mgr.id, rep.id]);
  base = `/v1/brand-kit/${s.business.id}`;
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('Brand kit', () => {
  it('the owner saves the kit; colors are stored uppercase with default labels; limits are enforced', async () => {
    const empty = (await go(s.user, 'GET', base)).json();
    expect(empty).toMatchObject({ canEdit: true, tagline: '', colors: [], files: [], maxFiles: 20, maxBytes: 5 * 1024 * 1024 });
    const r = await go(s.user, 'PUT', base, { tagline: 'We build Texas', colors: [{ label: 'Emerald', hex: '0b6e4f' }, { hex: '#c9a227' }], fonts: 'Playfair Display; Inter', voice: 'Plain and warm', usageNotes: 'Logo on white only' });
    expect(r.statusCode).toBe(200);
    expect(r.json().colors).toEqual([{ label: 'Emerald', hex: '#0B6E4F' }, { label: 'Color 2', hex: '#C9A227' }]);
    const k = (await go(s.user, 'GET', base)).json();
    expect(k).toMatchObject({ tagline: 'We build Texas', fonts: 'Playfair Display; Inter', voice: 'Plain and warm', usageNotes: 'Logo on white only' });
    expect(k.colors).toHaveLength(2);
    expect((await go(s.user, 'PUT', base, { tagline: 'x'.repeat(161) })).statusCode).toBe(400);
    expect((await go(s.user, 'PUT', base, { colors: Array.from({ length: 9 }, () => ({ hex: '#000000' })) })).statusCode).toBe(400);
    expect((await go(s.user, 'PUT', base, { colors: [{ hex: 'green' }] })).statusCode).toBe(400);
    expect((await sys(`select count(*)::int n from audit_log where action = 'brand.kit_saved' and target_id = $1`, [s.business.id])).rows[0].n).toBe(1);
  });

  it('files: PNG and SVG upload with the title defaulting to the file name; wrong type, bad signature and over 5 MB are refused', async () => {
    const p = await go(s.user, 'POST', `${base}/files`, { filename: 'logo.png', base64: b64(PNG) });
    expect(p.statusCode).toBe(201);
    expect(p.json().file).toMatchObject({ title: 'logo.png', filename: 'logo.png', contentType: 'image/png', sizeBytes: PNG.length });
    const v = await go(mgr, 'POST', `${base}/files`, { title: 'Mark', filename: 'mark.svg', base64: b64(SVG) });
    expect(v.statusCode).toBe(201); expect(v.json().file).toMatchObject({ title: 'Mark', contentType: 'image/svg+xml' });
    expect((await go(s.user, 'POST', `${base}/files`, { filename: 'run.exe', base64: b64(PNG) })).json().error).toBe('file_type');
    expect((await go(s.user, 'POST', `${base}/files`, { filename: 'fake.png', base64: b64(Buffer.from('not a png at all')) })).json().error).toBe('file_signature');
    expect((await go(s.user, 'POST', `${base}/files`, { filename: 'fake.pdf', base64: b64(PNG) })).json().error).toBe('file_signature');
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024, 0x20)]);
    const r = await go(s.user, 'POST', `${base}/files`, { filename: 'big.pdf', base64: b64(big) });
    expect(r.statusCode).toBe(413); expect(r.json().error).toBe('file_size');
    expect((await go(s.user, 'GET', base)).json().files.map((f: any) => f.title)).toEqual(['logo.png', 'Mark']);
  });

  it('download returns the same bytes as an attachment, and a changed file fails the SHA-256 check', async () => {
    const files = (await go(s.user, 'GET', base)).json().files;
    const d = await go(rep, 'GET', `${base}/files/${files[0].id}`);
    expect(d.statusCode).toBe(200);
    expect(d.headers['content-disposition']).toMatch(/^attachment; filename="logo.png"/);
    expect(d.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(d.rawPayload, PNG)).toBe(0);
    await sys('update brand_files set bytes = $2 where id = $1', [files[1].id, Buffer.from('<svg>changed</svg>')]);
    expect((await go(s.user, 'GET', `${base}/files/${files[1].id}`)).json().error).toBe('file_check_failed');
  });

  it('a sales rep reads but cannot change; another member and the office get 403', async () => {
    const k = (await go(rep, 'GET', base)).json();
    expect(k.canEdit).toBe(false); expect(k.tagline).toBe('We build Texas');
    expect((await go(rep, 'PUT', base, { tagline: 'Rep edit' })).statusCode).toBe(403);
    expect((await go(rep, 'POST', `${base}/files`, { filename: 'logo.png', base64: b64(PNG) })).statusCode).toBe(403);
    const files = k.files;
    expect((await go(rep, 'DELETE', `${base}/files/${files[0].id}`, {})).statusCode).toBe(403);
    for (const u of [other.user, admin]) {
      expect((await go(u, 'GET', base)).statusCode).toBe(403);
      expect((await go(u, 'GET', `${base}/files/${files[0].id}`)).statusCode).toBe(403);
      expect((await go(u, 'PUT', base, { tagline: 'Hijack' })).statusCode).toBe(403);
    }
    expect((await go(other.user, 'GET', `/v1/brand-kit/${other.business.id}/files/${files[0].id}`)).statusCode).toBe(404);
  });

  it('20 files at most, and delete removes a file', async () => {
    const have = (await go(s.user, 'GET', base)).json().files.length;
    for (let i = have; i < 20; i++) expect((await go(s.user, 'POST', `${base}/files`, { filename: `f${i}.png`, base64: b64(PNG) })).statusCode).toBe(201);
    const full = await go(s.user, 'POST', `${base}/files`, { filename: 'one-more.png', base64: b64(PNG) });
    expect(full.statusCode).toBe(409); expect(full.json().error).toBe('brand_files_full');
    const first = (await go(s.user, 'GET', base)).json().files[0];
    expect((await go(mgr, 'DELETE', `${base}/files/${first.id}`, {})).statusCode).toBe(200);
    expect((await go(s.user, 'GET', `${base}/files/${first.id}`)).statusCode).toBe(404);
    expect((await go(s.user, 'GET', base)).json().files).toHaveLength(19);
    expect((await go(s.user, 'POST', `${base}/files`, { filename: 'again.png', base64: b64(PNG) })).statusCode).toBe(201);
  });
});
