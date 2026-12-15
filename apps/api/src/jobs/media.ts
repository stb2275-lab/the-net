import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import type { Db } from '../db.js';
import type { Config } from '../config.js';
import { Storage, sniffMatches } from '../lib/storage.js';
import { clamScan } from '../lib/clamav.js';
import { audit } from '../lib/audit.js';

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args); let out = '', err = '';
    p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (err += d));
    p.on('error', rej); p.on('close', c => (c === 0 ? res(out) : rej(new Error(`${cmd} exited ${c}: ${err.slice(-400)}`))));
  });
}

/** Validates, scans and prepares an uploaded file. Files are never served until this job marks them ready. */
export async function processMedia(db: Db, cfg: Config, storage: Storage, assetId: string, opts: { renditionOnly?: boolean } = {}) {
  const m = (await db.system(t => t.query('select * from media_assets where id = $1', [assetId]))).rows[0];
  if (!m || m.status === 'deleted') return;
  const set = (fields: Record<string, unknown>) => db.system(async t => {
    const keys = Object.keys(fields);
    await t.query(`update media_assets set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [assetId, ...keys.map(k => fields[k])]);
  });
  try {
    if (!opts.renditionOnly) {
      const head = await storage.head(m.storage_key);
      if (Number(head.ContentLength) !== Number(m.byte_size)) { await set({ status: 'failed', scan_result: 'uploaded size does not match the declared size' }); return; }
      const first = await storage.readStart(m.storage_key, 64);
      if (!sniffMatches(m.mime_type, first)) { await set({ status: 'failed', scan_result: 'content does not match declared type' }); return; }
      await set({ status: 'scanning' });
      if (cfg.CLAMAV_HOST) {
        const r = await clamScan(cfg.CLAMAV_HOST, cfg.CLAMAV_PORT, await storage.stream(m.storage_key));
        if (!r.clean) {
          await set({ status: 'infected', scan_result: r.result, scanned_at: new Date() });
          await storage.delete(m.storage_key).catch(() => {});
          await db.system(t => audit(t, { actor: null, kind: 'system', action: 'media.malware_blocked', targetType: 'media', targetId: assetId, businessId: m.business_id, detail: { signature: r.result } }));
          return;
        }
        await set({ status: 'clean', scan_result: 'OK', scanned_at: new Date() });
      } else if (cfg.MALWARE_SCAN === 'skip_in_development') {
        await set({ status: 'clean', scan_result: 'not scanned (development only)', scanned_at: new Date() });
      } else {
        await set({ status: 'uploaded', scan_result: 'waiting for malware scanner configuration' });
        return;
      }
    }
    if (m.kind === 'video' || m.kind === 'image') {
      const dir = await mkdtemp(join(tmpdir(), 'media-'));
      try {
        const src = join(dir, 'src');
        await pipeline(await storage.stream(m.storage_key) as unknown as Readable, createWriteStream(src));
        await set({ status: 'processing' });
        const probe = JSON.parse(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', src]));
        const vs = probe.streams?.find((s: { codec_type?: string }) => s.codec_type === 'video');
        const dur = probe.format?.duration ? Math.round(Number(probe.format.duration) * 1000) : null;
        const fields: Record<string, unknown> = { width: vs?.width ?? null, height: vs?.height ?? null, duration_ms: m.kind === 'image' ? null : dur };
        const renditions: Record<string, string> = { ...(m.rendition_keys ?? {}) };
        if (m.kind === 'video') {
          const out = join(dir, 'web.mp4');
          const trim = [...(m.trim_start_ms ? ['-ss', String(m.trim_start_ms / 1000)] : []), ...(m.trim_end_ms ? ['-to', String(m.trim_end_ms / 1000)] : [])];
          // H.264 at up to 720p with fast start, which every supported browser and phone plays.
          await run('ffmpeg', ['-y', '-i', src, ...trim, '-vf', 'scale=-2:min(720\\,ih)', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out]);
          await storage.putFile(m.storage_key + '/web.mp4', await readFile(out), 'video/mp4'); renditions.web = m.storage_key + '/web.mp4';
          const thumb = join(dir, 'thumb.jpg');
          await run('ffmpeg', ['-y', '-ss', String(Math.min(1, (dur ?? 2000) / 2000)), '-i', out, '-frames:v', '1', '-vf', 'scale=640:-2', thumb]);
          await storage.putFile(m.storage_key + '/thumb.jpg', await readFile(thumb), 'image/jpeg'); fields.thumbnail_key = m.storage_key + '/thumb.jpg';
        } else {
          const out = join(dir, 'web.jpg');
          await run('ffmpeg', ['-y', '-i', src, '-vf', 'scale=min(1600\\,iw):-2', '-q:v', '4', out]);
          await storage.putFile(m.storage_key + '/web.jpg', await readFile(out), 'image/jpeg'); renditions.web = m.storage_key + '/web.jpg';
        }
        fields.rendition_keys = JSON.stringify(renditions);
        fields.status = 'ready';
        await set(fields);
      } finally { await rm(dir, { recursive: true, force: true }); }
    } else {
      await set({ status: 'ready' });
    }
  } catch (e) {
    await set({ status: 'failed', scan_result: String((e as Error).message).slice(0, 500) });
    throw e;
  }
}
