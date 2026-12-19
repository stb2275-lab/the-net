import { api } from './api';
import type { LocalMedia } from './drafts';

type Start = { assetId: string; putUrl: string | null; multipart: { partSize: number; partCount: number } | null };
type Parts = { partSize: number; partCount: number; uploaded: number[]; missing: { partNumber: number; url: string }[] };

/**
 * Uploads one photo or video to THE NET storage. Large videos go in 10 MB parts; if the connection drops,
 * calling this again with the same media asks the API which parts are missing and sends only those (upload recovery).
 */
export async function uploadMedia(m: LocalMedia, businessId: string | null, visibility: 'public' | 'members', onProgress?: (done: number, total: number) => void): Promise<string> {
  const blob = await (await fetch(m.uri)).blob();
  let assetId = m.assetId;
  let single: string | null = null;
  if (!assetId) {
    const s = await api<Start>('/v1/media/uploads', { body: { businessId, mimeType: m.mimeType, bytes: blob.size, name: m.name.slice(0, 200), visibility } });
    assetId = s.assetId; m.assetId = s.assetId; single = s.putUrl;
    if (single) {
      const r = await fetch(single, { method: 'PUT', headers: { 'content-type': m.mimeType }, body: blob });
      if (!r.ok) throw new Error('upload_failed');
      onProgress?.(1, 1);
      await api(`/v1/media/uploads/${assetId}/complete`, { method: 'POST' });
      return assetId;
    }
  }
  for (;;) {
    let p: Parts;
    try { p = await api<Parts>(`/v1/media/uploads/${assetId}/parts`); }
    catch (e: any) { if (e?.code === 'not_multipart_or_complete') { await api(`/v1/media/uploads/${assetId}/complete`, { method: 'POST' }); return assetId; } throw e; }
    if (!p.missing.length) break;
    for (const part of p.missing) {
      const start = (part.partNumber - 1) * p.partSize;
      const chunk = blob.slice(start, Math.min(start + p.partSize, blob.size));
      const r = await fetch(part.url, { method: 'PUT', body: chunk });
      if (!r.ok) throw new Error('upload_failed');
      const etag = r.headers.get('etag') ?? '';
      await api(`/v1/media/uploads/${assetId}/parts`, { body: { partNumber: part.partNumber, etag, bytes: chunk.size } });
      onProgress?.(p.uploaded.length + p.missing.indexOf(part) + 1, p.partCount);
    }
  }
  await api(`/v1/media/uploads/${assetId}/complete`, { method: 'POST' });
  return assetId;
}
