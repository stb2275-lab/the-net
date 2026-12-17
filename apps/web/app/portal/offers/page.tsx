import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Flash, Hidden, Tabs, Tag } from '@/components/portal/Kit';

// B-15 Member Offers: savings members give each other. Each claim is a single-use code with a QR pass; the offering business redeems it once,
// and a saving counts only after the member who received it confirms it.
const day = (d: string | null) => (d ? dateParts(String(d).slice(0, 10) + 'T12:00:00').long : '');
const PASS: Record<string, string> = { claimed: 'Ready to use', redeemed: 'Redeemed', void: 'Void' };

export default async function Offers({ searchParams }: { searchParams: SP }) {
  const sp = (await searchParams) as Awaited<SP> & { tab?: string; redeem?: string };
  const { biz } = await portalContext('/portal/offers');
  const tab = sp.tab === 'passes' || sp.tab === 'mine' ? sp.tab : 'browse';
  const base = '/portal/offers';
  const manage = !!biz && (biz.role === 'owner' || biz.role === 'manager');
  return (
    <>
      <Title sub="Savings members of THE NET give each other. Claim a pass, show the code or QR at the business, and confirm the saving you received.">Member Offers</Title>
      <Flash sp={sp} />
      <Tabs base={base} current={tab} tabs={[['browse', 'Offers'], ['passes', 'My passes'], ['mine', 'My business offers']]} />
      {!biz ? <div className="panel"><p className="muted">Member Offers belong to a member business. Join or add your business to claim and post offers.</p></div>
        : tab === 'browse' ? <Browse bizId={biz.id} manage={manage} /> : tab === 'passes' ? <Passes bizId={biz.id} manage={manage} /> : <Mine bizId={biz.id} manage={manage} redeem={sp.redeem} />}
    </>
  );
}

async function Browse({ bizId, manage }: { bizId: string; manage: boolean }) {
  const r = await api<{ offers: any[] }>('/v1/offers');
  if (!r.ok) return <ApiNotice error={r} />;
  const list = r.data.offers.filter(o => o.businessId !== bizId);
  if (!list.length) return <div className="panel"><p className="muted">No member offers are open right now.</p></div>;
  return <div className="grid g2">{list.map(o => (
    <div key={o.id} className="panel"><h2>{o.title}</h2>
      <p className="small muted">Offered by {o.slug ? <a href={`/m/${o.slug}`}>{o.business}</a> : o.business}{o.endsOn ? ` · ends ${day(o.endsOn)}` : ''}{o.remaining != null ? ` · ${o.remaining} left` : ''}</p>
      <p>{o.details}</p>{o.terms ? <p className="small"><b>Terms:</b> {o.terms}</p> : null}
      {manage ? <Act path={`/v1/offers/${o.id}/claim`} back="/portal/offers?tab=passes"><Hidden name="businessId" value={bizId} /><Btn>Claim a pass</Btn></Act>
        : <p className="small muted">An owner or manager of your business can claim this pass.</p>}
    </div>))}</div>;
}

async function Passes({ bizId, manage }: { bizId: string; manage: boolean }) {
  const r = await api<{ claims: any[]; confirmedSavingsCents: number }>(`/v1/offers/claims?businessId=${bizId}&side=claimed`);
  if (!r.ok) return <ApiNotice error={r} />;
  return <>
    <div className="panel"><h2>Confirmed savings</h2><p><b>{money(r.data.confirmedSavingsCents)}</b> <span className="small muted">saved through member offers, counting only savings you confirmed.</span></p></div>
    {r.data.claims.length ? r.data.claims.map(c => (
      <div key={c.id} className="panel"><h2>{c.offer}</h2>
        <p className="small muted">From {c.offeredBy} · claimed {day(c.claimedAt)} · <Tag gold={c.status === 'claimed'}>{PASS[c.status] ?? c.status}</Tag></p>
        {c.status === 'claimed' ? <div className="row"><img src={`/api/offer-pass/${c.id}`} alt={`QR pass for ${c.offer}`} width={160} height={160} />
          <span><span className="small muted">Pass code</span><br /><b style={{ fontSize: '1.6rem', letterSpacing: '0.12em' }}>{c.code}</b><br /><span className="small">Show this code or QR to {c.offeredBy}.</span></span></div> : null}
        {c.status === 'redeemed' ? <p className="small">Redeemed {day(c.redeemedAt)}{c.savingsCents != null ? ` · saving recorded by ${c.offeredBy}: ${money(c.savingsCents)}` : ''}
          {c.savingsConfirmedAt ? ' · you confirmed it' : c.savingsDisputedAt ? ' · you disputed it' : ''}</p> : null}
        {c.status === 'redeemed' && c.savingsCents != null && !c.savingsConfirmedAt && !c.savingsDisputedAt && manage ? <div className="btns">
          <Act path={`/v1/offers/claims/${c.id}/savings`} back="/portal/offers?tab=passes" inline><Hidden name="answer" value="confirm" /><Btn>Confirm the saving</Btn></Act>
          <Act path={`/v1/offers/claims/${c.id}/savings`} back="/portal/offers?tab=passes" inline><Hidden name="answer" value="dispute" /><Btn kind="line">I did not receive this</Btn></Act></div> : null}
      </div>)) : <div className="panel"><p className="muted">No passes yet. Claim one from the Offers tab.</p></div>}
  </>;
}

async function Mine({ bizId, manage, redeem }: { bizId: string; manage: boolean; redeem?: string }) {
  const [offers, claims] = await Promise.all([api<{ offers: any[] }>(`/v1/offers?businessId=${bizId}`), api<{ claims: any[]; confirmedSavingsCents: number }>(`/v1/offers/claims?businessId=${bizId}&side=offered`)]);
  if (!offers.ok) return <ApiNotice error={offers} />;
  const back = '/portal/offers?tab=mine';
  return <>
    {manage ? <Act path="/v1/offers/redeem" back={back} className="panel"><h2>Redeem a pass</h2><Hidden name="businessId" value={bizId} />
      <div className="grid g2"><Field label="Pass code" name="code" defaultValue={redeem && /^[A-Za-z2-9]{10}$/.test(redeem) ? redeem.toUpperCase() : ''} required /><Field label="Saving given, in dollars" name="savingsCents:c" type="number" step="0.01" min={0} /></div>
      <p className="small muted">Each code works once. The member is asked to confirm the saving you record; only confirmed savings are counted.</p><Btn>Redeem</Btn></Act> : null}
    <div className="panel"><h2>Offers from my business</h2>{offers.data.offers.length ? (
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th scope="col">Offer</th><th scope="col">Dates</th><th scope="col">Passes claimed</th><th scope="col">Status</th><th scope="col">Change</th></tr></thead>
        <tbody>{offers.data.offers.map(o => <tr key={o.id}><td><b>{o.title}</b><br /><span className="small muted">{o.details}</span></td>
          <td>{day(o.startsOn)}{o.endsOn ? ` to ${day(o.endsOn)}` : ''}</td><td>{o.claimsUsed ?? 0}{o.totalLimit ? ` of ${o.totalLimit}` : ''}</td>
          <td><Tag gold={o.status === 'active'}>{o.status === 'active' ? 'Open' : o.status === 'paused' ? 'Paused' : 'Ended'}</Tag></td>
          <td>{manage && o.status !== 'ended' ? <div className="btns">
            <Act path={`/v1/offers/${o.id}/status`} back={back} inline><Hidden name="status" value={o.status === 'active' ? 'paused' : 'active'} /><Btn kind="line">{o.status === 'active' ? 'Pause' : 'Open again'}</Btn></Act>
            <Act path={`/v1/offers/${o.id}/status`} back={back} inline><Hidden name="status" value="ended" /><Btn kind="quiet">End offer</Btn></Act></div> : null}</td></tr>)}</tbody></table></div>)
      : <p className="muted">Your business has no offers yet.</p>}</div>
    {claims.ok ? <div className="panel"><h2>Passes claimed from my offers</h2>
      <p className="small muted">Confirmed savings given: <b>{money(claims.data.confirmedSavingsCents)}</b></p>
      {claims.data.claims.length ? <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th scope="col">Member</th><th scope="col">Offer</th><th scope="col">Claimed</th><th scope="col">Status</th><th scope="col">Saving</th></tr></thead>
        <tbody>{claims.data.claims.map(c => <tr key={c.id}><td>{c.claimant}</td><td>{c.offer}</td><td>{day(c.claimedAt)}</td><td>{PASS[c.status] ?? c.status}</td>
          <td>{c.savingsCents != null ? `${money(c.savingsCents)}${c.savingsConfirmedAt ? ', confirmed' : c.savingsDisputedAt ? ', disputed' : ', waiting for the member'}` : ''}</td></tr>)}</tbody></table></div>
        : <p className="muted">No passes claimed yet.</p>}</div> : null}
    {manage ? <Act path="/v1/offers" back={back} className="panel"><h2>Post a member offer</h2><Hidden name="businessId" value={bizId} />
      <Field label="Offer name" name="title" required /><Field label="What members get" name="details" type="textarea" rows={3} required />
      <Field label="Terms" name="terms" type="textarea" rows={2} />
      <div className="grid g2"><Field label="Starts on" name="startsOn" type="date" /><Field label="Ends on" name="endsOn" type="date" /></div>
      <div className="grid g2"><Field label="Total passes available" name="totalLimit:n" type="number" min={1} /><Field label="Passes per member business" name="perMemberLimit:n" type="number" min={1} max={100} defaultValue={1} /></div>
      <Btn>Post offer</Btn></Act> : <div className="panel"><p className="muted">An owner or manager of your business can post and redeem offers.</p></div>}
  </>;
}
