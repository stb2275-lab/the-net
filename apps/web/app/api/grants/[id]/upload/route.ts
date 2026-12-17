import { NextResponse } from 'next/server';
import { callApi, back } from '../../_lib';
// Uploads a file into a grant project's document vault. The API checks the type, signature and encoding and records a SHA-256 hash.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const f = await req.formData(); const file = f.get('file'); const did = String(f.get('did') ?? '');
  const to = `/portal/grants?id=${id}&tab=vault`;
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f-]{36}$/.test(did)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!(file instanceof File) || !file.size) return NextResponse.redirect(back(req, to, { err: 'Choose a file.' }), 303);
  if (file.size > 5 * 1024 * 1024) return NextResponse.redirect(back(req, to, { err: 'Files up to 5 MB can be uploaded.' }), 303);
  const r = await callApi(`/v1/grants/projects/${id}/documents/${did}/file`, { method: 'POST', body: { filename: file.name, base64: Buffer.from(await file.arrayBuffer()).toString('base64') } });
  if (!r) return NextResponse.redirect(new URL('/login', req.url), 303);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.redirect(back(req, to, { err: j.message ?? 'The file could not be uploaded.' }), 303);
  return NextResponse.redirect(back(req, to, { ok: '1' }), 303);
}
