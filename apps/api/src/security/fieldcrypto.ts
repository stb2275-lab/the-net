import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
// AES-256-GCM for sensitive columns (MFA secrets, OAuth tokens). Format: v1.<iv>.<tag>.<ciphertext>, base64url parts.
export class FieldCrypto {
  private key: Buffer;
  constructor(hexKey: string) { this.key = Buffer.from(hexKey, 'hex'); if (this.key.length !== 32) throw new Error('key must be 32 bytes'); }
  encrypt(plain: string, aad = '') {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv); c.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
  }
  decrypt(blob: string, aad = '') {
    const [v, iv, tag, ct] = blob.split('.');
    if (v !== 'v1' || !iv || !tag || !ct) throw new Error('unrecognized ciphertext');
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url')); d.setAAD(Buffer.from(aad));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  }
}
