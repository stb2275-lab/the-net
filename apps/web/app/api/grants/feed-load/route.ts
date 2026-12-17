import { NextResponse } from 'next/server';
import { callApi, back } from '../_lib';
// An administrator loads a feed file downloaded from the official source when the server cannot reach it.
export async function POST(req: Request) {
  const f = await req.formData(); const file = f.get('file'); const feed = String(f.get('feed') ?? '');
  if (!(file instanceof File) || !file.size || !/^[a-z0-9-]{1,64}$/.test(feed)) return NextResponse.redirect(back(req, '/portal/grants', { err: 'Choose a feed and a file.' }), 303);
  if (file.size > 21 * 1024 * 1024) return NextResponse.redirect(back(req, '/portal/grants', { err: 'Feed files up to 21 MB can be loaded.' }), 303);
  const r = await callApi(`/v1/grants/feeds/${feed}/load`, { method: 'POST', body: { content: await file.text() } });
  if (!r) return NextResponse.redirect(new URL('/login', req.url), 303);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.redirect(back(req, '/portal/grants', { err: j.message ?? 'The file could not be loaded.' }), 303);
  return NextResponse.redirect(back(req, '/portal/grants', { feed, imp: `Loaded ${j.records} records from ${file.name}; ${j.excluded} were not grants and ${j.invalid} lacked required fields.` }), 303);
}
