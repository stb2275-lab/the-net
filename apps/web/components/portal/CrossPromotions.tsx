import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Hidden, Tag } from '@/components/portal/Kit';
import { CopyLink } from '@/components/portal/CopyLink';

// RR-139 (C21-0156, C21-0154): cross-promotion requests between member businesses, on the CRM Social tab. Nothing is posted for anyone.
type X = { canManage: boolean; partners: { businessId: string; name: string }[];
  incoming: { id: string; from: string; campaign: string; goal: string | null; startsOn: string | null; endsOn: string | null; status: string; statusLabel: string; link?: string; post?: string }[];
  outgoing: { campaignId: string; campaign: string; partners: { requestId: string; business: string | null; status: string; statusLabel: string; sentAt: string; answeredAt: string | null }[] }[] };
const d = (s: string | null) => (s ? dateParts(s + 'T12:00:00').full : null);

export async function CrossPromotions({ bizId, back }: { bizId: string; back: string }) {
  const r = await api<X>(`/v1/cross-promotions?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const x = r.data;
  return (
    <>
      <div className="panel" data-testid="crosspromo-incoming"><h2>Cross-promotion requests</h2>
        <p className="small muted">Member businesses asking you to share their campaign on your channels. Accept to get their link and a ready post; you share it yourself.</p>
        {x.incoming.length ? x.incoming.map(q => <div key={q.id} data-testid="crosspromo-request" style={{ borderTop: '1px solid #eee', padding: '8px 0' }}>
          <div><b>{q.from}</b>: {q.campaign} <Tag gold={q.status === 'accepted'}>{q.statusLabel}</Tag></div>
          {q.goal ? <div className="small">{q.goal}</div> : null}
          {q.startsOn || q.endsOn ? <div className="small muted">Runs {d(q.startsOn) ?? 'now'} to {d(q.endsOn) ?? 'open end'}</div> : null}
          {q.status === 'requested' && x.canManage ? <div className="btns">
            <Act path={`/v1/cross-promotions/${q.id}/answer`} back={back} inline><Hidden name="accept:b" value="true" /><Btn>Accept</Btn></Act>
            <Act path={`/v1/cross-promotions/${q.id}/answer`} back={back} inline><Hidden name="accept:b" value="false" /><Btn kind="quiet">Decline</Btn></Act></div> : null}
          {q.link ? <div className="small" style={{ marginTop: 6 }}><code>{q.link}</code> <CopyLink text={q.post ?? q.link} label="Copy a post" /></div> : null}
        </div>) : <p className="muted">No cross-promotion requests.</p>}
      </div>
      {x.canManage ? <div className="panel" data-testid="crosspromo-send"><h2>Ask partners to cross-promote a campaign</h2>
        {x.outgoing.length ? <Act path="/v1/cross-promotions/send" back={back}><Hidden name="businessId" value={bizId} />
          <label className="fld"><span>Campaign</span><select name="campaignId" required>{x.outgoing.map(c => <option key={c.campaignId} value={c.campaignId}>{c.campaign}</option>)}</select></label>
          <label className="fld"><span>Goal (up to 300 characters)</span><textarea name="goal" maxLength={300} rows={2} /></label>
          <fieldset className="fld"><legend>Partner businesses in good standing</legend><div style={{ maxHeight: 220, overflowY: 'auto' }}>
            {x.partners.map(p => <label key={p.businessId} className="check" style={{ display: 'block' }}><input type="checkbox" name="partnerIds:a" value={p.businessId} /> {p.name}</label>)}</div></fieldset>
          <p className="small muted">Each partner gets your campaign name, goal, dates and your link tagged with their name, and answers Accept or Decline. Partners who already have your request, or accepted it, are skipped.</p>
          <Btn>Send to partners</Btn></Act> : <p className="muted">Create a campaign first.</p>}
        {x.outgoing.filter(c => c.partners.length).map(c => <div key={c.campaignId} data-testid="crosspromo-campaign" style={{ marginTop: 10 }}><b>{c.campaign}</b>
          <ul className="small">{c.partners.map(p => <li key={p.requestId}>{p.business}: {p.statusLabel}</li>)}</ul></div>)}
      </div> : null}
    </>
  );
}
