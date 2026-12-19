import { redirect } from 'next/navigation';
import { api, errorText } from '@/lib/api';
import { PageHead } from '@/components/Bits';

// RR-204: the page a business's customer opens from a testimonial request. One use, 30 days. THE NET reviews every testimonial before it shows.
export const metadata = { title: 'Share a testimonial', robots: { index: false } };
type R = { business: string; state: 'open' | 'used' | 'expired'; expiresAt: string; relationships: string[] };
const ok = (t: string) => /^[A-Za-z0-9_-]{24,64}$/.test(t);
const REL: Record<string, string> = { customer: 'I am a customer', client: 'I am a client', partner: 'We work together as partners', other: 'Something else' };

async function submit(form: FormData) {
  'use server';
  const token = String(form.get('_token') ?? '');
  if (!ok(token)) redirect('/');
  const v = (k: string) => String(form.get(k) ?? '').trim();
  const r = await api(`/v1/testimonial-requests/${token}`, { method: 'POST', auth: false, body: { giverName: v('giverName'), relationship: v('relationship'),
    materialConnection: v('materialConnection') || undefined, body: v('body'), consent: form.get('consent') === 'on' } });
  redirect(r.ok ? `/testimonial/${token}?sent=1` : `/testimonial/${token}?err=${encodeURIComponent(((r as any).error ? errorText(r as any) : (r as any).message) ?? 'Please check the form and try again.')}`);
}

export default async function TestimonialRequest({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ sent?: string; err?: string }> }) {
  const { token } = await params; const sp = await searchParams;
  const r = ok(token) ? await api<R>(`/v1/testimonial-requests/${token}`, { auth: false }) : null;
  if (!r || !r.ok) return <PageHead eyebrow="THE NET" title="This link is not available" lede="Check that you opened the whole link from the email, or ask the business for a new one." />;
  const f = r.data;
  if (sp.sent || f.state === 'used') return (<><PageHead eyebrow={f.business} title="Thank you" lede={`${f.business} will see your words once THE NET has reviewed them.`} /></>);
  if (f.state === 'expired') return <PageHead eyebrow={f.business} title="This link has expired" lede={`Links last 30 days. Ask ${f.business} for a new one.`} />;
  return (
    <>
      <PageHead eyebrow={f.business} title={`Share a few words about ${f.business}`} lede="What you write here can appear on their page on THE NET, with the name you give. THE NET reads every testimonial before it shows." />
      <section className="section"><div className="wrap" style={{ maxWidth: 680 }}>
        <form action={submit} className="panel contact-form" data-testid="testimonial-form">
          {sp.err ? <div className="flash bad" role="alert">{sp.err}</div> : null}
          <input type="hidden" name="_token" value={token} />
          <label className="fld"><span>Your name as it should appear</span><input name="giverName" required maxLength={120} placeholder="For example, Rae C." /></label>
          <label className="fld"><span>How you know them</span><select name="relationship" required><option value="">Choose</option>{f.relationships.map(x => <option key={x} value={x}>{REL[x] ?? x}</option>)}</select></label>
          <label className="fld"><span>If you work together, how (optional for customers)</span><input name="materialConnection" maxLength={300} /></label>
          <label className="fld"><span>Your testimonial</span><textarea name="body" required minLength={10} maxLength={2000} rows={6} /></label>
          <label className="small chk"><input type="checkbox" name="consent" required /> {f.business} and THE NET may show what I wrote, with my name, on {f.business}&apos;s page on THE NET.</label>
          <button className="btn btn-gold" style={{ marginTop: 14 }}>Send my testimonial</button>
        </form>
      </div></section>
    </>
  );
}
