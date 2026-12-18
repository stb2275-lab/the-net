import { NextResponse } from 'next/server';
import { callApi } from '../../../grants/_lib';
// RR-114: downloads one CRM appointment as a calendar file (America/Chicago time) with the member's own session.
const ID = /^[0-9a-f-]{36}$/;
export async function GET(req: Request, { params }: { params: Promise<{ biz: string; id: string }> }) {
  const { biz, id } = await params;
  if (!ID.test(biz) || !ID.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const r = await callApi(`/v1/crm/${biz}/appointments/${id}/ics`);
  if (!r) return NextResponse.redirect(new URL('/login', req.url));
  if (!r.ok) return NextResponse.redirect(new URL(`/portal/crm?tab=appointments&err=${encodeURIComponent('The appointment could not be found.')}`, req.url));
  return new NextResponse(r.body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': r.headers.get('content-disposition') ?? 'attachment; filename="appointment.ics"' } });
}
