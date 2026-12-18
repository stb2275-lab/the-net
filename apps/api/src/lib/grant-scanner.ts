import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';

// Document checks for the grant vault, ported from the Grant Agent V4 package (scanner.mjs): allowed types, size, canonical base64,
// executable content refused, the file signature must match its type, and an operator scanner that fails closed when it is required.
const ALLOWED: Record<string, string> = { pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', rtf: 'application/rtf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  tif: 'image/tiff', tiff: 'image/tiff', gif: 'image/gif', zip: 'application/zip' };
export class DocError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const startsWith = (b: Buffer, sig: number[]) => sig.every((x, i) => b[i] === x);
function signatureOk(ext: string, b: Buffer) {
  if (ext === 'pdf') return b.subarray(0, 5).toString('latin1') === '%PDF-';
  if (['docx', 'xlsx', 'pptx', 'odt', 'ods', 'zip'].includes(ext)) return startsWith(b, [0x50, 0x4b, 0x03, 0x04]);
  if (ext === 'png') return startsWith(b, [0x89, 0x50, 0x4e, 0x47]);
  if (ext === 'jpg' || ext === 'jpeg') return startsWith(b, [0xff, 0xd8, 0xff]);
  if (ext === 'gif') return b.subarray(0, 4).toString('latin1') === 'GIF8';
  if (ext === 'tif' || ext === 'tiff') return startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a]);
  if (ext === 'rtf') return b.subarray(0, 5).toString('latin1') === '{\\rtf';
  // Plain text and CSV: no NUL bytes in the first 8 KB.
  return !b.subarray(0, 8192).includes(0);
}
export function validateAttachment(filename: string, base64: string) {
  const name = String(filename ?? '').trim().slice(0, 140).replace(/[^a-zA-Z0-9_. -]/g, '_'); const ext = (name.split('.').at(-1) ?? '').toLowerCase();
  if (!name.includes('.') || !ALLOWED[ext] || name.startsWith('.') || name.endsWith('.')) throw new DocError(400, 'file_type', 'Use an allowed document, image, spreadsheet or archive file type.');
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) throw new DocError(400, 'file_encoding', 'The file could not be read.');
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new DocError(413, 'file_size', 'Files must be between 1 byte and 5 MB.');
  if (bytes.toString('base64') !== base64) throw new DocError(400, 'file_encoding', 'The file could not be read.');
  if (bytes.subarray(0, 2).toString() === 'MZ' || bytes.subarray(0, 2).toString() === '#!' || startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46]) || startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe]) || startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe]))
    throw new DocError(400, 'file_executable', 'Executable file content is not accepted.');
  if (!signatureOk(ext, bytes)) throw new DocError(400, 'file_signature', 'The file content does not match its type.');
  return { name, ext, bytes, contentType: ALLOWED[ext]!, sha256: createHash('sha256').update(bytes).digest('hex') };
}
// Operator-controlled scanner reads raw bytes on stdin, with no shell and no user arguments. Exit 0 accepts; any other exit, a missing program or a timeout blocks.
export function commandScanner(executable: string | undefined) {
  if (!executable) return null;
  if (!isAbsolute(executable)) throw new Error('GRANT_SCAN_EXECUTABLE must be an absolute path');
  return (bytes: Buffer) => new Promise<boolean>((resolve, reject) => {
    let settled = false; const c = spawn(executable, [], { shell: false, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    const finish = (e: Error | null, v?: boolean) => { if (settled) return; settled = true; clearTimeout(timer); e ? reject(e) : resolve(!!v); };
    const timer = setTimeout(() => { c.kill(); finish(new Error('scan timed out')); }, 15000);
    c.on('error', e => finish(e)); c.on('close', code => finish(null, code === 0)); // A scanner may exit before reading all of the file; its exit code decides, so a closed pipe (EPIPE) is not an error.
    c.stdin.on('error', (e: NodeJS.ErrnoException) => { if (e.code !== 'EPIPE') finish(e); }); c.stdin.end(bytes);
  });
}
export async function scanAttachment(bytes: Buffer, env: NodeJS.ProcessEnv = process.env) {
  const required = env.GRANT_SCAN_REQUIRED === 'true'; let scanner: ((b: Buffer) => Promise<boolean>) | null = null;
  try { scanner = commandScanner(env.GRANT_SCAN_EXECUTABLE); } catch { throw new DocError(503, 'scanner_unavailable', 'The document scanner is not set up correctly. The file was not saved.'); }
  if (!scanner) { if (required) throw new DocError(503, 'scanner_unavailable', 'A document scanner is required and is not available. The file was not saved.'); return false; }
  let ok: boolean; try { ok = await scanner(bytes); } catch { throw new DocError(503, 'scanner_unavailable', 'The document scanner is unavailable. The file was not saved.'); }
  if (!ok) throw new DocError(422, 'scanner_rejected', 'The document scanner rejected this file.');
  return true;
}
