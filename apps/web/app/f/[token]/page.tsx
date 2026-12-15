import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { PageHead } from '@/components/Bits';

export const metadata = { title: 'Contact form', robots: { index: false } };
type F = { name: string; kind: string; business: string; fields: { key: string; label: string; type: string; required: boolean; options?: string[] }[]; consentText: string | null };
const ok = (t: string) => /^[A-Za-z0-9_-]{16,40}$/.test(t);

async function submit(form: FormData) {
  'use server';
  const token = String(form.get('_token') ?? '');
  if (!ok(token)) redirect('/');
  const answers: Record<string, string | boolean> = {};
  for (const [k, v] of form.entries()) { if (k.startsWith('a_') && typeof v === 'string') answers[k.slice(2)] = k.endsWith('__cb') ? true : v.trim(); }
  for (const k of Object.keys(answers)) if (k.endsWith('__cb')) { answers[k.slice(0, -4)] = true; delete answers[k]; }
  const r = await api(`/v1/crm-public/forms/${token}`, { method: 'POST', auth: false, body: { answers, consent: form.get('consent') === 'on', website: String(form.get('website') ?? '') } });
  redirect(r.ok ? `/f/${token}?sent=1` : `/f/${token}?err=${encodeURIComponent(r.message ?? 'Please check the form and try again.')}`);
}

export default async function PublicForm({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ sent?: string; err?: string }> }) {
  const { token } = await params; const sp = await searchParams;
  const r = ok(token) ? await api<F>(`/v1/crm-public/forms/${token}`, { auth: false }) : null;
  if (!r || !r.ok) return <PageHead eyebrow="THE NET" title="This form is not available" lede="It may have been closed by the business." />;
  const f = r.data;
  return (
    <>
      <PageHead eyebrow={f.business} title={f.name} />
      <section className="section"><div className="wrap" style={{ maxWidth: 680 }}>
        {sp.sent ? <div className="panel" role="status"><h2>Thank you</h2><p>{f.business} has your details.</p></div> : (
          <form action={submit} className="panel contact-form">
            {sp.err ? <div className="flash bad" role="alert">{sp.err}</div> : null}
            <input type="hidden" name="_token" value={token} />
            {f.fields.map(x => (
              <label key={x.key} className={x.type === 'checkbox' ? 'small chk' : 'fld'}>
                {x.type === 'checkbox' ? <><input type="checkbox" name={`a_${x.key}__cb`} required={x.required} /> {x.label}</> : <><span>{x.label}{x.required ? '' : ' (optional)'}</span>
                  {x.type === 'textarea' ? <textarea name={`a_${x.key}`} required={x.required} rows={4} maxLength={2000} />
                    : x.type === 'select' ? <select name={`a_${x.key}`} required={x.required}><option value="">Choose</option>{(x.options ?? []).map(o => <option key={o}>{o}</option>)}</select>
                    : <input name={`a_${x.key}`} required={x.required} maxLength={2000} type={x.type === 'phone' ? 'tel' : x.type === 'email' ? 'email' : x.type === 'date' ? 'date' : 'text'} />}</>}
              </label>))}
            <label className="hp" aria-hidden="true">Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label>
            <label className="small chk"><input type="checkbox" name="consent" required /> {f.consentText ?? `${f.business} may contact me about this request.`}</label>
            <button className="btn btn-gold" style={{ marginTop: 14 }}>Send</button>
          </form>)}
      </div></section>
    </>
  );
}
