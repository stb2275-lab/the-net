import Link from 'next/link';
import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Hidden } from './Kit';

// RR-175 (C21-0306): the network office's ready member campaigns. Each shows who is in it now, the message, and Send.
export async function MemberCampaigns({ back }: { back: string }) {
  const r = await api<{ campaigns: any[] }>('/v1/admin/member-campaigns');
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <>
      <div className="panel"><h2>Member campaigns</h2>
        <p className="small muted">Four ready campaigns. Each one finds its members from membership records. Send puts your message in front of each business&apos;s owners and managers as a notice inside THE NET. No email or text is sent. A business gets the same campaign at most once in 30 days. One Send reaches up to 200 businesses, newest members first.</p></div>
      {r.data.campaigns.map(c => (
        <div key={c.key} className="panel" data-testid={`campaign-${c.key}`}>
          <div className="row"><h3 style={{ margin: 0 }}>{c.name}</h3><span className="small muted">{c.total} {c.total === 1 ? 'business' : 'businesses'} now · sent to {c.sentLast30Days} in the last 30 days</span></div>
          <p className="small">{c.who}</p>
          {c.audience.length ? <details><summary>Who is in it</summary>{c.audience.map((a: any) => <div key={a.businessId} className="row" data-testid="campaign-member"><Link href={`/m/${a.slug}`}>{a.name}</Link><span className="small muted">{a.detail}</span></div>)}{c.total > c.audience.length ? <p className="small muted">And {c.total - c.audience.length} more.</p> : null}</details>
            : <p className="small muted">No member business is in this campaign right now.</p>}
          <Act path={`/v1/admin/member-campaigns/${c.key}`} method="PUT" back={back} ok="campaignSaved">
            <Field label="Notice title" name="title" defaultValue={c.title} required />
            <Field label="Message" name="body" type="textarea" rows={3} defaultValue={c.body} required />
            <Field label="Link inside THE NET" name="link" defaultValue={c.link} required />
            <Btn kind="line">Save message</Btn>
          </Act>
          {c.audience.length ? <Act path={`/v1/admin/member-campaigns/${c.key}/send`} back={back} ok="campaignSent"><Hidden name="confirmed:b" value="true" />
            <Btn kind="gold">Send to {Math.min(c.total, 200)} {Math.min(c.total, 200) === 1 ? 'business' : 'businesses'}</Btn></Act> : null}
        </div>))}
    </>
  );
}
