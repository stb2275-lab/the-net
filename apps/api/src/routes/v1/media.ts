import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { MEDIA_RULES } from '../../lib/storage.js';
import { bad, notFound, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';

const PART = 10 * 1024 * 1024; // 10 MiB parts let a phone resume a large video after a dropped connection.

export const mediaRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/uploads', { schema: { tags: ['media'], body: z.object({ businessId: z.string().uuid().nullable().default(null), mimeType: z.string(), bytes: z.number().int().positive(),
    name: z.string().max(200).optional(), visibility: z.enum(['public', 'members', 'private']).default('members') }) } }, async (req, reply) => {
    const a = req.requireUser(); const b = req.body;
    const rule = MEDIA_RULES[b.mimeType];
    if (!rule) throw bad('file_type_not_allowed', 'That file type is not accepted. Use JPEG, PNG, WebP, HEIC, MP4, MOV, WebM, MP3, M4A, WAV or PDF.');
    if (b.bytes > rule.max) throw bad('file_too_large', `That file is larger than the ${Math.round(rule.max / 1e6)} MB limit.`);
    const id = randomUUID();
    const key = `${b.businessId ?? 'u-' + a.userId}/${id}`;
    const multipart = b.bytes > PART;
    const uploadId = multipart ? await app.storage.startMultipart(key, b.mimeType) : null;
    const putUrl = multipart ? null : await app.storage.putUrl(key, b.mimeType, b.bytes);
    await app.db.tx(req.ctx(), t => t.query(`insert into media_assets(id, business_id, uploaded_by, kind, mime_type, byte_size, original_name, storage_key, upload_id, visibility)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [id, b.businessId, a.userId, rule.kind, b.mimeType, b.bytes, b.name ?? null, key, uploadId, b.visibility]));
    return reply.code(201).send({ assetId: id, putUrl, multipart: multipart ? { partSize: PART, partCount: Math.ceil(b.bytes / PART) } : null });
  });

  // Resumable uploads: the client asks which parts are still missing and receives signed URLs for those parts only.
  app.get('/uploads/:id/parts', { schema: { tags: ['media'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select * from media_assets where id = $1 and uploaded_by = $2', [req.params.id, a.userId])).rows[0];
      if (!m) throw notFound('upload');
      if (!m.upload_id || m.status !== 'pending_upload') throw bad('not_multipart_or_complete');
      const have = new Set((await t.query('select part_number from media_upload_parts where asset_id = $1', [m.id])).rows.map(r => r.part_number));
      const count = Math.ceil(Number(m.byte_size) / PART);
      const missing: { partNumber: number; url: string }[] = [];
      for (let p = 1; p <= count && missing.length < 50; p++) if (!have.has(p)) missing.push({ partNumber: p, url: await app.storage.partUrl(m.storage_key, m.upload_id, p) });
      return { partSize: PART, partCount: count, uploaded: [...have].sort((x, y) => x - y), missing };
    });
  });

  app.post('/uploads/:id/parts', { schema: { tags: ['media'], params: z.object({ id: z.string().uuid() }), body: z.object({ partNumber: z.number().int().min(1).max(10000), etag: z.string().min(1).max(200), bytes: z.number().int().positive() }) } }, async (req) => {
    req.requireUser();
    await app.db.tx(req.ctx(), t => t.query(`insert into media_upload_parts(asset_id, part_number, etag, byte_size) values ($1,$2,$3,$4) on conflict (asset_id, part_number) do update set etag = excluded.etag, byte_size = excluded.byte_size`,
      [req.params.id, req.body.partNumber, req.body.etag, req.body.bytes]));
    return { ok: true };
  });

  app.post('/uploads/:id/complete', { schema: { tags: ['media'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser();
    const m = await app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select * from media_assets where id = $1 and uploaded_by = $2 for update', [req.params.id, a.userId])).rows[0];
      if (!m) throw notFound('upload');
      if (m.status !== 'pending_upload') return m;
      if (m.upload_id) {
        const parts = (await t.query('select part_number, etag from media_upload_parts where asset_id = $1 order by part_number', [m.id])).rows;
        if (parts.length !== Math.ceil(Number(m.byte_size) / PART)) throw bad('upload_incomplete', 'Some parts of the file have not finished uploading.');
        await app.storage.completeMultipart(m.storage_key, m.upload_id, parts.map(p => ({ PartNumber: p.part_number, ETag: p.etag })));
      }
      await t.query(`update media_assets set status = 'uploaded' where id = $1`, [m.id]);
      return m;
    });
    await app.jobs.send('media.process', { assetId: m.id }, { singletonKey: 'media:' + m.id });
    return { ok: true, status: 'processing' };
  });

  app.patch('/:id', { schema: { tags: ['media'], params: z.object({ id: z.string().uuid() }), body: z.object({
    altText: z.string().max(500).optional(), visibility: z.enum(['public', 'members', 'private']).optional(),
    trimStartMs: z.number().int().min(0).nullable().optional(), trimEndMs: z.number().int().min(1).nullable().optional(),
    captions: z.array(z.object({ startMs: z.number().int().min(0), endMs: z.number().int().min(1), text: z.string().min(1).max(300), lang: z.enum(['en', 'es']) })).max(2000).optional() }) } }, async (req) => {
    const a = req.requireUser(); const b = req.body;
    if (b.trimStartMs != null && b.trimEndMs != null && b.trimEndMs <= b.trimStartMs) throw bad('trim_range_invalid');
    if (b.captions?.some(c => c.endMs <= c.startMs)) throw bad('caption_range_invalid');
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update media_assets set alt_text = coalesce($2, alt_text), visibility = coalesce($3, visibility),
        trim_start_ms = case when $4::boolean then $5 else trim_start_ms end, trim_end_ms = case when $6::boolean then $7 else trim_end_ms end,
        captions = coalesce($8::jsonb, captions) where id = $1 returning id, kind, trim_start_ms, trim_end_ms, status`,
        [req.params.id, b.altText ?? null, b.visibility ?? null, b.trimStartMs !== undefined, b.trimStartMs ?? null, b.trimEndMs !== undefined, b.trimEndMs ?? null, b.captions ? JSON.stringify(b.captions) : null]);
      if (!r.rowCount) throw notFound('media');
      const row = r.rows[0];
      // A changed trim on a processed video produces a new rendition.
      if (row.kind === 'video' && (b.trimStartMs !== undefined || b.trimEndMs !== undefined) && row.status === 'ready') {
        await app.jobs.send('media.process', { assetId: row.id, renditionOnly: true });
      }
      await audit(t, { actor: a.userId, action: 'media.update', targetType: 'media', targetId: req.params.id });
      return { ok: true };
    });
  });

  app.get('/:id', { schema: { tags: ['media'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    return app.db.tx(req.ctx(), async t => {
      const m = (await t.query('select * from media_assets where id = $1', [req.params.id])).rows[0];
      if (!m) throw notFound('media');
      if (m.status !== 'ready') return { id: m.id, status: m.status, kind: m.kind };
      const key = m.rendition_keys?.web ?? m.storage_key;
      return { id: m.id, status: m.status, kind: m.kind, mimeType: m.mime_type, width: m.width, height: m.height, durationMs: m.duration_ms, altText: m.alt_text,
        captions: m.captions, trimStartMs: m.trim_start_ms, trimEndMs: m.trim_end_ms,
        url: await app.storage.getUrl(key, 3600), thumbnailUrl: m.thumbnail_key ? await app.storage.getUrl(m.thumbnail_key, 3600) : null };
    });
  });

  app.delete('/:id', { schema: { tags: ['media'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const a = req.requireUser();
    return app.db.tx(req.ctx(), async t => {
      const r = await t.query(`update media_assets set status = 'deleted' where id = $1 and (uploaded_by = $2 or (business_id is not null and app.biz_manage(business_id))) returning storage_key`, [req.params.id, a.userId]);
      if (!r.rowCount) throw forbidden();
      await audit(t, { actor: a.userId, action: 'media.delete', targetType: 'media', targetId: req.params.id });
      return { ok: true };
    });
  });
};
