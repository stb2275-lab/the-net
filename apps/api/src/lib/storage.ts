import { S3Client, PutObjectCommand, GetObjectCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand, HeadObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from '../config.js';
import { ApiError } from './errors.js';

/** S3-compatible object storage (AWS S3, Cloudflare R2, Backblaze B2 or MinIO). Every object is private; access is through short-lived signed URLs. */
export class Storage {
  private s3: S3Client | null;
  readonly bucket: string | null;
  constructor(cfg: Config) {
    this.bucket = cfg.S3_BUCKET ?? null;
    this.s3 = cfg.S3_BUCKET ? new S3Client({ region: cfg.S3_REGION ?? 'auto', endpoint: cfg.S3_ENDPOINT, forcePathStyle: !!cfg.S3_ENDPOINT,
      credentials: cfg.S3_ACCESS_KEY_ID && cfg.S3_SECRET_ACCESS_KEY ? { accessKeyId: cfg.S3_ACCESS_KEY_ID, secretAccessKey: cfg.S3_SECRET_ACCESS_KEY } : undefined }) : null;
  }
  get configured() { return !!this.s3; }
  private need() { if (!this.s3 || !this.bucket) throw new ApiError(503, 'storage_not_configured', 'File storage is not configured for this environment yet.'); return { s3: this.s3, Bucket: this.bucket }; }

  async putUrl(key: string, contentType: string, bytes: number) {
    const { s3, Bucket } = this.need();
    return getSignedUrl(s3, new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: bytes }), { expiresIn: 900 });
  }
  async getUrl(key: string, seconds = 600, downloadName?: string) {
    const { s3, Bucket } = this.need();
    return getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key, ResponseContentDisposition: downloadName ? `attachment; filename="${downloadName.replace(/"/g, '')}"` : undefined }), { expiresIn: seconds });
  }
  async startMultipart(key: string, contentType: string) {
    const { s3, Bucket } = this.need();
    const r = await s3.send(new CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: contentType }));
    return r.UploadId!;
  }
  async partUrl(key: string, uploadId: string, partNumber: number) {
    const { s3, Bucket } = this.need();
    return getSignedUrl(s3, new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }), { expiresIn: 3600 });
  }
  async completeMultipart(key: string, uploadId: string, parts: { PartNumber: number; ETag: string }[]) {
    const { s3, Bucket } = this.need();
    await s3.send(new CompleteMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts } }));
  }
  async abortMultipart(key: string, uploadId: string) { const { s3, Bucket } = this.need(); await s3.send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId })); }
  async head(key: string) { const { s3, Bucket } = this.need(); return s3.send(new HeadObjectCommand({ Bucket, Key: key })); }
  async readStart(key: string, bytes = 64) {
    const { s3, Bucket } = this.need();
    const r = await s3.send(new GetObjectCommand({ Bucket, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async stream(key: string) { const { s3, Bucket } = this.need(); const r = await s3.send(new GetObjectCommand({ Bucket, Key: key })); return r.Body as NodeJS.ReadableStream; }
  async putFile(key: string, body: Buffer, contentType: string) { const { s3, Bucket } = this.need(); await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType })); }
  async delete(key: string) { const { s3, Bucket } = this.need(); await s3.send(new DeleteObjectCommand({ Bucket, Key: key })); }
}

// Allowed upload types and limits. The worker confirms the file's real type from its first bytes before it is served.
export const MEDIA_RULES: Record<string, { kind: 'image' | 'video' | 'audio' | 'document'; max: number }> = {
  'image/jpeg': { kind: 'image', max: 25e6 }, 'image/png': { kind: 'image', max: 25e6 }, 'image/webp': { kind: 'image', max: 25e6 }, 'image/heic': { kind: 'image', max: 25e6 },
  'video/mp4': { kind: 'video', max: 2e9 }, 'video/quicktime': { kind: 'video', max: 2e9 }, 'video/webm': { kind: 'video', max: 2e9 },
  'audio/mpeg': { kind: 'audio', max: 200e6 }, 'audio/mp4': { kind: 'audio', max: 200e6 }, 'audio/x-m4a': { kind: 'audio', max: 200e6 }, 'audio/wav': { kind: 'audio', max: 300e6 },
  'application/pdf': { kind: 'document', max: 50e6 },
};

export function sniffMatches(mime: string, b: Buffer): boolean {
  const hex = b.subarray(0, 16).toString('hex');
  const ascii = b.subarray(0, 16).toString('latin1');
  switch (mime) {
    case 'image/jpeg': return hex.startsWith('ffd8ff');
    case 'image/png': return hex.startsWith('89504e470d0a1a0a');
    case 'image/webp': return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
    case 'image/heic': return ascii.slice(4, 8) === 'ftyp' && /heic|heix|mif1|msf1/.test(ascii.slice(8, 12));
    case 'video/mp4': case 'video/quicktime': case 'audio/mp4': case 'audio/x-m4a': return ascii.slice(4, 8) === 'ftyp';
    case 'video/webm': return hex.startsWith('1a45dfa3');
    case 'audio/mpeg': return ascii.startsWith('ID3') || hex.startsWith('fffb') || hex.startsWith('fff3') || hex.startsWith('fff2');
    case 'audio/wav': return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WAVE';
    case 'application/pdf': return ascii.startsWith('%PDF-');
    default: return false;
  }
}
