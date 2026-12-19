import Link from 'next/link';
import { api } from '@/lib/api';
import { Act, Btn } from '@/components/portal/Kit';

// RR-218 (V30 0054): say by hand which member business a contact belongs to. Nothing is matched by name or email.
export async function MemberLink({ bizId, contact, q }: { bizId: string; contact: { id: string; linkedBusinessId: string | null; linkedUserId: string | null; manualMemberLink: boolean }; q?: string }) {
  const back = `/portal/crm?contact=${contact.id}`;
  const path = `/v1/crm/${bizId}/contacts/${contact.id}/member-link`;
  if (contact.linkedBusinessId) {
    const [b, can] = await Promise.all([api<{ business: { id: string; name: string; slug: string } }>(`/v1/businesses/${contact.linkedBusinessId}`), api<{ manage: boolean }>('/v1/spotlight/features/can')]);
    const biz = b.ok ? b.data.business : null;
    return (
      <div className="panel" data-testid="contact-member-link"><h3>Member business</h3>
        <p className="small">This contact is with {biz ? <Link href={`/m/${biz.slug}`}>{biz.name}</Link> : 'a member business that is not listed right now'}.{contact.manualMemberLink ? ' Your team linked it by hand.' : ' THE NET linked it.'}</p>
        <div className="btns">
          {contact.manualMemberLink && !contact.linkedUserId ? <Act path={path} method="PUT" back={back} ok="memberUnlinked" inline><input type="hidden" name="memberBusinessId:j" value="null" /><Btn kind="quiet">Remove this link</Btn></Act> : null}
          {can.ok && can.data.manage && biz ? <Link className="btn btn-line" data-testid="contact-start-spotlight" href={`/portal/admin?tab=spotlight&business=${biz.id}&crmBiz=${bizId}&crmContact=${contact.id}`}>Start a Spotlight for {biz.name}</Link> : null}
        </div>
      </div>
    );
  }
  const term = (q ?? '').trim().slice(0, 80);
  const found = term.length >= 2 ? await api<{ businesses: { id: string; name: string; city: string | null }[] }>(`/v1/businesses?q=${encodeURIComponent(term)}&limit=8`) : null;
  const list = found?.ok ? found.data.businesses.filter(x => x.id !== bizId) : [];
  return (
    <div className="panel" data-testid="contact-member-link"><h3>Member business</h3>
      <p className="small muted">If this person runs or works for a member business, link the contact to it. THE NET never guesses this from a name or email.</p>
      <form method="get" action="/portal/crm" className="row"><input type="hidden" name="contact" value={contact.id} /><label className="fld" style={{ flex: 1 }}><span>Find the member business</span><input name="mlq" defaultValue={term} maxLength={80} /></label><Btn kind="quiet">Find</Btn></form>
      {term.length >= 2 && !list.length ? <p className="small">No member business matches that name.</p> : null}
      {list.map(x => <div key={x.id} className="row small" data-testid="member-link-option"><span style={{ flex: 1 }}>{x.name}{x.city ? `, ${x.city}` : ''}</span>
        <Act path={path} method="PUT" back={back} ok="memberLinked" inline><input type="hidden" name="memberBusinessId" value={x.id} /><Btn kind="line">Link</Btn></Act></div>)}
    </div>
  );
}
