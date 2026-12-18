import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { PageHead } from '@/components/Bits';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Contact THE NET', 'Questions about membership, events, sponsorship or a Spotlight feature come straight to the membership office.', '/contact');
const TOPICS: [string, string][] = [['membership', 'Membership'], ['events', 'Events'], ['sponsorship', 'Sponsorship'], ['spotlight', 'Spotlight and interviews'], ['media', 'Media'], ['support', 'Member support'], ['other', 'Something else']];

async function send(form: FormData) {
  'use server';
  const v = (k: string) => { const x = String(form.get(k) ?? '').trim(); return x || undefined; };
  const r = await api<{ id: string }>('/v1/ecosystem/contact', { method: 'POST', auth: false, body: {
    name: v('name'), email: v('email'), phone: v('phone'), businessName: v('businessName'), topic: v('topic'), message: v('message'),
    consentReply: form.get('consentReply') === 'on', website: String(form.get('website') ?? '') } });
  redirect(r.ok ? '/contact?sent=1' : `/contact?err=${encodeURIComponent(r.message ?? 'Please check each field and try again.')}`);
}

export default async function Contact({ searchParams }: { searchParams: Promise<{ sent?: string; err?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <PageHead eyebrow="The membership office" title="Speak with THE NET" lede="Questions about membership, events, sponsorship or a Spotlight feature come straight to the membership office. A member of staff replies personally." />
      <section className="section">
        <div className="wrap grid g2" style={{ alignItems: 'start' }}>
          {sp.sent ? (
            <div className="panel contact-done" role="status"><h2>Thank you</h2><p>Your message is with the membership office. A member of staff will reply to the email address you gave.</p></div>
          ) : (
            <form action={send} className="panel contact-form">
              {sp.err ? <div className="flash bad" role="alert">{sp.err}</div> : null}
              <div className="grid g2">
                <label className="fld"><span>Your name</span><input name="name" required minLength={2} maxLength={120} autoComplete="name" /></label>
                <label className="fld"><span>Email</span><input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
                <label className="fld"><span>Phone (optional)</span><input name="phone" maxLength={40} autoComplete="tel" /></label>
                <label className="fld"><span>Business (optional)</span><input name="businessName" maxLength={160} autoComplete="organization" /></label>
              </div>
              <label className="fld"><span>Topic</span><select name="topic" required defaultValue="membership">{TOPICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="fld"><span>Message</span><textarea name="message" rows={6} required minLength={10} maxLength={4000} /></label>
              <label className="hp" aria-hidden="true">Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label>
              <label className="small chk"><input type="checkbox" name="consentReply" required /> THE NET may reply to me about this message.</label>
              <button className="btn btn-gold" style={{ marginTop: 14 }}>Send to the membership office</button>
            </form>
          )}
          <div className="panel dark-panel">
            <div className="eyebrow">TheNetDFW.com</div>
            <h3>Joining THE NET</h3>
            <p>Membership is by application. If you already know you would like to join, the application takes about ten minutes and is reviewed by the membership office.</p>
            <a className="btn btn-line" href="/join">Apply for membership</a>
            <h3 style={{ marginTop: 28 }}>Members</h3>
            <p>Members can reach staff and one another through Messages in the member portal.</p>
            <a className="btn btn-quiet" href="/portal/messages">Open Messages</a>
          </div>
        </div>
      </section>
    </>
  );
}
