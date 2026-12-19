import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title, Stat } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

type Inq = { id: string; kind: string; status: string; message: string; preferredAt: string | null; quantity: number | null; sellerReply: string | null; createdAt: string;
  listing: { id: string; name: string; kind: string }; seller: { businessId: string; name: string }; from: { userId: string; name: string; businessId: string | null; business: string | null } };

export default async function Inquiries({ searchParams }: { searchParams: Promise<Awaited<SP> & { listing?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/inquiries');
  if (sp.listing) return <NewInquiry listingId={sp.listing} bizId={biz?.id ?? null} sp={sp} />;
  const tab = sp.tab ?? (biz ? 'received' : 'sent');
  const back = `/portal/inquiries?tab=${tab}`;
  const r = await api<{ sent: Inq[]; received: Inq[] | null }>(`/v1/ecosystem/inquiries${biz ? `?businessId=${biz.id}` : ''}`);
  if (!r.ok) return <><Title>Inquiries and bookings</Title><ApiNotice error={r} /></>;
  const recv = r.data.received ?? [];
  return (
    <>
      <Title sub="Questions and booking requests sent through member storefronts. Requests need the sender's consent, and bookings are for services at a future time. Each new request adds a reply task to your CRM, closed when you answer.">Inquiries and bookings</Title>
      <Flash sp={sp} />
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <Stat n={recv.filter(x => x.status === 'new').length} label="New for my business" gold />
        <Stat n={recv.filter(x => x.status === 'booked').length} label="Bookings confirmed" />
        <Stat n={r.data.sent.length} label="Sent by me" />
        <Stat n={r.data.sent.filter(x => ['replied', 'booked'].includes(x.status)).length} label="Answered" gold />
      </div>
      <Tabs base="/portal/inquiries" current={tab} tabs={biz ? [['received', 'For my business'], ['guests', 'From visitors'], ['pages', 'From my pages'], ['sent', 'Sent by me']] : [['sent', 'Sent by me']]} />
      {tab === 'guests' && biz ? <GuestInquiries bizId={biz.id} /> : tab === 'pages' && biz ? <PageInquiries bizId={biz.id} /> : tab === 'received' ? (!recv.length ? <Empty title="No inquiries yet" action={{ href: '/portal/storefront', label: 'Open my storefront' }}>Members can ask about or book anything published in your storefront.</Empty>
        : recv.map(q => (
          <div key={q.id} className="panel"><h3>{q.listing.name} <Tag gold>{human(q.status)}</Tag> <Tag>{q.kind === 'booking' ? 'Booking request' : 'Inquiry'}</Tag></h3>
            <div className="small muted">From {q.from.name}{q.from.business ? `, ${q.from.business}` : ''} · {dateParts(q.createdAt).long}{q.preferredAt ? ` · requested for ${dateParts(q.preferredAt).long} ${dateParts(q.preferredAt).time}` : ''}{q.quantity ? ` · quantity ${q.quantity}` : ''}</div>
            <p>{q.message}</p>{q.sellerReply ? <p className="small">Your reply: {q.sellerReply}</p> : null}
            {!['closed', 'withdrawn'].includes(q.status) ? <Act path={`/v1/ecosystem/inquiries/${q.id}`} back={back}>
              <Field label="Reply" name="reply" type="textarea" rows={2} />
              <div className="btns"><button className="btn btn-gold" name="action" value="reply">Send reply</button>
                {q.kind === 'booking' && q.status !== 'booked' ? <button className="btn btn-line" name="action" value="book">Confirm booking</button> : null}
                <button className="btn btn-quiet" name="action" value="decline">Decline</button><button className="btn btn-quiet" name="action" value="close">Close</button>
                {q.from.businessId ? <Link className="btn btn-quiet" href={`/portal/messages?biz=${q.from.businessId}`}>Message</Link> : null}</div>
            </Act> : null}
            {q.from.businessId && q.status !== 'withdrawn' ? <p className="small"><Link data-testid="did-business" href={`/portal/numbers?fromBiz=${q.from.businessId}#report`}>We did business</Link> <span className="muted">Add what this brought in to the Member-to-Member Revenue tally. The deal itself is settled between you and {q.from.business}, not through THE NET.</span></p> : null}
          </div>)))
        : (!r.data.sent.length ? <Empty title="You have not sent any inquiries" action={{ href: '/members', label: 'Browse member storefronts' }} /> : r.data.sent.map(q => (
          <div key={q.id} className="row panel"><div><b>{q.listing.name}</b> · {q.seller.name} <Tag gold>{human(q.status)}</Tag>
            <div className="small muted">{q.kind === 'booking' ? 'Booking request' : 'Inquiry'} · {dateParts(q.createdAt).long}</div>{q.sellerReply ? <p className="small">Reply: {q.sellerReply}</p> : null}
            {biz && q.status !== 'withdrawn' ? <p className="small"><Link data-testid="did-business" href={`/portal/numbers?fromBiz=${q.seller.businessId}#report`}>We did business</Link></p> : null}</div>
            {['new', 'replied'].includes(q.status) ? <Act path={`/v1/ecosystem/inquiries/${q.id}`} back={back}><input type="hidden" name="action" value="withdraw" /><Btn kind="quiet">Withdraw</Btn></Act> : null}</div>)))}
    </>
  );
}

// RR-65: questions from visitors who were not signed in. They become unverified CRM contacts with a reply task; reply from your own email.
async function GuestInquiries({ bizId }: { bizId: string }) {
  const r = await api<{ inquiries: { id: string; name: string; email: string; message: string; createdAt: string; crmContactId: string | null; listing: { id: string; name: string } }[] }>(`/v1/ecosystem/guest-inquiries?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <div data-testid="guest-inquiries">
      <p className="small muted">Visitors who are not signed in can ask about anything public in your storefront. Their name and email are not checked, and they agreed to be contacted about their request only, not to marketing. Each request is added to your CRM with a reply task.</p>
      {r.data.inquiries.length ? r.data.inquiries.map(q => (
        <div key={q.id} className="panel" data-testid="guest-inquiry"><h3>{q.listing.name} <Tag>Not verified</Tag></h3>
          <div className="small muted">From {q.name}, <a href={`mailto:${q.email}`}>{q.email}</a> · {dateParts(q.createdAt).long} {dateParts(q.createdAt).time}</div>
          <p>{q.message}</p>
          {q.crmContactId ? <Link className="small" href={`/portal/crm?q=${encodeURIComponent(q.email)}`}>Open in CRM</Link> : null}
        </div>)) : <Empty title="No questions from visitors yet">Visitors reach you from Ask about this on the Business Exchange.</Empty>}
    </div>);
}

// RR-86: questions asked on my storytelling page, my Spotlight page, or after a scan of my page QR code. Each one is a CRM lead with a reply task.
const PAGE_LABEL = (q: { page: string; via: string; spotlight: string | null; campaign?: string | null }) => q.page === 'sponsor' ? (q.campaign ? `Sponsor campaign: ${q.campaign}` : 'Sponsor page') : q.page === 'spotlight' ? `Spotlight page${q.spotlight ? `: ${q.spotlight}` : ''}` : q.via === 'qr' ? 'Member page QR code' : 'Storytelling page';
async function PageInquiries({ bizId }: { bizId: string }) {
  const r = await api<{ inquiries: { id: string; page: string; via: string; spotlight: string | null; name: string; email: string; message: string; createdAt: string; crmContactId: string | null; signedIn: boolean }[] }>(`/v1/pages/${bizId}/inquiries`);
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <div data-testid="page-inquiries">
      <p className="small muted">Anyone can ask you a question from your storytelling page, your Spotlight page, or after scanning your page QR code. They agreed to be contacted about their question only, not to marketing. Names and emails of visitors who were not signed in are not checked. Each question is added to your CRM with a reply task.</p>
      {r.data.inquiries.length ? r.data.inquiries.map(q => (
        <div key={q.id} className="panel" data-testid="page-inquiry"><h3>{PAGE_LABEL(q)} <Tag>{q.signedIn ? 'Signed in' : 'Not verified'}</Tag></h3>
          <div className="small muted">From {q.name}, <a href={`mailto:${q.email}`}>{q.email}</a> · {dateParts(q.createdAt).long} {dateParts(q.createdAt).time}</div>
          <p>{q.message}</p>
          {q.crmContactId ? <Link className="small" href={`/portal/crm?contact=${q.crmContactId}`}>Open in CRM</Link> : null}
        </div>)) : <Empty title="No questions from your pages yet">Visitors ask from Ask a question on your member page and Spotlight page.</Empty>}
    </div>);
}

async function NewInquiry({ listingId, bizId, sp }: { listingId: string; bizId: string | null; sp: { err?: string; ok?: string } }) {
  const r = await api<{ listing: { id: string; name: string; kind: string; businessName: string; businessId: string; description?: string } }>(`/v1/listings/${listingId}`);
  if (!r.ok) return <><Title>Ask or book</Title><ApiNotice error={r} /></>;
  const l = r.data.listing;
  const bookable = ['service', 'consultation'].includes(l.kind);
  const back = `/portal/inquiries?listing=${listingId}`;
  return (
    <>
      <Title sub={`${l.businessName} · ${human(l.kind)}`}>{l.name}</Title>
      <Flash sp={sp} />
      <Act path={`/v1/ecosystem/listings/${listingId}/inquiries`} back={back} next="/portal/inquiries?tab=sent" className="panel">
        <h2>{bookable ? 'Ask a question or request a booking' : 'Ask a question'}</h2>
        {bizId ? <input type="hidden" name="fromBusinessId" value={bizId} /> : null}
        <div className="grid g3">
          <Pick label="Type" name="kind" required options={bookable ? [['inquiry', 'Question'], ['booking', 'Booking request']] : [['inquiry', 'Question']]} />
          {bookable ? <Field label="Preferred date and time (Central)" name="preferredAt:dt" type="datetime-local" /> : null}
          <Field label="Quantity (optional)" name="quantity:n" type="number" min={1} />
        </div>
        <Field label="Message" name="message" type="textarea" required rows={4} />
        <label className="small chk"><input type="checkbox" name="consent:b" required /> {l.businessName} may contact me about this request.</label>
        <div style={{ marginTop: 12 }}><Btn>Send</Btn></div>
      </Act>
    </>
  );
}
