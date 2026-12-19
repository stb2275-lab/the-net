import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Flash, Hidden, Pick, Tag } from '@/components/portal/Kit';

// B-08 My business card: what the card shows and to whom, the QR link (revocable), and contact exchange requests.
const LEVELS: [string, string][] = [['public', 'Everyone'], ['members', 'Members of THE NET'], ['exchange', 'Only after a contact exchange'], ['hidden', 'Nobody']];
const FIELDS: [string, string][] = [['personName', 'Name and title'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['hours', 'Business hours'], ['website', 'Website']];
const STATUS: Record<string, string> = { requested: 'Waiting', approved: 'Exchanged', declined: 'Declined', withdrawn: 'Withdrawn' };

function View({ title, v }: { title: string; v: any }) {
  const rows: [string, string | null][] = [['Name', v.personName ? `${v.personName}${v.personTitle ? ', ' + v.personTitle : ''}` : null], ['Phone', v.phone], ['Email', v.email], ['Address', v.address], ['Hours', v.hours], ['Website', v.website], ['Services', v.services]];
  return <div className="panel"><h3 style={{ marginTop: 0 }}>{title}</h3><p><b>{v.business}</b></p>
    <dl className="bcard-fields">{rows.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x ?? <span className="muted">Not shown</span>}</dd></div>)}</dl></div>;
}

export default async function CardPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/card');
  if (!biz) return <><Title>Business Card</Title><div className="panel"><p className="muted">Your digital business card belongs to a member business. <Link href="/join">Join THE NET</Link> to get one.</p></div></>;
  const [m, x] = await Promise.all([api<{ card: any; listed: boolean }>(`/v1/cards/mine?businessId=${biz.id}`), api<{ exchanges: any[] }>(`/v1/cards/exchanges?businessId=${biz.id}`)]);
  if (!m.ok) return <><Title>Business Card</Title><ApiNotice error={m} /></>;
  const c = m.data.card; const manage = biz.role === 'owner' || biz.role === 'manager';
  const back = '/portal/card';
  const lv = (k: string) => (c ? c[k === 'personName' ? 'nameLevel' : k + 'Level'] : k === 'personName' || k === 'website' || k === 'hours' ? 'public' : 'hidden');
  return (
    <>
      <Title sub="A card people open from your QR code. You choose which details everyone, members, or only businesses you exchanged contacts with can see." steps={['Choose what each kind of viewer sees.', 'Download or show your QR code.', 'When someone scans it, they get your card and can swap contacts with you.']}>Business Card</Title>
      <Flash sp={sp} />
      {c ? <div className="panel"><h2>Your card link</h2>
        {c.active ? <>{m.data.listed ? <p><Link href={`/c/${c.token}`}>{c.link}</Link></p> : <p className="small">Your card opens once your membership is in good standing.</p>}
          <div className="row" style={{ alignItems: 'center', gap: 16 }}><img src={`/api/card-qr?businessId=${biz.id}`} alt="QR code for your business card" width={150} height={150} />
            <span className="small">Opened {c.scans} {c.scans === 1 ? 'time' : 'times'} since this link was made.<br /><a href={`/api/card-qr?businessId=${biz.id}`} download>Download the QR code</a></span></div></>
          : <p className="small">This link was turned off{c.revokedAt ? ` on ${dateParts(c.revokedAt).long}` : ''}. Nobody can open it. Make a new link to share your card again.</p>}
        {manage ? <div className="btns">{c.active ? <Act path="/v1/cards/mine/link" back={back} inline><Hidden name="businessId" value={biz.id} /><Hidden name="action" value="revoke" /><Btn kind="line">Turn off this link</Btn></Act> : null}
          <Act path="/v1/cards/mine/link" back={back} inline><Hidden name="businessId" value={biz.id} /><Hidden name="action" value="new" /><Btn kind="quiet">Make a new link</Btn></Act></div> : null}
        <p className="small muted">A new link replaces the old one; the old QR code stops working.</p></div> : null}

      {manage ? <Act path="/v1/cards/mine" method="PUT" back={back} bools={['showServices', 'onPage']} className="panel"><h2>{c ? 'What your card shows' : 'Make your business card'}</h2><Hidden name="businessId" value={biz.id} />
        <div className="grid g2"><Field label="Your name" name="personName" defaultValue={c?.personName ?? ''} /><Field label="Your title" name="personTitle" defaultValue={c?.personTitle ?? ''} /></div>
        <div className="grid g2"><Field label="Phone" name="phone" type="tel" defaultValue={c?.phone ?? ''} /><Field label="Email" name="email" type="email" defaultValue={c?.email ?? ''} /></div>
        <div className="grid g2"><Field label="Address" name="address" defaultValue={c?.address ?? ''} /><Field label="Business hours, like Mon to Fri 8 AM to 5 PM" name="hours" defaultValue={c?.hours ?? ''} /></div>
        <p className="small muted">Your services come from your business profile. Your website shows as text on this card only; THE NET does not link visitors away to it.</p>
        <div className="grid g2">{FIELDS.map(([k, l]) => <Pick key={k} label={`Who sees ${l.toLowerCase()}`} name={k === 'personName' ? 'nameLevel' : k + 'Level'} options={LEVELS} defaultValue={lv(k)} required />)}</div>
        <label className="check"><input type="checkbox" name="showServices:b" value="true" defaultChecked={c ? c.showServices : true} /> Show my services</label>
        <label className="check"><input type="checkbox" name="onPage:b" value="true" defaultChecked={c ? c.onPage : true} data-testid="card-on-page" /> Also show these contact details and hours on my THE NET page, to the same people</label>
        <Btn>{c ? 'Save card' : 'Make my card'}</Btn></Act> : <div className="panel"><p className="muted">An owner or manager of your business sets up the card.</p></div>}

      {c ? <><h2>Preview</h2><div className="grid g3"><View title="A guest sees" v={c.preview.guest} /><View title="A member sees" v={c.preview.member} /><View title="After a contact exchange" v={c.preview.exchange} /></div></> : null}

      <div className="panel" id="exchanges"><h2>Contact exchanges</h2>{!x.ok ? <ApiNotice error={x} /> : x.data.exchanges.length ? (
        <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th scope="col">Business</th><th scope="col">Where you met</th><th scope="col">Asked</th><th scope="col">Status</th><th scope="col">Answer</th></tr></thead>
          <tbody>{x.data.exchanges.map(e => <tr key={e.id}><td>{e.other.slug ? <Link href={`/m/${e.other.slug}`}>{e.other.name}</Link> : e.other.name}<br /><span className="small muted">{e.direction === 'incoming' ? 'Asked you' : 'You asked'}</span></td>
            <td>{[e.metAt, e.metOn ? dateParts(String(e.metOn).slice(0, 10) + 'T12:00:00').long : null].filter(Boolean).join(', ')}{e.note ? <><br /><span className="small muted">{e.note}</span></> : null}</td>
            <td>{dateParts(e.createdAt).long}</td><td><Tag gold={e.status === 'approved'}>{STATUS[e.status] ?? e.status}</Tag>{e.savedToCrm ? <span className="small muted"> · saved in CRM</span> : null}</td>
            <td>{e.status === 'requested' && manage ? (e.direction === 'incoming' ? <div className="btns">
              <Act path={`/v1/cards/exchanges/${e.id}`} back={back + '#exchanges'} inline><Hidden name="action" value="approve" /><Btn>Approve</Btn></Act>
              <Act path={`/v1/cards/exchanges/${e.id}`} back={back + '#exchanges'} inline><Hidden name="action" value="decline" /><Btn kind="line">Decline</Btn></Act></div>
              : <Act path={`/v1/cards/exchanges/${e.id}`} back={back + '#exchanges'} inline><Hidden name="action" value="withdraw" /><Btn kind="quiet">Withdraw</Btn></Act>) : null}</td></tr>)}</tbody></table></div>)
        : <p className="muted">No exchange requests yet. When a member scans your card they can ask to exchange contacts.</p>}</div>
    </>
  );
}
