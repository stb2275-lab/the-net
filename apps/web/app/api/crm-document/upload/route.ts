import { NextResponse } from 'next/server';
import { callApi, back } from '../../grants/_lib';
// Uploads a document to a CRM contact (and optionally one of its deals). The API checks the type, signature and size and records a SHA-256 hash.
const ID = /^[0-9a-f-]{36}$/;
export async function POST(req: Request) {
  const f = await req.formData(); const file = f.get('file');
  const biz = String(f.get('businessId') ?? ''); const contactId = String(f.get('contactId') ?? ''); const opp = String(f.get('opportunityId') ?? ''); const title = String(f.get('title') ?? '').trim();
  if (!ID.test(biz) || !ID.test(contactId) || (opp && !ID.test(opp))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const to = `/portal/crm?contact=${contactId}`;
  if (!(file instanceof File) || !file.size) return NextResponse.redirect(back(req, to, { err: 'Choose a file.' }), 303);
  if (file.size > 5 * 1024 * 1024) return NextResponse.redirect(back(req, to, { err: 'Files up to 5 MB can be uploaded.' }), 303);
  const r = await callApi(`/v1/crm/${biz}/documents`, { method: 'POST', body: { contactId, ...(opp ? { opportunityId: opp } : {}), ...(title ? { title } : {}), filename: file.name,
    base64: Buffer.from(await file.arrayBuffer()).toString('base64') } });
  if (!r) return NextResponse.redirect(new URL('/login', req.url), 303);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.redirect(back(req, to, { err: j.message ?? 'The file could not be uploaded.' }), 303);
  return NextResponse.redirect(back(req, to, { ok: '1' }), 303);
}
