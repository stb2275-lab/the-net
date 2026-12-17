import { NextResponse } from 'next/server';
import { callApi } from '../_lib';
// Calendar file of every grant deadline, task, award date and report due date the member can see.
export async function GET(req: Request) {
  const r = await callApi('/v1/grants/calendar.ics');
  if (!r) return NextResponse.redirect(new URL('/login', req.url));
  if (!r.ok) return NextResponse.redirect(new URL('/portal/grants?err=' + encodeURIComponent('The calendar file could not be prepared.'), req.url));
  return new NextResponse(r.body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="grant-dates.ics"' } });
}
