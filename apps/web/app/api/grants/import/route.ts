import { NextResponse } from 'next/server';
import { callApi, back } from '../_lib';
// CSV import of grant opportunities: Preview reports what would be added; Import adds the rows. The same file is chosen for both.
export async function POST(req: Request) {
  const f = await req.formData(); const file = f.get('file'); const confirm = f.get('confirm') === '1';
  if (!(file instanceof File) || !file.size) return NextResponse.redirect(back(req, '/portal/grants', { err: 'Choose a CSV file.' }), 303);
  if (file.size > 5 * 1024 * 1024) return NextResponse.redirect(back(req, '/portal/grants', { err: 'Import files up to 5 MB.' }), 303);
  const r = await callApi('/v1/grants/leads/import', { method: 'POST', body: { businessId: String(f.get('businessId') ?? ''), csv: await file.text(), fundingType: String(f.get('fundingType') || 'Other financial assistance'), confirm } });
  if (!r) return NextResponse.redirect(new URL('/login', req.url), 303);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.redirect(back(req, '/portal/grants', { err: j.message ?? 'The file could not be imported.' }), 303);
  const layout = j.layout === 'california' ? 'California dataset layout. ' : '';
  const imp = j.preview
    ? `Preview of ${file.name}: ${layout}${j.valid} opportunities can be imported, ${j.invalid} rows lack required fields and ${j.excluded} records are not grants. ${j.rows.slice(0, 8).map((x: any) => x.title).join('; ')}${j.valid > 8 ? ' and more' : ''}. Choose the same file and press Import to add them.`
    : `Imported ${file.name}: ${layout}${j.added} opportunities added, ${j.duplicates} already saved, ${j.invalid} rows left out for missing fields and ${j.excluded} records that are not grants.`;
  return NextResponse.redirect(back(req, '/portal/grants', { imp }), 303);
}
