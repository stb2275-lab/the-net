'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { api, errorText } from './api';
import { OK_MSGS } from './okmsg';

// One form handler for portal pages. Hidden fields name the API call; other fields become the JSON body.
// Field suffixes (a name like list[0].field builds a list of objects): :n number, :c dollars to cents, :b checkbox, :a comma list, :dt local date and time (Central), :j JSON.
const TZ = 'America/Chicago';
function centralToIso(local: string) {
  const guess = new Date(local + 'Z');
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const g = (t: string) => Number(parts.find(p => p.type === t)?.value);
  const asCentral = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
  return new Date(guess.getTime() + (guess.getTime() - asCentral)).toISOString();
}
export async function formAction(form: FormData) {
  const path = String(form.get('_path') ?? '');
  const method = String(form.get('_method') ?? 'POST');
  const back = String(form.get('_back') ?? '/portal');
  const next = String(form.get('_next') ?? '');
  if (!path.startsWith('/v1/') || !back.startsWith('/')) redirect('/portal');
  const body: Record<string, unknown> = {};
  const checkboxes = new Set(String(form.get('_bools') ?? '').split(',').filter(Boolean));
  for (const k of checkboxes) body[k] = false;
  for (const [raw, v] of form.entries()) {
    if (raw.startsWith('_') || typeof v !== 'string') continue;
    const [k, kind] = raw.split(':') as [string, string | undefined];
    const s = v.trim();
    if (kind === 'b') {
      const on = v === 'on' || v === 'true';
      if (k.includes('.')) { const [o, sub] = k.split('.') as [string, string]; body[o] = { ...((body[o] ?? {}) as Record<string, unknown>), [sub]: on }; } else body[k] = on;
      continue;
    }
    if (s === '') continue;
    // RR-179: a list of objects, such as credentials[0].label. Empty rows are dropped after the loop.
    const li = /^(\w+)\[(\d+)\]\.(\w+)$/.exec(k);
    if (li) { const [, o, i, sub] = li as unknown as [string, string, string, string]; const arr = (Array.isArray(body[o]) ? body[o] : []) as Record<string, unknown>[];
      arr[Number(i)] = { ...(arr[Number(i)] ?? {}), [sub]: s }; body[o] = arr; continue; }
    if (k.includes('.')) { const [o, sub] = k.split('.') as [string, string]; const obj = (body[o] ?? {}) as Record<string, unknown>;
      obj[sub] = kind === 'n' ? Number(s) : kind === 'a' ? [...(Array.isArray(obj[sub]) ? obj[sub] as string[] : []), ...s.split(',').map(x => x.trim()).filter(Boolean)] : s; body[o] = obj; continue; }
    if (kind === 'n') body[k] = Number(s);
    else if (kind === 'c') body[k] = Math.round(Number(s.replace(/[$,]/g, '')) * 100);
    else if (kind === 'a') body[k] = [...(Array.isArray(body[k]) ? body[k] as string[] : []), ...s.split(',').map(x => x.trim()).filter(Boolean)];
    else if (kind === 'dt') body[k] = [...(Array.isArray(body[k]) ? body[k] as string[] : []), centralToIso(s)];
    else if (kind === 'j') body[k] = JSON.parse(s);
    else body[k] = s;
  }
  for (const [k, v] of Object.entries(body)) if (Array.isArray(v) && v.some(x => x === undefined || (x && typeof x === 'object'))) body[k] = v.filter(x => x && typeof x === 'object');
  // A single date-time field is sent as one value unless the field name ends in s (a list of proposed times).
  for (const [raw] of form.entries()) { const [k, kind] = raw.split(':'); if (kind === 'dt' && k && !k.endsWith('s') && Array.isArray(body[k])) body[k] = (body[k] as string[])[0]; }
  // A path may name a form field in braces, such as /v1/x/{userId}; the value moves from the body into the path.
  const target = path.replace(/\{(\w+)\}/g, (_m, k: string) => { const v = body[k]; delete body[k]; return encodeURIComponent(String(v ?? '')); });
  const r = await api<any>(target, { method, body: method === 'GET' || method === 'DELETE' ? undefined : body });
  revalidatePath(back.split('?')[0]!);
  const sep = back.includes('?') ? '&' : '?';
  // Click test W-08: never show a bare error code. An API error with no sentence gets a plain one that still names what failed.
  if (!r.ok) redirect(`${back}${sep}err=${encodeURIComponent(errorText(r) ?? plainError(r.error))}`);
  const dest = next ? next.replace('{id}', String(r.data?.id ?? r.data?.workflow?.id ?? r.data?.call?.id ?? r.data?.runId ?? r.data?.contactId ?? '')) : back;
  const okKey = String(form.get('_ok') ?? '');
  let okQ = 'ok=1';
  const msg = OK_MSGS[okKey === 'publish' || okKey === 'publishMember' ? (r.data?.status === 'pending_approval' ? 'submitted' : okKey === 'publish' ? 'published' : 'publishedMember') : okKey];
  if (msg) okQ += `&okm=${okKey === 'publish' || okKey === 'publishMember' ? (r.data?.status === 'pending_approval' ? 'submitted' : okKey === 'publish' ? 'published' : 'publishedMember') : okKey}&okv=${msg.fields.map(f => Number(r.data?.[f] ?? 0)).join(',')}`;
  redirect(`${dest}${dest.includes('?') ? '&' : '?'}${okQ}`);
}

function plainError(code: string) {
  const words = code.replace(/_/g, ' ').trim();
  return words ? `That did not go through (${words}). Check what you entered and try again.` : 'That did not go through. Check what you entered and try again.';
}
