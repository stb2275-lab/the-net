import Link from 'next/link';
import { api } from '@/lib/api';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Tag } from './Kit';
import { dateParts } from '@/lib/format';

// Click test P2-W01: testimonials customers sent, waiting for THE NET to approve them before they show on the member page.
type T = { id: string; business: string; slug: string; name: string; relationship: string | null; materialConnection: string | null; body: string; receivedAt: string | null; createdAt: string; viaLink: boolean; canReview: boolean };
export async function TestimonialReview({ back }: { back: string }) {
  const r = await api<{ testimonials: T[] }>('/v1/pages/testimonials/pending');
  if (!r.ok) return <ApiNotice error={r} />;
  return <div data-testid="testimonial-review">
    <p className="muted">Testimonials customers sent for a member business. Nothing shows on the member page until it is approved here. Check that it reads like a real customer and that any connection to the business is stated.</p>
    {r.data.testimonials.length ? r.data.testimonials.map(x => <div key={x.id} className="panel" data-testid="testimonial-pending">
      <div className="row"><b><Link href={`/m/${x.slug}`}>{x.business}</Link></b>{x.viaLink ? <Tag>Sent through the member's link</Tag> : <Tag>Added by the member</Tag>}</div>
      <p style={{ whiteSpace: 'pre-wrap' }}>{x.body}</p>
      <p className="small">From {x.name}{x.relationship ? `, ${x.relationship}` : ''}. Received {x.receivedAt ? dateParts(x.receivedAt, 'UTC').long : dateParts(x.createdAt).long}.</p>
      {x.materialConnection ? <p className="small">Connection to the business: {x.materialConnection}</p> : <p className="small muted">No connection to the business stated.</p>}
      {x.canReview ? <div className="btns">
        <Act path={`/v1/pages/testimonials/${x.id}/review`} back={back} inline ok="testimonialApproved"><input type="hidden" name="decision" value="approved" /><Btn>Approve</Btn></Act>
        <Act path={`/v1/pages/testimonials/${x.id}/review`} back={back} inline ok="testimonialRejected"><input type="hidden" name="decision" value="rejected" /><Field label="Reason (kept in the audit log)" name="note" /><Btn kind="line">Do not approve</Btn></Act>
      </div> : <p className="small muted">This is your own business, so someone else reviews it.</p>}
    </div>) : <Empty title="No testimonials waiting">New testimonials show here when customers send them.</Empty>}
  </div>;
}
