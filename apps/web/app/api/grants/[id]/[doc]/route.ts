import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
// Downloads the grant package or readiness report in Word or PDF with the member's own session.
export async function GET(req: Request, { params }: { params: Promise<{ id: string; doc: string }> }) {
  const { id, doc } = await params;
  const format = new URL(req.url).searchParams.get('format') === 'pdf' ? 'pdf' : 'docx';
  if (!/^[0-9a-f-]{36}$/.test(id) || !['package', 'readiness', 'file', 'vault'].includes(doc)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const token = (await cookies()).get('thenet_session')?.value;
  if (!token) return NextResponse.redirect(new URL('/login', req.url));
  const q = new URL(req.url).searchParams; const rev = q.get('rev') ?? '';
  // A released revision is served exactly as stored, so its SHA-256 checksum matches the manifest.
  const did = q.get('did') ?? '';
  const target = doc === 'vault' ? (/^[0-9a-f-]{36}$/.test(did) ? `${BASE}/v1/grants/projects/${id}/documents/${did}/file` : '') : doc === 'file' ? (/^\d{1,6}$/.test(rev) ? `${BASE}/v1/grants/projects/${id}/package/${rev}/file?name=${encodeURIComponent(q.get('name') ?? '')}` : '')
    : `${BASE}/v1/grants/projects/${id}/${doc}?format=${format}`;
  if (!target) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const r = await fetch(target, { headers: { authorization: `Bearer ${token}`, 'x-thenet-association': ASSOC } });
  if (!r.ok && doc === 'vault') return NextResponse.redirect(new URL(`/portal/grants?id=${id}&tab=vault&err=${encodeURIComponent('The file could not be found.')}`, req.url));
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/grants?id=${id}&tab=release&err=${encodeURIComponent('Release is on hold. Clear the listed items first.')}`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
