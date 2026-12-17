import { NextResponse } from 'next/server';
const BASE = process.env.THENET_API_URL ?? 'http://localhost:4000';
const ASSOC = process.env.THENET_ASSOCIATION ?? 'the-net';
const H = { 'x-thenet-association': ASSOC };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const okTok = (t: string) => /^[A-Za-z0-9_-]{16}$/.test(t);

// Add to My Site embed. Public fields only, read live from THE NET each time, so a date change or a cancellation shows on every partner site.
// Only the origins the partner listed may frame it (Content-Security-Policy frame-ancestors); with none listed it can only be opened directly.
async function load(token: string) {
  if (!okTok(token)) return null;
  const r = await fetch(`${BASE}/v1/event-partners/embed/${token}`, { headers: H, cache: 'no-store' });
  return r.ok ? (await r.json() as any) : null;
}
function when(e: any) {
  const o: Intl.DateTimeFormatOptions = { timeZone: e.timeZone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
  const t: Intl.DateTimeFormatOptions = { timeZone: e.timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
  return `${new Date(e.startsAt).toLocaleDateString('en-US', o)} · ${new Date(e.startsAt).toLocaleTimeString('en-US', t)}`;
}
function page(d: any, token: string, origin: string, msg?: { ok: boolean; text: string }) {
  const e = d.event;
  const form = e.status !== 'published' ? '' : e.guestsCanRegister
    ? `<form method="post" class="reg"><label>Name<input name="name" required maxlength="120" autocomplete="name"></label><label>Email<input name="email" type="email" required maxlength="254" autocomplete="email"></label><button>${e.full ? 'Join the waitlist' : 'Register'}</button></form>`
    : `<p><a class="btn" href="${origin}/r/${token}" target="_blank" rel="noopener">Register on THE NET</a></p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(e.title)}</title>
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#04140f;background:#f6f1e7}.card{padding:20px;max-width:640px}h1{font-size:1.4rem;margin:.2rem 0}.k{font-size:.8rem;letter-spacing:.08em;text-transform:uppercase;color:#6b5a32}
.notice{background:#fff;border-left:4px solid #8a1c1c;padding:10px 12px;margin:10px 0}.ok{border-left-color:#0b5d3b}.muted{color:#4a5a55;font-size:.9rem}.reg{display:grid;gap:8px;grid-template-columns:1fr 1fr auto;align-items:end}
@media(max-width:520px){.reg{grid-template-columns:1fr}}label{display:grid;font-size:.85rem}input{font:inherit;padding:8px;border:1px solid #b9ae95;border-radius:6px}button,.btn{font:inherit;background:#04140f;color:#f6f1e7;border:0;border-radius:6px;padding:9px 16px;text-decoration:none;display:inline-block;cursor:pointer}a{color:#04140f}</style></head>
<body><div class="card"><div class="k">Event on THE NET · shared by ${esc(d.partner.name)}</div><h1>${esc(e.title)}</h1>
${e.status === 'canceled' ? `<div class="notice" role="alert"><b>This event was canceled.</b> ${esc(e.canceledReason ?? '')}</div>` : ''}
<div>${esc(when(e))}</div><div class="muted">${esc(e.venueName ?? (e.isVirtual ? 'Online' : ''))}${e.address ? ' · ' + esc(e.address) : ''} · Hosted by ${esc(e.host.name)}</div>
${e.status === 'published' ? `<div class="muted">${e.spotsLeft == null ? 'Open registration' : e.full ? 'Full. New registrations join the waitlist.' : `${e.spotsLeft} spots left`}</div>` : ''}
${msg ? `<div class="notice ${msg.ok ? 'ok' : ''}" role="status">${esc(msg.text)}</div>` : ''}${form}
<p class="muted"><a href="${origin}/api/events/${e.id}/ics">Add to calendar</a> · <a href="${origin}/r/${token}" target="_blank" rel="noopener">Event page</a></p></div></body></html>`;
}
function headers(d: any) {
  const anc = (d?.allowedOrigins ?? []).filter((o: string) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(o));
  return { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': `frame-ancestors ${anc.length ? anc.join(' ') : "'none'"}; default-src 'none'; style-src 'unsafe-inline'; form-action 'self'` };
}
const gone = () => new NextResponse('<!doctype html><title>Event not available</title><p>This event is not available here.</p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "frame-ancestors *" } });

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const d = await load(token);
  if (!d) return gone();
  return new NextResponse(page(d, token, (process.env.SITE_URL ?? new URL(req.url).origin)), { headers: headers(d) });
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const d = await load(token);
  if (!d) return gone();
  const f = await req.formData();
  const r = await fetch(`${BASE}/v1/events/${d.event.id}/register-guest`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, cache: 'no-store',
    body: JSON.stringify({ name: String(f.get('name') ?? '').slice(0, 120), email: String(f.get('email') ?? '').slice(0, 254), policyAccepted: true, ref: token }) });
  const j = await r.json().catch(() => ({})) as any;
  const msg = !r.ok ? { ok: false, text: j.message ?? 'Registration did not go through. Please check your details.' }
    : j.alreadyRegistered ? { ok: true, text: 'You are already registered for this event. One seat is held for you.' }
    : j.status === 'waitlisted' ? { ok: true, text: 'The event is full. You are on the waitlist and will be told if a seat opens.' }
    : { ok: true, text: 'You are registered. A confirmation is on its way to your email.' };
  return new NextResponse(page(await load(token) ?? d, token, (process.env.SITE_URL ?? new URL(req.url).origin), msg), { headers: headers(d) });
}
