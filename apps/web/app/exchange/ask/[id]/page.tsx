import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api } from '@/lib/api';
import { PageHead } from '@/components/Bits';
import { Act, Field } from '@/components/portal/Kit';
import { ViewBeacon } from '@/components/ViewBeacon';

export const metadata = { title: 'Ask about this', robots: { index: false } };
export const dynamic = 'force-dynamic';

// RR-65: a visitor who is not signed in asks a member business about a public product or service.
export default async function Ask({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const r = await api<{ listing: { id: string; name: string; kind: string; description?: string; businessName: string; businessSlug?: string | null } }>(`/v1/listings/${id}`, { auth: false });
  if (!r.ok) notFound();
  const l = r.data.listing;
  const back = `/exchange/ask/${id}`;
  return (
    <>
      <ViewBeacon kind="listing" listingId={l.id} />
      <PageHead eyebrow="Business Exchange" title={`Ask about ${l.name}`} lede={`Send a question to ${l.businessName}. They reply to you directly.`} />
      <section className="section tight">
        <div className="wrap" style={{ maxWidth: 720 }} data-testid="guest-ask">
          {l.description ? <p className="muted">{l.description}</p> : null}
          {l.businessSlug ? <p className="small"><Link href={`/m/${l.businessSlug}`}>About {l.businessName}</Link></p> : null}
          {sp.ok ? <div className="flash ok" role="status">Your request was sent to {l.businessName}. They may contact you about this request only.</div>
            : (<>
              {sp.err ? <div className="flash bad" role="alert">{sp.err}</div> : null}
              <Act path={`/v1/ecosystem/listings/${id}/guest-inquiries`} back={back} bools={['consent']}>
                <Field label="Your name" name="name" required />
                <Field label="Your email address" name="email" type="email" required />
                <Field label="Your question" name="message" type="textarea" rows={5} required />
                <label className="small chk"><input type="checkbox" name="consent:b" required /> I agree that this business may contact me about this request. This is not consent to marketing messages.</label>
                <button className="btn btn-gold" type="submit">Send my question</button>
              </Act>
              <p className="small muted" style={{ marginTop: 16 }}>Members of THE NET can <Link href={`/portal/inquiries?listing=${id}`}>sign in to ask or book</Link> with their business attached.</p>
            </>)}
        </div>
      </section>
    </>
  );
}
