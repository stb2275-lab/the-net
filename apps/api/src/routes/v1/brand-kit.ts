import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { bad, conflict, forbidden, notFound, ApiError } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import type { Tx } from '../../db.js';

// RR-135 (C21-0160 brand asset storage; matching member app R-135): a private brand kit for each member business. Tagline (160), up to
// 8 colors (label up to 40, default "Color N"; #RRGGBB stored uppercase), fonts (200), brand voice (1000), usage notes (1000), and up to
// 20 brand files: PNG, JPEG, GIF, WebP, SVG (text with an svg element), PDF or ZIP, 5 MB each. The file signature must match its type,
// the title defaults to the file name, and the SHA-256 is kept and checked again on download. People in the business read it; the owner
// and managers change it. There is no office or other-member access.
const uuid = z.string().uuid();
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', zip: 'application/zip' };
const MAX_FILES = 20; const MAX_BYTES = 5 * 1024 * 1024;
const starts = (b: Buffer, sig: number[]) => sig.every((x, i) => b[i] === x);
function checkFile(filename: string, base64: string) {
  const name = String(filename ?? '').trim().slice(0, 140).replace(/[^a-zA-Z0-9_. -]/g, '_'); const ext = (name.split('.').at(-1) ?? '').toLowerCase();
  if (!name.includes('.') || !TYPES[ext] || name.startsWith('.')) throw bad('file_type', 'Use a PNG, JPEG, GIF, WebP, SVG, PDF or ZIP file.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) throw bad('file_encoding', 'The file could not be read.');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64) throw bad('file_encoding', 'The file could not be read.');
  if (!bytes.length || bytes.length > MAX_BYTES) throw new ApiError(413, 'file_size', 'Brand files can be up to 5 MB.');
  const ok = ext === 'png' ? starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    : ext === 'jpg' || ext === 'jpeg' ? starts(bytes, [0xff, 0xd8, 0xff])
    : ext === 'gif' ? ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('latin1'))
    : ext === 'webp' ? bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP'
    : ext === 'pdf' ? bytes.subarray(0, 5).toString('latin1') === '%PDF-'
    : ext === 'zip' ? starts(bytes, [0x50, 0x4b, 0x03, 0x04]) || starts(bytes, [0x50, 0x4b, 0x05, 0x06])
    : !bytes.includes(0) && /<svg[\s>]/i.test(bytes.toString('utf8'));
  if (!ok) throw bad('file_signature', 'The file content does not match its type.');
  return { name, bytes, contentType: TYPES[ext]!, sha256: createHash('sha256').update(bytes).digest('hex') };
}
async function role(t: Tx, b: string, write = false) {
  const r = (await t.query('select app.biz_role($1) r', [b])).rows[0].r as string | null;
  if (!r) throw forbidden('business_only', 'Only people in this business can see its brand kit.');
  if (write && !['owner', 'manager'].includes(r)) throw forbidden('owner_or_manager', 'The owner or a manager changes the brand kit.');
  return r;
}
const fileView = (f: any) => ({ id: f.id, title: f.title, filename: f.filename, contentType: f.content_type, sizeBytes: f.size_bytes, sha256: f.sha256, uploadedBy: f.uploader ?? null, createdAt: f.created_at });

export const brandKitRoutes: FastifyPluginAsyncZod = async (app) => {
  const P = z.object({ businessId: uuid });
  app.get('/:businessId', { schema: { tags: ['brand'], params: P } }, async (req) => {
    req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await role(t, req.params.businessId);
      const k = (await t.query('select * from brand_kits where business_id = $1', [req.params.businessId])).rows[0];
      const f = (await t.query(`select f.id, f.title, f.filename, f.content_type, f.size_bytes, f.sha256, f.created_at, p.display_name uploader from brand_files f
        left join public_people p on p.id = f.uploaded_by where f.business_id = $1 order by f.created_at`, [req.params.businessId])).rows;
      return { canEdit: ['owner', 'manager'].includes(r), tagline: k?.tagline ?? '', colors: k?.colors ?? [], fonts: k?.fonts ?? '', voice: k?.voice ?? '', usageNotes: k?.usage_notes ?? '',
        updatedAt: k?.updated_at ?? null, files: f.map(fileView), maxFiles: MAX_FILES, maxBytes: MAX_BYTES };
    });
  });
  app.put('/:businessId', { schema: { tags: ['brand'], params: P, body: z.object({ tagline: z.string().trim().max(160).default(''),
    colors: z.array(z.object({ label: z.string().trim().max(40).default(''), hex: z.string().trim().regex(/^#?[0-9a-fA-F]{6}$/) })).max(8).default([]),
    fonts: z.string().trim().max(200).default(''), voice: z.string().trim().max(1000).default(''), usageNotes: z.string().trim().max(1000).default('') }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    const colors = b.colors.map((c, i) => ({ label: c.label || `Color ${i + 1}`, hex: ('#' + c.hex.replace(/^#/, '')).toUpperCase() }));
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId, true);
      await t.query(`insert into brand_kits(business_id, tagline, colors, fonts, voice, usage_notes, updated_by) values ($1,$2,$3,$4,$5,$6,$7)
        on conflict (business_id) do update set tagline = excluded.tagline, colors = excluded.colors, fonts = excluded.fonts, voice = excluded.voice, usage_notes = excluded.usage_notes,
        updated_by = excluded.updated_by, updated_at = now()`, [req.params.businessId, b.tagline || null, JSON.stringify(colors), b.fonts || null, b.voice || null, b.usageNotes || null, a.userId]);
      await audit(t, { actor: a.userId, action: 'brand.kit_saved', targetType: 'business', targetId: req.params.businessId, businessId: req.params.businessId });
      return { ok: true, colors };
    });
  });
  app.post('/:businessId/files', { bodyLimit: 8 * 1024 * 1024, schema: { tags: ['brand'], params: P, body: z.object({ title: z.string().trim().max(200).optional(), filename: z.string().min(3).max(200),
    base64: z.string().min(4).max(7 * 1024 * 1024) }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const f = checkFile(b.filename, b.base64);
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId, true);
      await t.query('select pg_advisory_xact_lock(hashtext($1))', ['brand:' + req.params.businessId]);
      if ((await t.query('select count(*)::int n from brand_files where business_id = $1', [req.params.businessId])).rows[0].n >= MAX_FILES) throw conflict('brand_files_full', 'A brand kit holds up to 20 files. Delete one first.');
      const d = (await t.query(`insert into brand_files(business_id, title, filename, content_type, bytes, size_bytes, sha256, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7,$8)
        returning id, title, filename, content_type, size_bytes, sha256, created_at`, [req.params.businessId, b.title || f.name, f.name, f.contentType, f.bytes, f.bytes.length, f.sha256, a.userId])).rows[0];
      await audit(t, { actor: a.userId, action: 'brand.file_added', targetType: 'brand_file', targetId: d.id, businessId: req.params.businessId, detail: { sha256: f.sha256 } });
      reply.code(201); return { file: fileView(d) };
    });
  });
  app.get('/:businessId/files/:fileId', { schema: { tags: ['brand'], params: P.extend({ fileId: uuid }) } }, async (req, reply) => {
    req.requireUser();
    const f = await app.db.tx(req.ctx(), async t => { await role(t, req.params.businessId);
      return (await t.query('select filename, content_type, bytes, sha256 from brand_files where id = $1 and business_id = $2', [req.params.fileId, req.params.businessId])).rows[0]; });
    if (!f) throw notFound('brand file');
    if (createHash('sha256').update(f.bytes).digest('hex') !== f.sha256) throw conflict('file_check_failed', 'This file no longer matches its recorded fingerprint and was not sent.');
    return reply.header('content-type', f.content_type).header('x-sha256', f.sha256).header('x-content-type-options', 'nosniff').header('cache-control', 'private, no-store')
      .header('content-disposition', `attachment; filename="${String(f.filename).replace(/"/g, '')}"`).send(f.bytes);
  });
  app.delete('/:businessId/files/:fileId', { schema: { tags: ['brand'], params: P.extend({ fileId: uuid }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      await role(t, req.params.businessId, true);
      const r = await t.query('delete from brand_files where id = $1 and business_id = $2 returning title', [req.params.fileId, req.params.businessId]);
      if (!r.rowCount) throw notFound('brand file');
      await audit(t, { actor: a.userId, action: 'brand.file_deleted', targetType: 'brand_file', targetId: req.params.fileId, businessId: req.params.businessId, detail: { title: r.rows[0].title } });
      return { ok: true };
    });
  });
};
